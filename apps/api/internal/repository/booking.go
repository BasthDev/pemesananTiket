package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
)

type BookingRepository struct {
	db *pgxpool.Pool
}

// ReleasedBooking captures the seats that must be restored after an atomic
// transition out of status='held' (cancelled or expired).
type ReleasedBooking struct {
	ID              string
	SailingID       string
	ReturnSailingID *string
	Class           string
	Qty             int
}

func NewBookingRepository(db *pgxpool.Pool) *BookingRepository {
	return &BookingRepository{db: db}
}

const bookingCols = `id, code, user_id, sailing_id, route_id, trip_type, class, passengers,
	qty, departure_date::text, return_sailing_id, return_departure_date::text,
	unit_price, total_price, points_used, redemption_id,
	status, payment_expires_at, paid_at, outbound_scanned_at, return_scanned_at,
	created_at, updated_at`

func scanBooking(row pgx.Row) (*domain.Booking, error) {
	var b domain.Booking
	var paxRaw []byte
	var status string
	err := row.Scan(&b.ID, &b.Code, &b.UserID, &b.SailingID, &b.RouteID, &b.TripType, &b.Class,
		&paxRaw, &b.Qty, &b.DepartureDate, &b.ReturnSailingID, &b.ReturnDepartureDate,
		&b.UnitPrice, &b.TotalPrice, &b.PointsUsed, &b.RedemptionID, &status,
		&b.PaymentExpiresAt, &b.PaidAt, &b.OutboundScannedAt, &b.ReturnScannedAt,
		&b.CreatedAt, &b.UpdatedAt)
	if err != nil {
		return nil, err
	}
	b.Status = domain.BookingStatus(status)
	if err := json.Unmarshal(paxRaw, &b.Passengers); err != nil {
		return nil, err
	}
	return &b, nil
}

// ExpireStaleHolds atomically marks timed-out holds as expired and returns
// every transitioned booking so callers restore seats and promo redemptions
// strictly once per booking.
func (r *BookingRepository) ExpireStaleHolds(ctx context.Context, tx pgx.Tx, sailingID string) ([]ReleasedBooking, error) {
	rows, err := tx.Query(ctx, `
		UPDATE public.bookings
		SET status = 'expired', updated_at = NOW()
		WHERE status = 'held'
		  AND payment_expires_at < NOW()
		  AND ($1 = '' OR sailing_id = $1::uuid OR return_sailing_id = $1::uuid)
		RETURNING id, sailing_id, return_sailing_id, class, qty
	`, sailingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []ReleasedBooking{}
	for rows.Next() {
		var rb ReleasedBooking
		if err := rows.Scan(&rb.ID, &rb.SailingID, &rb.ReturnSailingID, &rb.Class, &rb.Qty); err != nil {
			return nil, err
		}
		out = append(out, rb)
	}
	return out, rows.Err()
}

// ExpireBooking atomically marks a single stale hold as expired inside a tx.
// Returns non-nil only for the single winning transaction that transitioned it.
func (r *BookingRepository) ExpireBooking(ctx context.Context, tx pgx.Tx, id, userID string) (*ReleasedBooking, error) {
	var rb ReleasedBooking
	err := tx.QueryRow(ctx, `
		UPDATE public.bookings
		SET status = 'expired', updated_at = NOW()
		WHERE id = $1 AND user_id = $2
		  AND status = 'held' AND payment_expires_at < NOW()
		RETURNING id, sailing_id, return_sailing_id, class, qty
	`, id, userID).Scan(&rb.ID, &rb.SailingID, &rb.ReturnSailingID, &rb.Class, &rb.Qty)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &rb, nil
}

// SoldQtyForClass returns seats already committed (paid) or held
// (non-expired) for a sailing+class, counting the sailing both as the
// outbound leg and as someone's return leg.
func (r *BookingRepository) SoldQtyForClass(ctx context.Context, tx pgx.Tx, sailingID, class string) (int, error) {
	var qty int
	err := tx.QueryRow(ctx, `
		SELECT COALESCE(SUM(qty), 0)
		FROM public.bookings
		WHERE class = $2
		  AND status IN ('held', 'paid')
		  AND (sailing_id = $1 OR return_sailing_id = $1)
	`, sailingID, class).Scan(&qty)
	return qty, err
}

func (r *BookingRepository) Create(ctx context.Context, tx pgx.Tx, b *domain.Booking) (*domain.Booking, error) {
	paxJSON, err := json.Marshal(b.Passengers)
	if err != nil {
		return nil, err
	}
	return scanBooking(tx.QueryRow(ctx, `
		INSERT INTO public.bookings
			(user_id, code, sailing_id, route_id, trip_type, class, passengers, qty,
			 departure_date, return_sailing_id, return_departure_date,
			 unit_price, total_price, points_used, redemption_id,
			 status, payment_expires_at)
		VALUES ($1,$16,$2,$3,$4,$5,$6::jsonb,$7,$8::date,$9,$10::date,$11,$12,$13,$14,'held',$15)
		RETURNING `+bookingCols,
		b.UserID, b.SailingID, b.RouteID, b.TripType, b.Class, paxJSON, b.Qty,
		b.DepartureDate, b.ReturnSailingID, b.ReturnDepartureDate,
		b.UnitPrice, b.TotalPrice, b.PointsUsed, b.RedemptionID,
		b.PaymentExpiresAt, b.Code,
	))
}

type rowQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

func getByID(ctx context.Context, q rowQuerier, id, userID string) (*domain.Booking, error) {
	b, err := scanBooking(q.QueryRow(ctx, `
		SELECT `+bookingCols+` FROM public.bookings WHERE id = $1 AND user_id = $2
	`, id, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return b, nil
}

func (r *BookingRepository) GetByID(ctx context.Context, id, userID string) (*domain.Booking, error) {
	return getByID(ctx, r.db, id, userID)
}

// GetByIDTx reads inside a transaction so uncommitted writes are visible.
func (r *BookingRepository) GetByIDTx(ctx context.Context, tx pgx.Tx, id, userID string) (*domain.Booking, error) {
	return getByID(ctx, tx, id, userID)
}

func (r *BookingRepository) ListByUser(ctx context.Context, userID string, limit int) ([]domain.Booking, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := r.db.Query(ctx, `
		SELECT `+bookingCols+`
		FROM public.bookings
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []domain.Booking{}
	for rows.Next() {
		var b domain.Booking
		var paxRaw []byte
		var status string
		if err := rows.Scan(&b.ID, &b.Code, &b.UserID, &b.SailingID, &b.RouteID, &b.TripType,
			&b.Class, &paxRaw, &b.Qty, &b.DepartureDate, &b.ReturnSailingID,
			&b.ReturnDepartureDate, &b.UnitPrice, &b.TotalPrice,
			&b.PointsUsed, &b.RedemptionID, &status, &b.PaymentExpiresAt, &b.PaidAt,
			&b.OutboundScannedAt, &b.ReturnScannedAt,
			&b.CreatedAt, &b.UpdatedAt); err != nil {
			return nil, err
		}
		b.Status = domain.BookingStatus(status)
		if err := json.Unmarshal(paxRaw, &b.Passengers); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

// MarkPaid transitions held -> paid inside a tx and returns rows affected.
// Holds past their payment deadline cannot be paid.
func (r *BookingRepository) MarkPaid(ctx context.Context, tx pgx.Tx, id, userID string) (bool, error) {
	tag, err := tx.Exec(ctx, `
		UPDATE public.bookings
		SET status = 'paid', paid_at = NOW(), updated_at = NOW()
		WHERE id = $1 AND user_id = $2 AND status = 'held'
		  AND payment_expires_at > NOW()
	`, id, userID)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

// GetByIDForUpdateTx membaca booking dengan row lock (SELECT ... FOR UPDATE)
// di dalam tx — dipakai settle late-payment agar revive tidak balapan.
func (r *BookingRepository) GetByIDForUpdateTx(ctx context.Context, tx pgx.Tx, id, userID string) (*domain.Booking, error) {
	b, err := scanBooking(tx.QueryRow(ctx, `
		SELECT `+bookingCols+` FROM public.bookings WHERE id = $1 AND user_id = $2 FOR UPDATE
	`, id, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return b, nil
}

// MarkRevivedPaid transisi expired -> paid untuk pembayaran gateway yang
// datang setelah hold kedaluwarsa (late settlement).
func (r *BookingRepository) MarkRevivedPaid(ctx context.Context, tx pgx.Tx, id, userID string) (bool, error) {
	tag, err := tx.Exec(ctx, `
		UPDATE public.bookings
		SET status = 'paid', paid_at = NOW(), updated_at = NOW()
		WHERE id = $1 AND user_id = $2 AND status = 'expired'
	`, id, userID)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

// ApplyAdjustment menerapkan perubahan reschedule/upgrade ke booking di
// dalam tx — sailing, tanggal, kelas, dan harga diganti sekaligus.
func (r *BookingRepository) ApplyAdjustment(ctx context.Context, tx pgx.Tx, a *domain.BookingAdjustment) error {
	_, err := tx.Exec(ctx, `
		UPDATE public.bookings SET
			sailing_id = COALESCE($2, sailing_id),
			departure_date = COALESCE($3::date, departure_date),
			return_sailing_id = CASE WHEN $4::boolean THEN $5 ELSE return_sailing_id END,
			return_departure_date = CASE WHEN $4::boolean THEN $6::date ELSE return_departure_date END,
			class = COALESCE($7, class),
			unit_price = COALESCE($8, unit_price),
			total_price = COALESCE($9, total_price),
			updated_at = NOW()
		WHERE id = $1 AND status = 'paid'
	`, a.BookingID,
		a.NewSailingID, a.NewDepartureDate,
		a.NewReturnSailingID != nil, a.NewReturnSailingID, a.NewReturnDepartureDate,
		a.NewClass, a.NewUnitPrice, a.NewTotalPrice)
	return err
}

// MarkRefunded transisi paid -> refunded di dalam tx.
func (r *BookingRepository) MarkRefunded(ctx context.Context, tx pgx.Tx, id, userID string) error {
	_, err := tx.Exec(ctx, `
		UPDATE public.bookings SET status = 'refunded', updated_at = NOW()
		WHERE id = $1 AND user_id = $2 AND status = 'paid'
	`, id, userID)
	return err
}

// MarkCancelled atomically transitions held -> cancelled inside a tx.
// Returns non-nil only for the single winning transaction that transitioned it,
// guaranteeing seats can never be restored twice under concurrent cancels/expires.
func (r *BookingRepository) MarkCancelled(ctx context.Context, tx pgx.Tx, id, userID string) (*ReleasedBooking, error) {
	var rb ReleasedBooking
	err := tx.QueryRow(ctx, `
		UPDATE public.bookings
		SET status = 'cancelled', updated_at = NOW()
		WHERE id = $1 AND user_id = $2 AND status = 'held'
		RETURNING id, sailing_id, return_sailing_id, class, qty
	`, id, userID).Scan(&rb.ID, &rb.SailingID, &rb.ReturnSailingID, &rb.Class, &rb.Qty)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &rb, nil
}

// GetByCode lookup booking by kode unik (untuk check-in petugas — tanpa filter user).
func (r *BookingRepository) GetByCode(ctx context.Context, code string) (*domain.Booking, error) {
	return scanBooking(r.db.QueryRow(ctx, `
		SELECT `+bookingCols+` FROM public.bookings WHERE upper(code) = upper($1)
	`, code))
}

// GetByIDAny lookup booking by UUID tanpa filter user (check-in fallback QR lama).
func (r *BookingRepository) GetByIDAny(ctx context.Context, id string) (*domain.Booking, error) {
	return scanBooking(r.db.QueryRow(ctx, `
		SELECT `+bookingCols+` FROM public.bookings WHERE id = $1::uuid
	`, id))
}

// MarkLegScanned atomically stamps a leg's scanned_at — single UPDATE, so a
// concurrent double-scan can only win once (rows affected = 1 means success).
func (r *BookingRepository) MarkLegScanned(ctx context.Context, bookingID, leg string) (bool, error) {
	var col string
	switch leg {
	case "outbound":
		col = "outbound_scanned_at"
	case "return":
		col = "return_scanned_at"
	default:
		return false, fmt.Errorf("leg tidak valid: %s", leg)
	}
	tag, err := r.db.Exec(ctx, `
		UPDATE public.bookings
		SET `+col+` = NOW(), updated_at = NOW()
		WHERE id = $1::uuid AND `+col+` IS NULL
	`, bookingID)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}
