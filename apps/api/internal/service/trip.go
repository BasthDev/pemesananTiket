package service

import (
	"context"
	"errors"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

var (
	ErrNotFound           = errors.New("data tidak ditemukan")
	ErrSoldOut            = errors.New("kursi untuk kelas ini sudah penuh")
	ErrInsufficientPoints = errors.New("poin tidak cukup")
	ErrInvalidClass       = errors.New("kelas tidak valid")
	ErrInvalidState       = errors.New("status data tidak valid untuk aksi ini")
	ErrRedemptionInvalid  = errors.New("redeem promo tidak valid atau sudah dipakai")
	ErrPromoSoldOut       = errors.New("kuota voucher promo ini sudah habis")
	ErrInvalidInput       = errors.New("input tidak valid")
)

var validClasses = map[string]bool{
	"Ekonomi": true,
	"Kabin":   true,
	"Suite":   true,
}

type TripService struct {
	repo *repository.TripRepository
}

func NewTripService(repo *repository.TripRepository) *TripService {
	return &TripService{repo: repo}
}

func (s *TripService) ListRoutes(ctx context.Context) ([]domain.RouteWithSailings, error) {
	return s.repo.ListRoutesWithSailings(ctx)
}
