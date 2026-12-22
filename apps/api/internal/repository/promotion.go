package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
)

type PromotionRepository struct {
	db *pgxpool.Pool
}

func NewPromotionRepository(db *pgxpool.Pool) *PromotionRepository {
	return &PromotionRepository{db: db}
}

const promoCols = `id, tag, title, sub, detail, image_url, point_costs,
	max_passengers, trip_types, valid_from, valid_until, redeem_validity_days,
	active, sort_order, created_at`

func scanPromotion(row pgx.Row) (*domain.Promotion, error) {
	var p domain.Promotion
	var costsRaw []byte
	err := row.Scan(&p.ID, &p.Tag, &p.Title, &p.Sub, &p.Detail, &p.ImageURL,
		&costsRaw, &p.MaxPassengers, &p.TripTypes, &p.ValidFrom, &p.ValidUntil,
		&p.RedeemValidityDays, &p.Active, &p.SortOrder, &p.CreatedAt)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(costsRaw, &p.PointCosts); err != nil {
		return nil, err
	}
	return &p, nil
}

// campaignWindowOnly keeps promos inside their valid_from/valid_until
// window — a promo that is cut or not yet started is invisible everywhere.
const campaignWindowOnly = `
		AND (valid_from IS NULL OR valid_from <= NOW())
		AND (valid_until IS NULL OR valid_until > NOW())`

func (r *PromotionRepository) ListActive(ctx context.Context) ([]domain.Promotion, error) {
	rows, err := r.db.Query(ctx, `
		SELECT `+promoCols+`
		FROM public.promotions
		WHERE active`+campaignWindowOnly+`
		ORDER BY sort_order, id
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []domain.Promotion{}
	for rows.Next() {
		var p domain.Promotion
		var costsRaw []byte
		if err := rows.Scan(&p.ID, &p.Tag, &p.Title, &p.Sub, &p.Detail, &p.ImageURL,
			&costsRaw, &p.MaxPassengers, &p.TripTypes, &p.ValidFrom, &p.ValidUntil,
			&p.RedeemValidityDays, &p.Active, &p.SortOrder, &p.CreatedAt); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(costsRaw, &p.PointCosts); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (r *PromotionRepository) GetByID(ctx context.Context, id string) (*domain.Promotion, error) {
	p, err := scanPromotion(r.db.QueryRow(ctx, `
		SELECT `+promoCols+` FROM public.promotions
		WHERE id = $1 AND active`+campaignWindowOnly+`
	`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return p, nil
}

func (r *PromotionRepository) CreateRedemption(ctx context.Context, tx pgx.Tx, userID, promoID, class string, pointsCost int, expiresAt any) (*domain.PromoRedemption, error) {
	var red domain.PromoRedemption
	err := tx.QueryRow(ctx, `
		INSERT INTO public.promo_redemptions (user_id, promo_id, class, points_cost, status, expires_at)
		VALUES ($1, $2, $3, $4, 'issued', $5)
		RETURNING id, user_id, promo_id, class, points_cost, status, booking_id, expires_at, created_at
	`, userID, promoID, class, pointsCost, expiresAt).Scan(
		&red.ID, &red.UserID, &red.PromoID, &red.Class, &red.PointsCost,
		&red.Status, &red.BookingID, &red.ExpiresAt, &red.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &red, nil
}

// GetRedemptionForUpdate locks the redemption row inside a tx.
func (r *PromotionRepository) GetRedemptionForUpdate(ctx context.Context, tx pgx.Tx, id, userID string) (*domain.PromoRedemption, error) {
	var red domain.PromoRedemption
	err := tx.QueryRow(ctx, `
		SELECT id, user_id, promo_id, class, points_cost, status, booking_id, expires_at, created_at
		FROM public.promo_redemptions
		WHERE id = $1 AND user_id = $2
		FOR UPDATE
	`, id, userID).Scan(
		&red.ID, &red.UserID, &red.PromoID, &red.Class, &red.PointsCost,
		&red.Status, &red.BookingID, &red.ExpiresAt, &red.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &red, nil
}

func (r *PromotionRepository) MarkRedemptionUsed(ctx context.Context, tx pgx.Tx, id, bookingID string) error {
	_, err := tx.Exec(ctx, `
		UPDATE public.promo_redemptions
		SET status = 'used', booking_id = $2
		WHERE id = $1 AND status = 'issued'
	`, id, bookingID)
	return err
}

// ReleaseRedemptionsForBookings returns vouchers attached to the given
// bookings back to 'issued' (or 'expired' if the voucher itself lapsed)
// so cancelled/expired bookings don't burn the user's points.
func (r *PromotionRepository) ReleaseRedemptionsForBookings(ctx context.Context, tx pgx.Tx, bookingIDs []string) error {
	if len(bookingIDs) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `
		UPDATE public.promo_redemptions
		SET status = CASE
				WHEN expires_at IS NOT NULL AND expires_at < NOW() THEN 'expired'
				ELSE 'issued'
			END,
			booking_id = NULL
		WHERE booking_id = ANY($1::uuid[])
		  AND status = 'used'
	`, bookingIDs)
	return err
}

func (r *PromotionRepository) ListMyRedemptions(ctx context.Context, userID string) ([]domain.PromoRedemption, error) {
	rows, err := r.db.Query(ctx, `
		SELECT id, user_id, promo_id, class, points_cost, status, booking_id, expires_at, created_at
		FROM public.promo_redemptions
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT 50
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []domain.PromoRedemption{}
	for rows.Next() {
		var red domain.PromoRedemption
		if err := rows.Scan(&red.ID, &red.UserID, &red.PromoID, &red.Class,
			&red.PointsCost, &red.Status, &red.BookingID, &red.ExpiresAt, &red.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, red)
	}
	return out, rows.Err()
}
