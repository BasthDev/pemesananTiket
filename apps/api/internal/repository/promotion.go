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
	benefit_type, discount_type, discount_value, redeem_mode, quota, max_per_user,
	honor_issued_after_end, active, sort_order, created_at`

func scanPromotion(row pgx.Row) (*domain.Promotion, error) {
	var p domain.Promotion
	var costsRaw []byte
	err := row.Scan(&p.ID, &p.Tag, &p.Title, &p.Sub, &p.Detail, &p.ImageURL,
		&costsRaw, &p.MaxPassengers, &p.TripTypes, &p.ValidFrom, &p.ValidUntil,
		&p.RedeemValidityDays, &p.BenefitType, &p.DiscountType, &p.DiscountValue,
		&p.RedeemMode, &p.Quota, &p.MaxPerUser, &p.HonorIssuedAfterEnd, &p.Active, &p.SortOrder,
		&p.CreatedAt)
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
		SELECT `+promoCols+`,
			(SELECT COUNT(*) FROM public.promo_redemptions pr
			 WHERE pr.promo_id = promotions.id) AS redeemed_count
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
		var redeemed int
		if err := rows.Scan(&p.ID, &p.Tag, &p.Title, &p.Sub, &p.Detail, &p.ImageURL,
			&costsRaw, &p.MaxPassengers, &p.TripTypes, &p.ValidFrom, &p.ValidUntil,
			&p.RedeemValidityDays, &p.BenefitType, &p.DiscountType, &p.DiscountValue,
			&p.RedeemMode, &p.Quota, &p.MaxPerUser, &p.HonorIssuedAfterEnd, &p.Active, &p.SortOrder,
			&p.CreatedAt, &redeemed); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(costsRaw, &p.PointCosts); err != nil {
			return nil, err
		}
		if p.Quota != nil {
			rem := *p.Quota - redeemed
			if rem < 0 {
				rem = 0
			}
			p.StockRemaining = &rem
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// ListAll returns every promo regardless of active/window — admin only.
func (r *PromotionRepository) ListAll(ctx context.Context) ([]domain.Promotion, error) {
	rows, err := r.db.Query(ctx, `
		SELECT `+promoCols+`,
			(SELECT COUNT(*) FROM public.promo_redemptions pr
			 WHERE pr.promo_id = promotions.id) AS redeemed_count
		FROM public.promotions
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
		var redeemed int
		if err := rows.Scan(&p.ID, &p.Tag, &p.Title, &p.Sub, &p.Detail, &p.ImageURL,
			&costsRaw, &p.MaxPassengers, &p.TripTypes, &p.ValidFrom, &p.ValidUntil,
			&p.RedeemValidityDays, &p.BenefitType, &p.DiscountType, &p.DiscountValue,
			&p.RedeemMode, &p.Quota, &p.MaxPerUser, &p.HonorIssuedAfterEnd, &p.Active, &p.SortOrder,
			&p.CreatedAt, &redeemed); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(costsRaw, &p.PointCosts); err != nil {
			return nil, err
		}
		if p.Quota != nil {
			rem := *p.Quota - redeemed
			if rem < 0 {
				rem = 0
			}
			p.StockRemaining = &rem
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// GetByID hanya mengembalikan promo yang aktif DAN dalam window kampanye.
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

// GetByIDAny mengambil promo tanpa filter active/window — dipakai saat
// hold booking untuk menilai honor_issued_after_end.
func (r *PromotionRepository) GetByIDAny(ctx context.Context, id string) (*domain.Promotion, error) {
	p, err := scanPromotion(r.db.QueryRow(ctx, `
		SELECT `+promoCols+` FROM public.promotions WHERE id = $1
	`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return p, nil
}

// GetByIDForUpdate mengunci baris promo di dalam tx — wajib untuk klaim
// agar pengecekan quota tidak race (dua claim bersamaan tidak tembus stok).
func (r *PromotionRepository) GetByIDForUpdate(ctx context.Context, tx pgx.Tx, id string) (*domain.Promotion, error) {
	var p domain.Promotion
	var costsRaw []byte
	err := tx.QueryRow(ctx, `
		SELECT `+promoCols+` FROM public.promotions WHERE id = $1 FOR UPDATE
	`, id).Scan(&p.ID, &p.Tag, &p.Title, &p.Sub, &p.Detail, &p.ImageURL,
		&costsRaw, &p.MaxPassengers, &p.TripTypes, &p.ValidFrom, &p.ValidUntil,
		&p.RedeemValidityDays, &p.BenefitType, &p.DiscountType, &p.DiscountValue,
		&p.RedeemMode, &p.Quota, &p.MaxPerUser, &p.HonorIssuedAfterEnd, &p.Active, &p.SortOrder,
		&p.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(costsRaw, &p.PointCosts); err != nil {
		return nil, err
	}
	return &p, nil
}

// CountRedemptionsByPromo menghitung voucher yang pernah diterbitkan —
// dipakai untuk cek quota (termasuk yang sudah terpakai/expired).
func (r *PromotionRepository) CountRedemptionsByPromo(ctx context.Context, tx pgx.Tx, promoID string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM public.promo_redemptions WHERE promo_id = $1
	`, promoID).Scan(&n)
	return n, err
}

// CountRedemptionsByUser menghitung voucher yang pernah diterbitkan admin
// ini untuk promo tsb — dipakai untuk cek max_per_user. Selalu dipanggil
// di dalam tx yang sudah memegang lock baris promo (GetByIDForUpdate),
// sehingga check-then-insert tidak race.
func (r *PromotionRepository) CountRedemptionsByUser(ctx context.Context, tx pgx.Tx, promoID, userID string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM public.promo_redemptions
		WHERE promo_id = $1 AND user_id = $2
	`, promoID, userID).Scan(&n)
	return n, err
}

const redCols = `id, user_id, promo_id, class, points_cost, status, booking_id,
	expires_at, created_at, benefit_type, discount_type, discount_value`

func scanRedemption(row pgx.Row, red *domain.PromoRedemption) error {
	return row.Scan(&red.ID, &red.UserID, &red.PromoID, &red.Class, &red.PointsCost,
		&red.Status, &red.BookingID, &red.ExpiresAt, &red.CreatedAt,
		&red.BenefitType, &red.DiscountType, &red.DiscountValue)
}

func (r *PromotionRepository) CreateRedemption(ctx context.Context, tx pgx.Tx, red *domain.PromoRedemption) error {
	return tx.QueryRow(ctx, `
		INSERT INTO public.promo_redemptions
			(user_id, promo_id, class, points_cost, status, expires_at,
			 benefit_type, discount_type, discount_value)
		VALUES ($1, $2, $3, $4, 'issued', $5, $6, $7, $8)
		RETURNING id, user_id, promo_id, class, points_cost, status, booking_id,
			expires_at, created_at, benefit_type, discount_type, discount_value
	`, red.UserID, red.PromoID, red.Class, red.PointsCost, red.ExpiresAt,
		red.BenefitType, red.DiscountType, red.DiscountValue).Scan(
		&red.ID, &red.UserID, &red.PromoID, &red.Class, &red.PointsCost,
		&red.Status, &red.BookingID, &red.ExpiresAt, &red.CreatedAt,
		&red.BenefitType, &red.DiscountType, &red.DiscountValue,
	)
}

// GetRedemptionForUpdate locks the redemption row inside a tx.
func (r *PromotionRepository) GetRedemptionForUpdate(ctx context.Context, tx pgx.Tx, id, userID string) (*domain.PromoRedemption, error) {
	var red domain.PromoRedemption
	err := tx.QueryRow(ctx, `
		SELECT `+redCols+`
		FROM public.promo_redemptions
		WHERE id = $1 AND user_id = $2
		FOR UPDATE
	`, id, userID)
	if err := scanRedemption(err, &red); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	return &red, nil
}

// ReattachRedemptionUsed mengembalikan voucher ke 'used' saat booking
// di-revive oleh late payment. Return false bila voucher sudah tidak
// 'issued' (mis. sempat dipakai booking lain) — caller tetap lanjut
// karena pembayaran sudah settle, tapi wajib log untuk audit.
func (r *PromotionRepository) ReattachRedemptionUsed(ctx context.Context, tx pgx.Tx, id, bookingID string) (bool, error) {
	tag, err := tx.Exec(ctx, `
		UPDATE public.promo_redemptions
		SET status = 'used', booking_id = $2
		WHERE id = $1 AND status = 'issued'
	`, id, bookingID)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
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

// ExpireStaleRedemptions menandai voucher 'issued' yang sudah lewat
// expires_at sebagai 'expired' — dipakai admin sweep (housekeeping).
// Return jumlah baris yang diupdate.
func (r *PromotionRepository) ExpireStaleRedemptions(ctx context.Context) (int64, error) {
	tag, err := r.db.Exec(ctx, `
		UPDATE public.promo_redemptions
		SET status = 'expired'
		WHERE status = 'issued' AND expires_at IS NOT NULL AND expires_at < NOW()
	`)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected(), nil
}

func (r *PromotionRepository) ListMyRedemptions(ctx context.Context, userID string) ([]domain.PromoRedemption, error) {
	rows, err := r.db.Query(ctx, `
		SELECT `+redCols+`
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
		if err := scanRedemption(rows, &red); err != nil {
			return nil, err
		}
		out = append(out, red)
	}
	return out, rows.Err()
}

// ---------- Admin CRUD ----------

func promoActiveValue(active *bool) bool {
	if active == nil {
		return true
	}
	return *active
}

func (r *PromotionRepository) Create(ctx context.Context, in *domain.PromoInput) (*domain.Promotion, error) {
	costs, err := json.Marshal(in.PointCosts)
	if err != nil {
		return nil, err
	}
	var p domain.Promotion
	var costsRaw []byte
	err = r.db.QueryRow(ctx, `
		INSERT INTO public.promotions (
			id, tag, title, sub, detail, image_url, point_costs,
			max_passengers, trip_types, valid_from, valid_until,
			redeem_validity_days, benefit_type, discount_type, discount_value,
			redeem_mode, quota, max_per_user, honor_issued_after_end, active, sort_order
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
		RETURNING `+promoCols,
		in.ID, in.Tag, in.Title, in.Sub, in.Detail, in.ImageURL, costs,
		in.MaxPassengers, in.TripTypes, in.ValidFrom, in.ValidUntil,
		in.RedeemValidityDays, in.BenefitType, in.DiscountType, in.DiscountValue,
		in.RedeemMode, in.Quota, in.MaxPerUser, in.HonorIssuedAfterEnd, promoActiveValue(in.Active), in.SortOrder,
	).Scan(&p.ID, &p.Tag, &p.Title, &p.Sub, &p.Detail, &p.ImageURL, &costsRaw,
		&p.MaxPassengers, &p.TripTypes, &p.ValidFrom, &p.ValidUntil,
		&p.RedeemValidityDays, &p.BenefitType, &p.DiscountType, &p.DiscountValue,
		&p.RedeemMode, &p.Quota, &p.MaxPerUser, &p.HonorIssuedAfterEnd, &p.Active, &p.SortOrder,
		&p.CreatedAt)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(costsRaw, &p.PointCosts); err != nil {
		return nil, err
	}
	return &p, nil
}

func (r *PromotionRepository) Update(ctx context.Context, in *domain.PromoInput) (*domain.Promotion, error) {
	costs, err := json.Marshal(in.PointCosts)
	if err != nil {
		return nil, err
	}
	var p domain.Promotion
	var costsRaw []byte
	err = r.db.QueryRow(ctx, `
		UPDATE public.promotions SET
			tag = $2, title = $3, sub = $4, detail = $5, image_url = $6,
			point_costs = $7, max_passengers = $8, trip_types = $9,
			valid_from = $10, valid_until = $11, redeem_validity_days = $12,
			benefit_type = $13, discount_type = $14, discount_value = $15,
			redeem_mode = $16, quota = $17, max_per_user = $18,
			honor_issued_after_end = $19, active = $20, sort_order = $21
		WHERE id = $1
		RETURNING `+promoCols,
		in.ID, in.Tag, in.Title, in.Sub, in.Detail, in.ImageURL, costs,
		in.MaxPassengers, in.TripTypes, in.ValidFrom, in.ValidUntil,
		in.RedeemValidityDays, in.BenefitType, in.DiscountType, in.DiscountValue,
		in.RedeemMode, in.Quota, in.MaxPerUser, in.HonorIssuedAfterEnd, promoActiveValue(in.Active), in.SortOrder,
	).Scan(&p.ID, &p.Tag, &p.Title, &p.Sub, &p.Detail, &p.ImageURL, &costsRaw,
		&p.MaxPassengers, &p.TripTypes, &p.ValidFrom, &p.ValidUntil,
		&p.RedeemValidityDays, &p.BenefitType, &p.DiscountType, &p.DiscountValue,
		&p.RedeemMode, &p.Quota, &p.MaxPerUser, &p.HonorIssuedAfterEnd, &p.Active, &p.SortOrder,
		&p.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(costsRaw, &p.PointCosts); err != nil {
		return nil, err
	}
	return &p, nil
}

func (r *PromotionRepository) Delete(ctx context.Context, id string) (bool, error) {
	tag, err := r.db.Exec(ctx, `DELETE FROM public.promotions WHERE id = $1`, id)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}
