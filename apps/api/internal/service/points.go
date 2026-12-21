package service

import (
	"context"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

type PointsService struct {
	repo *repository.PointsRepository
}

func NewPointsService(repo *repository.PointsRepository) *PointsService {
	return &PointsService{repo: repo}
}

func (s *PointsService) GetMyPoints(ctx context.Context, userID string) (int, []domain.PointTransaction, error) {
	balance, err := s.repo.GetBalance(ctx, userID)
	if err != nil {
		return 0, nil, err
	}
	txs, err := s.repo.ListTransactions(ctx, userID, 50)
	if err != nil {
		return 0, nil, err
	}
	return balance, txs, nil
}
