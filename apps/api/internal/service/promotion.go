package service

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

type PromotionService struct {
	db     *pgxpool.Pool
	repo   *repository.PromotionRepository
	points *repository.PointsRepository
}

func NewPromotionService(db *pgxpool.Pool, repo *repository.PromotionRepository, points *repository.PointsRepository) *PromotionService {
	return &PromotionService{db: db, repo: repo, points: points}
}

func (s *PromotionService) ListActive(ctx context.Context) ([]domain.Promotion, error) {
	return s.repo.ListActive(ctx)
}

func (s *PromotionService) ListMyRedemptions(ctx context.Context, userID string) ([]domain.PromoRedemption, error) {
	return s.repo.ListMyRedemptions(ctx, userID)
}

// RedeemPromo trades points for a free ticket of the chosen class.
// Points are deducted immediately; the redemption voucher is valid for 30
// days and must be attached to a booking before it expires.
func (s *PromotionService) RedeemPromo(ctx context.Context, userID, promoID, class string) (*domain.PromoRedemption, error) {
	if !validClasses[class] {
		return nil, ErrInvalidClass
	}

	promo, err := s.repo.GetByID(ctx, promoID)
	if err != nil {
		return nil, err
	}
	if promo == nil {
		return nil, ErrNotFound
	}
	cost, ok := promo.PointCosts[class]
	if !ok || cost <= 0 {
		return nil, ErrInvalidInput
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	balance, err := s.points.GetBalanceForUpdate(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	if balance < cost {
		return nil, ErrInsufficientPoints
	}

	// Voucher lifetime: per-promo redeem_validity_days, fallback 30 hari.
	voucherTTL := redeemDuration
	if promo.RedeemValidityDays != nil && *promo.RedeemValidityDays > 0 {
		voucherTTL = time.Duration(*promo.RedeemValidityDays) * 24 * time.Hour
	}
	red, err := s.repo.CreateRedemption(ctx, tx, userID, promoID, class, cost,
		time.Now().Add(voucherTTL))
	if err != nil {
		return nil, err
	}

	redID := red.ID
	if err := s.points.ApplyDelta(ctx, tx, userID, -cost,
		"redeem_promo", nil, &redID,
		"Tukar poin promo "+promo.Title); err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return red, nil
}
