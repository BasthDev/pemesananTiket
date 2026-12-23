package service

import (
	"context"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

// promoListTTL — cache server-side untuk /promotions (dibaca tiap buka
// app). Stok bisa stale maks 30dtk; redeem tetap divalidasi atomik di DB.
const promoListTTL = 30 * time.Second

type PromotionService struct {
	db     *pgxpool.Pool
	repo   *repository.PromotionRepository
	points *repository.PointsRepository
	trips  *repository.TripRepository

	mu       sync.RWMutex
	active   []domain.Promotion
	activeAt time.Time
}

func NewPromotionService(db *pgxpool.Pool, repo *repository.PromotionRepository, points *repository.PointsRepository, trips *repository.TripRepository) *PromotionService {
	return &PromotionService{db: db, repo: repo, points: points, trips: trips}
}

// invalidatePromoList dipanggil setelah mutasi promo/redeem oleh user
// agar list publik tidak menyajikan stok/kampanye basi.
func (s *PromotionService) invalidatePromoList() {
	s.mu.Lock()
	s.active = nil
	s.mu.Unlock()
}

func (s *PromotionService) ListActive(ctx context.Context) ([]domain.Promotion, error) {
	s.mu.RLock()
	if s.active != nil && time.Since(s.activeAt) < promoListTTL {
		out := s.active
		s.mu.RUnlock()
		cacheHit("promotions")
		return out, nil
	}
	s.mu.RUnlock()
	cacheMiss("promotions")

	p, err := s.repo.ListActive(ctx)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.active, s.activeAt = p, time.Now()
	s.mu.Unlock()
	return p, nil
}

func (s *PromotionService) ListAll(ctx context.Context) ([]domain.Promotion, error) {
	return s.repo.ListAll(ctx)
}

func (s *PromotionService) ListMyRedemptions(ctx context.Context, userID string) ([]domain.PromoRedemption, error) {
	return s.repo.ListMyRedemptions(ctx, userID)
}

// promoCampaignOpen menilai apakah promo masih dalam periode aktifnya.
func promoCampaignOpen(p *domain.Promotion, now time.Time) bool {
	if p == nil || !p.Active {
		return false
	}
	if p.ValidFrom != nil && p.ValidFrom.After(now) {
		return false
	}
	if p.ValidUntil != nil && !p.ValidUntil.After(now) {
		return false
	}
	return true
}

func promoVoucherTTL(p *domain.Promotion) time.Duration {
	if p.RedeemValidityDays != nil && *p.RedeemValidityDays > 0 {
		return time.Duration(*p.RedeemValidityDays) * 24 * time.Hour
	}
	return redeemDuration
}

func promoBenefit(p *domain.Promotion) (string, *string, *float64) {
	bt := p.BenefitType
	if bt == "" {
		bt = "free_ticket"
	}
	return bt, p.DiscountType, p.DiscountValue
}

// RedeemPromo adalah entry point engine kupon: admin memilih per promo
// apakah user menukar dengan poin (redeem_mode='points') atau mengklaim
// gratis dengan stok terbatas (redeem_mode='claim'). Baris promo dikunci
// FOR UPDATE di dalam tx sehingga pengecekan quota tidak race.
func (s *PromotionService) RedeemPromo(ctx context.Context, userID, promoID, class string) (*domain.PromoRedemption, error) {
	// Kelas harus merupakan kelas yang benar-benar dijual di sailings aktif
	// (key class_prices/capacity) — bukan whitelist di kode.
	classes, err := s.trips.ListClasses(ctx)
	if err != nil {
		return nil, err
	}
	valid := false
	for _, c := range classes {
		if c == class {
			valid = true
			break
		}
	}
	if !valid {
		return nil, ErrInvalidClass
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	promo, err := s.repo.GetByIDForUpdate(ctx, tx, promoID)
	if err != nil {
		return nil, err
	}
	if !promoCampaignOpen(promo, time.Now()) {
		return nil, ErrNotFound
	}

	// Kuota stok berlaku untuk kedua mode — promo habis = tidak bisa redeem.
	if promo.Quota != nil {
		n, err := s.repo.CountRedemptionsByPromo(ctx, tx, promoID)
		if err != nil {
			return nil, err
		}
		if n >= *promo.Quota {
			return nil, ErrPromoSoldOut
		}
	}

	// Batas redeem per user — baris promo sudah di-lock FOR UPDATE di
	// tx ini, jadi count+insert terserialisasi per promo (no race).
	if promo.MaxPerUser != nil {
		n, err := s.repo.CountRedemptionsByUser(ctx, tx, promoID, userID)
		if err != nil {
			return nil, err
		}
		if n >= *promo.MaxPerUser {
			return nil, ErrPromoUserLimit
		}
	}

	cost := 0
	if promo.RedeemMode != "claim" {
		c, ok := promo.PointCosts[class]
		if !ok || c <= 0 {
			return nil, ErrInvalidInput
		}
		cost = c

		balance, err := s.points.GetBalanceForUpdate(ctx, tx, userID)
		if err != nil {
			return nil, err
		}
		if balance < cost {
			return nil, ErrInsufficientPoints
		}
	}

	benefitType, discType, discValue := promoBenefit(promo)
	red := &domain.PromoRedemption{
		UserID:        userID,
		PromoID:       promoID,
		Class:         class,
		PointsCost:    cost,
		ExpiresAt:     ptrTime(time.Now().Add(promoVoucherTTL(promo))),
		BenefitType:   benefitType,
		DiscountType:  discType,
		DiscountValue: discValue,
	}
	if err := s.repo.CreateRedemption(ctx, tx, red); err != nil {
		return nil, err
	}

	if cost > 0 {
		redID := red.ID
		if err := s.points.ApplyDelta(ctx, tx, userID, -cost,
			"redeem_promo", nil, &redID,
			"Tukar poin promo "+promo.Title); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	s.invalidatePromoList()
	return red, nil
}

// Admin CRUD — validasi input minimal, detail aturan ditegakkan service.
func (s *PromotionService) validatePromoInput(in *domain.PromoInput, creating bool) error {
	if creating && in.ID == "" {
		return ErrInvalidInput
	}
	if in.Title == "" {
		return ErrInvalidInput
	}
	if in.BenefitType == "" {
		in.BenefitType = "free_ticket"
	}
	if in.BenefitType != "free_ticket" && in.BenefitType != "discount" {
		return ErrInvalidInput
	}
	if in.BenefitType == "discount" {
		if in.DiscountType == nil || (*in.DiscountType != "percent" && *in.DiscountType != "fixed") {
			return ErrInvalidInput
		}
		if in.DiscountValue == nil || *in.DiscountValue <= 0 {
			return ErrInvalidInput
		}
		if *in.DiscountType == "percent" && *in.DiscountValue > 100 {
			return ErrInvalidInput
		}
	}
	if in.RedeemMode == "" {
		in.RedeemMode = "points"
	}
	if in.RedeemMode != "points" && in.RedeemMode != "claim" {
		return ErrInvalidInput
	}
	// trip_types NOT NULL di DB — default ke semua tipe bila tidak diisi.
	if in.TripTypes == nil {
		in.TripTypes = []string{"oneway", "roundtrip"}
	}
	if in.RedeemMode == "points" && len(in.PointCosts) == 0 {
		return ErrInvalidInput
	}
	if in.MaxPassengers < 0 {
		return ErrInvalidInput
	}
	if in.Quota != nil && *in.Quota <= 0 {
		return ErrInvalidInput
	}
	if in.MaxPerUser != nil && *in.MaxPerUser <= 0 {
		return ErrInvalidInput
	}
	return nil
}

func (s *PromotionService) CreatePromo(ctx context.Context, in *domain.PromoInput) (*domain.Promotion, error) {
	if err := s.validatePromoInput(in, true); err != nil {
		return nil, err
	}
	// Default 1x redeem per user bila admin tidak mengisi — mencegah
	// satu akun menghabiskan kuota promo.
	if in.MaxPerUser == nil {
		one := 1
		in.MaxPerUser = &one
	}
	p, err := s.repo.Create(ctx, in)
	if isUniqueViolation(err) {
		return nil, ErrInvalidInput
	}
	if err == nil {
		s.invalidatePromoList()
	}
	return p, err
}

func (s *PromotionService) UpdatePromo(ctx context.Context, in *domain.PromoInput) (*domain.Promotion, error) {
	if err := s.validatePromoInput(in, false); err != nil {
		return nil, err
	}
	p, err := s.repo.Update(ctx, in)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrNotFound
	}
	s.invalidatePromoList()
	return p, nil
}

func (s *PromotionService) DeletePromo(ctx context.Context, id string) error {
	ok, err := s.repo.Delete(ctx, id)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	s.invalidatePromoList()
	return nil
}

func ptrTime(t time.Time) *time.Time { return &t }
