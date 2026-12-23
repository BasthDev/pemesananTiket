package repository

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
)

type AdjustmentRepository struct {
	db *pgxpool.Pool
}

func NewAdjustmentRepository(db *pgxpool.Pool) *AdjustmentRepository {
	return &AdjustmentRepository{db: db}
}

const adjCols = `id, booking_id, user_id, type, status, refund_amount,
	new_sailing_id, new_departure_date::text, new_return_sailing_id,
	new_return_departure_date::text, new_class, new_unit_price,
	new_total_price, difference, charge_payment_id, note,
	created_at, completed_at`

func scanAdjustment(row pgx.Row) (*domain.BookingAdjustment, error) {
	var a domain.BookingAdjustment
	var typ, st string
	err := row.Scan(&a.ID, &a.BookingID, &a.UserID, &typ, &st, &a.RefundAmount,
		&a.NewSailingID, &a.NewDepartureDate, &a.NewReturnSailingID,
		&a.NewReturnDepartureDate, &a.NewClass, &a.NewUnitPrice,
		&a.NewTotalPrice, &a.Difference, &a.ChargePaymentID, &a.Note,
		&a.CreatedAt, &a.CompletedAt)
	if err != nil {
		return nil, err
	}
	a.Type = domain.AdjustmentType(typ)
	a.Status = domain.AdjustmentStatus(st)
	return &a, nil
}

func scanAdjustments(rows pgx.Rows) ([]domain.BookingAdjustment, error) {
	defer rows.Close()
	out := []domain.BookingAdjustment{}
	for rows.Next() {
		a, err := scanAdjustment(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

// Create menyimpan adjustment baru di dalam tx.
func (r *AdjustmentRepository) Create(ctx context.Context, tx pgx.Tx, a *domain.BookingAdjustment) (*domain.BookingAdjustment, error) {
	return scanAdjustment(tx.QueryRow(ctx, `
		INSERT INTO public.booking_adjustments
			(booking_id, user_id, type, status, refund_amount,
			 new_sailing_id, new_departure_date, new_return_sailing_id,
			 new_return_departure_date, new_class, new_unit_price,
			 new_total_price, difference, charge_payment_id, note)
		VALUES ($1,$2,$3,$4,$5,$6,$7::date,$8,$9::date,$10,$11,$12,$13,$14,$15)
		RETURNING `+adjCols,
		a.BookingID, a.UserID, string(a.Type), string(a.Status), a.RefundAmount,
		a.NewSailingID, a.NewDepartureDate, a.NewReturnSailingID,
		a.NewReturnDepartureDate, a.NewClass, a.NewUnitPrice,
		a.NewTotalPrice, a.Difference, a.ChargePaymentID, a.Note,
	))
}

// HasOpen mengembalikan true bila booking masih punya adjustment yang
// belum selesai — mencegah dua perubahan berebutan untuk satu tiket.
func (r *AdjustmentRepository) HasOpen(ctx context.Context, tx pgx.Tx, bookingID string) (bool, error) {
	var n int
	err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM public.booking_adjustments
		WHERE booking_id = $1
		  AND status IN ('pending', 'awaiting_payment', 'processing')
	`, bookingID).Scan(&n)
	return n > 0, err
}

// GetForUpdate membaca adjustment dengan row lock di dalam tx.
func (r *AdjustmentRepository) GetForUpdate(ctx context.Context, tx pgx.Tx, id, userID string) (*domain.BookingAdjustment, error) {
	a, err := scanAdjustment(tx.QueryRow(ctx, `
		SELECT `+adjCols+` FROM public.booking_adjustments
		WHERE id = $1 AND user_id = $2 FOR UPDATE
	`, id, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return a, nil
}

func (r *AdjustmentRepository) GetByID(ctx context.Context, id, userID string) (*domain.BookingAdjustment, error) {
	a, err := scanAdjustment(r.db.QueryRow(ctx, `
		SELECT `+adjCols+` FROM public.booking_adjustments
		WHERE id = $1 AND user_id = $2
	`, id, userID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return a, nil
}

func (r *AdjustmentRepository) ListByBooking(ctx context.Context, bookingID, userID string) ([]domain.BookingAdjustment, error) {
	rows, err := r.db.Query(ctx, `
		SELECT `+adjCols+` FROM public.booking_adjustments
		WHERE booking_id = $1 AND user_id = $2
		ORDER BY created_at DESC LIMIT 50
	`, bookingID, userID)
	if err != nil {
		return nil, err
	}
	return scanAdjustments(rows)
}

// SetStatus transisi status adjustment.
func (r *AdjustmentRepository) SetStatus(ctx context.Context, q DBTX, id string, status domain.AdjustmentStatus, note *string) error {
	_, err := q.Exec(ctx, `
		UPDATE public.booking_adjustments
		SET status = $2,
		    note = COALESCE($3, note),
		    completed_at = CASE WHEN $2 IN ('completed','failed','refund_required','cancelled') THEN NOW() ELSE completed_at END
		WHERE id = $1
	`, id, string(status), note)
	return err
}

// FailIfAwaitingPayment menandai adjustment 'failed' HANYA jika masih
// awaiting_payment — dipakai saat charge selisih kedaluwarsa/ditolak,
// agar user bisa mengajukan perubahan lain. Tidak menimpa status lain.
func (r *AdjustmentRepository) FailIfAwaitingPayment(ctx context.Context, q DBTX, id string) error {
	_, err := q.Exec(ctx, `
		UPDATE public.booking_adjustments
		SET status = 'failed',
		    note = COALESCE(note, 'pembayaran selisih gagal/kedaluwarsa'),
		    completed_at = NOW()
		WHERE id = $1 AND status = 'awaiting_payment'
	`, id)
	return err
}

// SetCharge melampirkan payment transaction charge selisih.
func (r *AdjustmentRepository) SetCharge(ctx context.Context, q DBTX, id, paymentID string) error {
	_, err := q.Exec(ctx, `
		UPDATE public.booking_adjustments SET charge_payment_id = $2 WHERE id = $1
	`, id, paymentID)
	return err
}

// ChangeSummary ringkasan adjustment completed per booking (untuk badge/report).
type ChangeSummary struct {
	Count    int
	LastType string
	LastAt   time.Time
}

// CompletedSummaries mengembalikan jumlah & perubahan terakhir yang
// completed untuk sekumpulan booking — satu query untuk list & detail.
func (r *AdjustmentRepository) CompletedSummaries(ctx context.Context, bookingIDs []string) (map[string]ChangeSummary, error) {
	out := map[string]ChangeSummary{}
	if len(bookingIDs) == 0 {
		return out, nil
	}
	rows, err := r.db.Query(ctx, `
		SELECT booking_id,
		       COUNT(*)::int,
		       MAX(created_at),
		       (ARRAY_AGG(type ORDER BY created_at DESC))[1]
		FROM public.booking_adjustments
		WHERE status = 'completed' AND booking_id = ANY($1::uuid[])
		GROUP BY booking_id
	`, bookingIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var s ChangeSummary
		var typ string
		if err := rows.Scan(&id, &s.Count, &s.LastAt, &typ); err != nil {
			return nil, err
		}
		s.LastType = typ
		out[id] = s
	}
	return out, rows.Err()
}
