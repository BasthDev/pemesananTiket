package service

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

const (
	holdDuration   = 10 * time.Minute
	redeemDuration = 24 * time.Hour
	pointsPerIDR   = 1000 // 1 poin per Rp1.000 transaksi
)

type BookingService struct {
	db       *pgxpool.Pool
	bookings *repository.BookingRepository
	trips    *repository.TripRepository
	promos   *repository.PromotionRepository
	points   *repository.PointsRepository
}

func NewBookingService(
	db *pgxpool.Pool,
	bookings *repository.BookingRepository,
	trips *repository.TripRepository,
	promos *repository.PromotionRepository,
	points *repository.PointsRepository,
) *BookingService {
	return &BookingService{db: db, bookings: bookings, trips: trips, promos: promos, points: points}
}

// HoldBooking reserves capacity on a sailing inside a transaction:
// lock sailing row -> expire stale holds -> check class capacity -> insert hold.
func (s *BookingService) HoldBooking(ctx context.Context, userID string, in domain.HoldBookingInput) (*domain.Booking, error) {
	if in.SailingID == "" || in.DepartureDate == "" {
		return nil, ErrInvalidInput
	}
	depDate, err := time.Parse("2006-01-02", in.DepartureDate)
	if err != nil {
		return nil, ErrInvalidInput
	}
	now := time.Now()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if depDate.Before(today) {
		return nil, ErrInvalidInput
	}
	if in.TripType != "oneway" && in.TripType != "roundtrip" {
		return nil, ErrInvalidInput
	}
	if (in.ReturnSailingID == nil) != (in.ReturnDepartureDate == nil) {
		return nil, ErrInvalidInput
	}
	var retDate time.Time
	if in.ReturnDepartureDate != nil {
		if in.TripType != "roundtrip" {
			return nil, ErrInvalidInput
		}
		retDate, err = time.Parse("2006-01-02", *in.ReturnDepartureDate)
		if err != nil || retDate.Before(depDate) {
			return nil, ErrInvalidInput
		}
	}
	if !validClasses[in.Class] {
		return nil, ErrInvalidClass
	}
	if len(in.Passengers) == 0 {
		return nil, ErrInvalidInput
	}
	for _, p := range in.Passengers {
		if p.Name == "" || p.Nationality == "" {
			return nil, ErrInvalidInput
		}
	}
	qty := len(in.Passengers)
	if qty > 20 {
		return nil, ErrInvalidInput
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	// Lock sailings in deterministic order (by ID) to avoid deadlocks
	// when two users book opposite legs of the same route pair.
	sailingIDs := []string{in.SailingID}
	if in.ReturnSailingID != nil {
		sailingIDs = append(sailingIDs, *in.ReturnSailingID)
	}
	sort.Strings(sailingIDs)
	sailings := map[string]*domain.Sailing{}
	for _, sid := range sailingIDs {
		s, err := s.trips.GetSailingForUpdate(ctx, tx, sid)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, ErrNotFound
			}
			return nil, err
		}
		if !s.Active {
			return nil, ErrInvalidState
		}
		sailings[sid] = s
	}
	sailing := sailings[in.SailingID]
	var retSailing *domain.Sailing
	if in.ReturnSailingID != nil {
		retSailing = sailings[*in.ReturnSailingID]
	}

	// Reject sailings that don't operate on the requested weekday, or
	// whose departure time has already passed today (client-side pickers
	// disable these, but the API must enforce it too).
	checkSchedule := func(sl *domain.Sailing, date time.Time) error {
		if len(sl.DaysOfWeek) > 0 {
			wd := int32(date.Weekday())
			operates := false
			for _, d := range sl.DaysOfWeek {
				if d == wd {
					operates = true
					break
				}
			}
			if !operates {
				return ErrInvalidInput
			}
		}
		if date.Equal(today) && len(sl.DepartTime) >= 5 {
			if dep, err := time.Parse("15:04", sl.DepartTime[:5]); err == nil {
				if dep.Hour()*60+dep.Minute() <= now.Hour()*60+now.Minute() {
					return ErrInvalidInput
				}
			}
		}
		return nil
	}
	if err := checkSchedule(sailing, depDate); err != nil {
		return nil, err
	}
	if retSailing != nil {
		if err := checkSchedule(retSailing, retDate); err != nil {
			return nil, err
		}
	}

	for _, sl := range sailings {
		expiredIDs, err := s.bookings.ExpireStaleHolds(ctx, tx, sl.ID)
		if err != nil {
			return nil, err
		}
		if err := s.promos.ReleaseRedemptionsForBookings(ctx, tx, expiredIDs); err != nil {
			return nil, err
		}
	}

	// Capacity + price per leg; the same class applies to both legs.
	legPrice := func(sl *domain.Sailing) (int, error) {
		cap, ok := sl.Capacity[in.Class]
		if !ok || cap <= 0 {
			return 0, ErrInvalidClass
		}
		sold, err := s.bookings.SoldQtyForClass(ctx, tx, sl.ID, in.Class)
		if err != nil {
			return 0, err
		}
		if sold+qty > cap {
			return 0, ErrSoldOut
		}
		unit := sl.Price
		if cp, ok := sl.ClassPrices[in.Class]; ok && cp > 0 {
			unit = cp
		}
		return unit * qty, nil
	}

	depTotal, err := legPrice(sailing)
	if err != nil {
		return nil, err
	}
	totalPrice := depTotal
	if retSailing != nil {
		retTotal, err := legPrice(retSailing)
		if err != nil {
			return nil, err
		}
		totalPrice += retTotal
	}

	pointsUsed := 0
	var redemptionID *string
	if in.RedemptionID != nil && *in.RedemptionID != "" {
		red, err := s.promos.GetRedemptionForUpdate(ctx, tx, *in.RedemptionID, userID)
		if err != nil {
			return nil, err
		}
		if red == nil || red.Status != "issued" {
			return nil, ErrRedemptionInvalid
		}
		if red.ExpiresAt != nil && red.ExpiresAt.Before(time.Now()) {
			return nil, ErrRedemptionInvalid
		}
		if red.Class != in.Class {
			return nil, ErrRedemptionInvalid
		}
		// redemption covers the full ticket price for its class
		pointsUsed = red.PointsCost
		totalPrice = 0
		redemptionID = &red.ID
	}

	unitPrice := sailing.Price
	if cp, ok := sailing.ClassPrices[in.Class]; ok && cp > 0 {
		unitPrice = cp
	}

	booking := &domain.Booking{
		UserID:              userID,
		SailingID:           sailing.ID,
		RouteID:             sailing.RouteID,
		TripType:            in.TripType,
		Class:               in.Class,
		Passengers:          in.Passengers,
		Qty:                 qty,
		DepartureDate:       in.DepartureDate,
		ReturnSailingID:     in.ReturnSailingID,
		ReturnDepartureDate: in.ReturnDepartureDate,
		UnitPrice:           unitPrice,
		TotalPrice:          totalPrice,
		PointsUsed:          pointsUsed,
		RedemptionID:        redemptionID,
		PaymentExpiresAt:    time.Now().Add(holdDuration),
	}

	created, err := s.bookings.Create(ctx, tx, booking)
	if err != nil {
		return nil, err
	}
	if redemptionID != nil {
		if err := s.promos.MarkRedemptionUsed(ctx, tx, *redemptionID, created.ID); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return created, nil
}

// PayBooking marks a held booking as paid (mock gateway) and awards
// loyalty points: 1 point per Rp1.000 of the paid total.
func (s *BookingService) PayBooking(ctx context.Context, userID, bookingID string) (*domain.Booking, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	paid, err := s.bookings.MarkPaid(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if !paid {
		b, err := s.bookings.GetByID(ctx, bookingID, userID)
		if err != nil {
			return nil, err
		}
		if b == nil {
			return nil, ErrNotFound
		}
		// Sweep a stale hold so it stops showing as payable and frees
		// any promo voucher attached to it.
		if b.Status == domain.BookingHeld && b.PaymentExpiresAt.Before(time.Now()) {
			if err := s.bookings.ExpireBooking(ctx, tx, bookingID, userID); err != nil {
				return nil, err
			}
			if err := s.promos.ReleaseRedemptionsForBookings(ctx, tx, []string{bookingID}); err != nil {
				return nil, err
			}
			if err := tx.Commit(ctx); err != nil {
				return nil, err
			}
		}
		return nil, ErrInvalidState
	}

	b, err := s.bookings.GetByIDTx(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}

	if b.TotalPrice > 0 {
		earned := b.TotalPrice / pointsPerIDR
		if earned > 0 {
			bookingIDStr := b.ID
			if err := s.points.ApplyDelta(ctx, tx, userID, earned,
				"earn_purchase", &bookingIDStr, nil,
				fmt.Sprintf("Poin dari pembelian tiket %s", b.RouteID)); err != nil {
				return nil, err
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return b, nil
}

func (s *BookingService) CancelBooking(ctx context.Context, userID, bookingID string) (*domain.Booking, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	ok, err := s.bookings.MarkCancelled(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if !ok {
		b, err := s.bookings.GetByID(ctx, bookingID, userID)
		if err != nil {
			return nil, err
		}
		if b == nil {
			return nil, ErrNotFound
		}
		return nil, ErrInvalidState
	}

	b, err := s.bookings.GetByIDTx(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	if err := s.promos.ReleaseRedemptionsForBookings(ctx, tx, []string{bookingID}); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return b, nil
}

func (s *BookingService) GetBooking(ctx context.Context, userID, bookingID string) (*domain.Booking, error) {
	b, err := s.bookings.GetByID(ctx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	return b, nil
}

func (s *BookingService) ListMyBookings(ctx context.Context, userID string) ([]domain.Booking, error) {
	return s.bookings.ListByUser(ctx, userID, 50)
}
