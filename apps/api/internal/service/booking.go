package service

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

const (
	holdDuration   = 30 * time.Minute
	redeemDuration = 30 * 24 * time.Hour
	pointsPerIDR   = 1000 // 1 poin per Rp1.000 transaksi
)

type BookingService struct {
	db          *pgxpool.Pool
	bookings    *repository.BookingRepository
	trips       *repository.TripRepository
	promos      *repository.PromotionRepository
	points      *repository.PointsRepository
	adjustments *repository.AdjustmentRepository
	notifier    *NotificationService
}

// SetNotifier memasang notification service (opsional — nil = nonaktif).
func (s *BookingService) SetNotifier(n *NotificationService) { s.notifier = n }

func NewBookingService(
	db *pgxpool.Pool,
	bookings *repository.BookingRepository,
	trips *repository.TripRepository,
	promos *repository.PromotionRepository,
	points *repository.PointsRepository,
	adjustments *repository.AdjustmentRepository,
) *BookingService {
	return &BookingService{db: db, bookings: bookings, trips: trips, promos: promos, points: points, adjustments: adjustments}
}

func uniqueSortedIDs(ids ...string) []string {
	seen := make(map[string]struct{}, len(ids))
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	sort.Strings(out)
	return out
}

// applyBookingDiscount menghitung total setelah diskon voucher.
// percent → total * value/100; fixed → nominal IDR. Hasil tidak pernah < 0.
func applyBookingDiscount(total int, discType *string, discValue *float64) int {
	if discType == nil || discValue == nil || *discValue <= 0 {
		return total
	}
	var discount float64
	if *discType == "percent" {
		discount = float64(total) * (*discValue) / 100
	} else {
		discount = *discValue
	}
	out := float64(total) - discount
	if out < 0 {
		out = 0
	}
	return int(out + 0.5)
}

// restoreReleasedBookings restores seats for bookings that atomically
// transitioned out of status='held', locking sailings in deterministic sorted
// order to prevent deadlocks even when multiple legs are restored concurrently.
func (s *BookingService) restoreReleasedBookings(ctx context.Context, tx pgx.Tx, released []repository.ReleasedBooking) error {
	if len(released) == 0 {
		return nil
	}

	type seatKey struct {
		sailingID string
		class     string
	}
	deltas := map[seatKey]int{}
	bookingIDs := make([]string, 0, len(released))
	sailingSet := map[string]struct{}{}

	for _, rb := range released {
		bookingIDs = append(bookingIDs, rb.ID)
		deltas[seatKey{sailingID: rb.SailingID, class: rb.Class}] += rb.Qty
		sailingSet[rb.SailingID] = struct{}{}
		if rb.ReturnSailingID != nil && *rb.ReturnSailingID != "" {
			deltas[seatKey{sailingID: *rb.ReturnSailingID, class: rb.Class}] += rb.Qty
			sailingSet[*rb.ReturnSailingID] = struct{}{}
		}
	}

	sailingIDs := make([]string, 0, len(sailingSet))
	for sid := range sailingSet {
		sailingIDs = append(sailingIDs, sid)
	}
	sort.Strings(sailingIDs)

	for _, sid := range sailingIDs {
		for k, qty := range deltas {
			if k.sailingID != sid || qty <= 0 {
				continue
			}
			if err := s.trips.RestoreSeats(ctx, tx, k.sailingID, k.class, qty); err != nil {
				return err
			}
		}
	}

	return s.promos.ReleaseRedemptionsForBookings(ctx, tx, bookingIDs)
}

// HoldBooking reserves seats on sailing(s) inside one atomic transaction:
// dedupe & sort IDs -> lock sailing rows (FOR UPDATE) -> expire stale holds
// & restore their seats -> atomically check & deduct sailings.capacity -> insert hold.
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
	if in.TripType == "roundtrip" && in.ReturnSailingID == nil {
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
	// Nama kelas tidak di-whitelist — divalidasi per-sailing terhadap key
	// capacity/class_prices di reserveLeg (kelas = data, bukan kode).
	if in.Class == "" {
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
	// qty opsional di payload, tapi bila dikirim harus integer positif yang
	// cocok dengan jumlah penumpang — mencegah klien salah kira tiket.
	if in.Qty != nil && (*in.Qty <= 0 || *in.Qty != len(in.Passengers)) {
		return nil, ErrInvalidInput
	}
	qty := len(in.Passengers)
	if qty > 20 {
		return nil, ErrInvalidInput
	}

	code, err := newBookingCode()
	if err != nil {
		return nil, err
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	// Deduplicate and sort sailing IDs so concurrent opposite-leg roundtrip
	// bookings always acquire row locks in the exact same order (no deadlocks).
	rawIDs := []string{in.SailingID}
	if in.ReturnSailingID != nil {
		rawIDs = append(rawIDs, *in.ReturnSailingID)
	}
	sailingIDs := uniqueSortedIDs(rawIDs...)

	sailings := make(map[string]*domain.Sailing, len(sailingIDs))
	for _, sid := range sailingIDs {
		sl, err := s.trips.GetSailingForUpdate(ctx, tx, sid)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, ErrNotFound
			}
			return nil, err
		}
		if !sl.Active {
			return nil, ErrInvalidState
		}
		sailings[sid] = sl
	}
	sailing := sailings[in.SailingID]
	var retSailing *domain.Sailing
	if in.ReturnSailingID != nil {
		retSailing = sailings[*in.ReturnSailingID]
	}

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

	// Expire any stale holds on the locked sailings and restore their seats
	// before checking/deducting capacity for this new booking.
	for _, sid := range sailingIDs {
		expired, err := s.bookings.ExpireStaleHolds(ctx, tx, sid)
		if err != nil {
			return nil, err
		}
		if err := s.restoreReleasedBookings(ctx, tx, expired); err != nil {
			return nil, err
		}
	}

	// Atomically check & reserve seats in sailings.capacity JSONB per leg.
	reserveLeg := func(sl *domain.Sailing) (int, error) {
		if _, ok := sl.CapacityTotal[in.Class]; !ok {
			if _, okCap := sl.Capacity[in.Class]; !okCap {
				return 0, ErrInvalidClass
			}
		}
		ok, err := s.trips.ReserveSeats(ctx, tx, sl.ID, in.Class, qty)
		if err != nil {
			return 0, err
		}
		if !ok {
			return 0, ErrSoldOut
		}
		unit := sl.Price
		if cp, ok := sl.ClassPrices[in.Class]; ok && cp > 0 {
			unit = cp
		}
		return unit * qty, nil
	}

	depTotal, err := reserveLeg(sailing)
	if err != nil {
		return nil, err
	}
	totalPrice := depTotal
	if retSailing != nil {
		retTotal, err := reserveLeg(retSailing)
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
		// Promo rules ditegakkan ulang saat voucher dipakai. Promo yang
		// nonaktif / di luar window / kuota habis menggugurkan voucher —
		// KECUALI promo.honor_issued_after_end = true, maka voucher yang
		// sudah terbit tetap berlaku (keputusan admin per promo).
		promo, err := s.promos.GetByIDAny(ctx, red.PromoID)
		if err != nil {
			return nil, err
		}
		if promo == nil {
			return nil, ErrRedemptionInvalid
		}
		campaignOK := promo.Active &&
			(promo.ValidFrom == nil || !promo.ValidFrom.After(time.Now())) &&
			(promo.ValidUntil == nil || promo.ValidUntil.After(time.Now()))
		stockOK := true
		if promo.Quota != nil {
			n, err := s.promos.CountRedemptionsByPromo(ctx, tx, red.PromoID)
			if err != nil {
				return nil, err
			}
			stockOK = n < *promo.Quota
		}
		if !(campaignOK && stockOK) && !promo.HonorIssuedAfterEnd {
			return nil, ErrRedemptionInvalid
		}
		// Aturan intrinsik promo selalu ditegakkan, honor flag hanya
		// menyelamatkan voucher dari status kampanye/stok.
		if promo.MaxPassengers > 0 && qty > promo.MaxPassengers {
			return nil, ErrRedemptionInvalid
		}
		if len(promo.TripTypes) > 0 {
			allowed := false
			for _, t := range promo.TripTypes {
				if t == in.TripType {
					allowed = true
					break
				}
			}
			if !allowed {
				return nil, ErrRedemptionInvalid
			}
		}
		pointsUsed = red.PointsCost
		// Benefit dari snapshot redemption; fallback ke data promo untuk
		// voucher lama yang terbit sebelum snapshot ada.
		benefit := red.BenefitType
		if benefit == "" {
			benefit = "free_ticket"
		}
		discType, discValue := red.DiscountType, red.DiscountValue
		if benefit == "discount" && (discType == nil || discValue == nil) {
			discType, discValue = promo.DiscountType, promo.DiscountValue
		}
		if benefit == "discount" {
			totalPrice = applyBookingDiscount(totalPrice, discType, discValue)
		} else {
			totalPrice = 0
		}
		redemptionID = &red.ID
	}

	unitPrice := sailing.Price
	if cp, ok := sailing.ClassPrices[in.Class]; ok && cp > 0 {
		unitPrice = cp
	}

	booking := &domain.Booking{
		Code:                code,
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
		// Atomically expire if it is a stale hold; only the winning transaction
		// gets a non-nil ReleasedBooking and restores seats.
		released, err := s.bookings.ExpireBooking(ctx, tx, bookingID, userID)
		if err != nil {
			return nil, err
		}
		if released != nil {
			if err := s.restoreReleasedBookings(ctx, tx, []repository.ReleasedBooking{*released}); err != nil {
				return nil, err
			}
			if err := tx.Commit(ctx); err != nil {
				return nil, err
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

// SettleLatePaid menangani pembayaran gateway yang masuk SETELAH hold
// 30 menit kedaluwarsa: kursi sempat dilepas, jadi di-reserve ulang secara
// atomik. Kalau kursi sudah diambil orang → ErrSoldOut (pemanggil wajib
// refund manual — uang sudah masuk tapi tiket tidak bisa dipenuhi).
func (s *BookingService) SettleLatePaid(ctx context.Context, userID, bookingID string) (*domain.Booking, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	b, err := s.bookings.GetByIDForUpdateTx(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	if b.Status == domain.BookingPaid {
		return b, nil // idempotent
	}
	if b.Status != domain.BookingExpired {
		return nil, ErrInvalidState
	}

	// Lock sailings sorted (anti-deadlock), sama seperti HoldBooking.
	rawIDs := []string{b.SailingID}
	if b.ReturnSailingID != nil {
		rawIDs = append(rawIDs, *b.ReturnSailingID)
	}
	sailingIDs := uniqueSortedIDs(rawIDs...)
	sailings := make(map[string]*domain.Sailing, len(sailingIDs))
	for _, sid := range sailingIDs {
		sl, err := s.trips.GetSailingForUpdate(ctx, tx, sid)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, ErrNotFound
			}
			return nil, err
		}
		sailings[sid] = sl
	}

	// Expire hold stale lain di sailing yang sama + restore kursinya dulu.
	for _, sid := range sailingIDs {
		expired, err := s.bookings.ExpireStaleHolds(ctx, tx, sid)
		if err != nil {
			return nil, err
		}
		if err := s.restoreReleasedBookings(ctx, tx, expired); err != nil {
			return nil, err
		}
	}

	reserve := func(sl *domain.Sailing) error {
		if _, ok := sl.CapacityTotal[b.Class]; !ok {
			if _, okCap := sl.Capacity[b.Class]; !okCap {
				return ErrInvalidClass
			}
		}
		ok, err := s.trips.ReserveSeats(ctx, tx, sl.ID, b.Class, b.Qty)
		if err != nil {
			return err
		}
		if !ok {
			return ErrSoldOut
		}
		return nil
	}
	if err := reserve(sailings[b.SailingID]); err != nil {
		return nil, err
	}
	if b.ReturnSailingID != nil {
		if err := reserve(sailings[*b.ReturnSailingID]); err != nil {
			return nil, err
		}
	}

	ok, err := s.bookings.MarkRevivedPaid(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrInvalidState
	}

	// Voucher yang sempat dilepas saat hold expired harus di-reattach —
	// kalau tidak, booking paid ini menyisakan voucher 'issued' yang bisa
	// dipakai ulang di booking lain (double-dip diskon/gratis).
	if b.RedemptionID != nil {
		reattached, err := s.promos.ReattachRedemptionUsed(ctx, tx, *b.RedemptionID, bookingID)
		if err != nil {
			return nil, err
		}
		if !reattached {
			log.Printf("booking %s late-paid: redemption %s tidak lagi 'issued' — kemungkinan dipakai booking lain", bookingID, *b.RedemptionID)
		}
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
	return s.bookings.GetByID(ctx, bookingID, userID)
}

// CancelBooking atomically transitions a held booking to cancelled and restores
// its seats back to sailings.capacity exactly once, even under concurrent calls.
func (s *BookingService) CancelBooking(ctx context.Context, userID, bookingID string) (*domain.Booking, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	released, err := s.bookings.MarkCancelled(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if released == nil {
		b, err := s.bookings.GetByIDTx(ctx, tx, bookingID, userID)
		if err != nil {
			return nil, err
		}
		if b == nil {
			return nil, ErrNotFound
		}
		return nil, ErrInvalidState
	}

	if err := s.restoreReleasedBookings(ctx, tx, []repository.ReleasedBooking{*released}); err != nil {
		return nil, err
	}

	b, err := s.bookings.GetByIDTx(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	if s.notifier != nil {
		s.notifier.SendToUser(userID, "Booking Dibatalkan",
			fmt.Sprintf("Tiket %s dibatalkan dan kursi dikembalikan.", b.Code),
			map[string]string{"type": "booking_cancelled", "booking_id": b.ID})
	}
	return b, nil
}

// SweepExpiredHolds expires all held bookings past their 30-minute deadline,
// safely restores their seats in sorted sailing order, and releases promo vouchers.
// Safe to run concurrently from multiple workers/instances.
func (s *BookingService) SweepExpiredHolds(ctx context.Context) (int, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	expired, err := s.bookings.ExpireStaleHolds(ctx, tx, "")
	if err != nil {
		return 0, err
	}
	if len(expired) == 0 {
		return 0, nil
	}

	if err := s.restoreReleasedBookings(ctx, tx, expired); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return len(expired), nil
}

// attachChangeSummaries mengisi ChangeCount/LastChangeType/LastChangeAt
// dari booking_adjustments completed — dipakai GetBooking & ListMyBookings.
func (s *BookingService) attachChangeSummaries(ctx context.Context, bookings []domain.Booking) error {
	if s.adjustments == nil || len(bookings) == 0 {
		return nil
	}
	ids := make([]string, 0, len(bookings))
	for _, b := range bookings {
		ids = append(ids, b.ID)
	}
	sums, err := s.adjustments.CompletedSummaries(ctx, ids)
	if err != nil {
		return err
	}
	for i := range bookings {
		if sum, ok := sums[bookings[i].ID]; ok {
			bookings[i].ChangeCount = sum.Count
			bookings[i].LastChangeType = sum.LastType
			at := sum.LastAt
			bookings[i].LastChangeAt = &at
		}
	}
	return nil
}

func (s *BookingService) GetBooking(ctx context.Context, userID, bookingID string) (*domain.Booking, error) {
	b, err := s.bookings.GetByID(ctx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	tmp := []domain.Booking{*b}
	if err := s.attachChangeSummaries(ctx, tmp); err != nil {
		return nil, err
	}
	*b = tmp[0]
	return b, nil
}

func (s *BookingService) ListMyBookings(ctx context.Context, userID string) ([]domain.Booking, error) {
	list, err := s.bookings.ListByUser(ctx, userID, 50)
	if err != nil {
		return nil, err
	}
	if err := s.attachChangeSummaries(ctx, list); err != nil {
		return nil, err
	}
	return list, nil
}
