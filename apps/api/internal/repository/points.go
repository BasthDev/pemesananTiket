package repository

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
)

type PointsRepository struct {
	db *pgxpool.Pool
}

func NewPointsRepository(db *pgxpool.Pool) *PointsRepository {
	return &PointsRepository{db: db}
}

// GetBalanceForUpdate locks the user's points row inside a tx.
func (r *PointsRepository) GetBalanceForUpdate(ctx context.Context, tx pgx.Tx, userID string) (int, error) {
	var balance int
	err := tx.QueryRow(ctx, `
		INSERT INTO public.user_points (user_id, balance)
		VALUES ($1, 0)
		ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
		RETURNING balance
	`, userID).Scan(&balance)
	// The upsert above does not lock on conflict; do an explicit FOR UPDATE read.
	if err == nil {
		err = tx.QueryRow(ctx, `
			SELECT balance FROM public.user_points WHERE user_id = $1 FOR UPDATE
		`, userID).Scan(&balance)
	}
	return balance, err
}

// ApplyDelta adjusts the balance and appends a ledger row. Must run inside a tx.
func (r *PointsRepository) ApplyDelta(ctx context.Context, tx pgx.Tx, userID string, delta int, reason string, bookingID, redemptionID *string, note string) error {
	if _, err := tx.Exec(ctx, `
		INSERT INTO public.user_points (user_id, balance, updated_at)
		VALUES ($1, GREATEST($2, 0), NOW())
		ON CONFLICT (user_id) DO UPDATE SET
			balance = GREATEST(public.user_points.balance + $2, 0),
			updated_at = NOW()
	`, userID, delta); err != nil {
		return err
	}

	_, err := tx.Exec(ctx, `
		INSERT INTO public.point_transactions
			(user_id, delta, reason, booking_id, promo_redemption_id, note)
		VALUES ($1, $2, $3, $4, $5, $6)
	`, userID, delta, reason, bookingID, redemptionID, note)
	return err
}

// NetDeltaForBooking menjumlahkan seluruh delta poin yang tercatat untuk
// sebuah booking (earn + clawback) — dipakai refund untuk menarik kembali
// poin yang pernah dihasilkan tiket tsb.
func (r *PointsRepository) NetDeltaForBooking(ctx context.Context, tx pgx.Tx, bookingID string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `
		SELECT COALESCE(SUM(delta), 0) FROM public.point_transactions
		WHERE booking_id = $1
	`, bookingID).Scan(&n)
	return n, err
}

func (r *PointsRepository) GetBalance(ctx context.Context, userID string) (int, error) {
	var balance int
	err := r.db.QueryRow(ctx, `
		SELECT balance FROM public.user_points WHERE user_id = $1
	`, userID).Scan(&balance)
	if err == pgx.ErrNoRows {
		return 0, nil
	}
	return balance, err
}

func (r *PointsRepository) ListTransactions(ctx context.Context, userID string, limit int) ([]domain.PointTransaction, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	rows, err := r.db.Query(ctx, `
		SELECT id, user_id, delta, reason, booking_id, promo_redemption_id, note, created_at
		FROM public.point_transactions
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []domain.PointTransaction{}
	for rows.Next() {
		var t domain.PointTransaction
		if err := rows.Scan(&t.ID, &t.UserID, &t.Delta, &t.Reason,
			&t.BookingID, &t.PromoRedemptionID, &t.Note, &t.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}
