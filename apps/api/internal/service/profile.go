package service

import (
	"context"
	"encoding/json"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

type ProfileService struct {
	repo *repository.ProfileRepository
}

func NewProfileService(repo *repository.ProfileRepository) *ProfileService {
	return &ProfileService{repo: repo}
}

func (s *ProfileService) GetOrDefault(ctx context.Context, userID string) (*domain.Profile, error) {
	p, err := s.repo.GetByUserID(ctx, userID)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return &domain.Profile{
			UserID: userID,
			Extra:  json.RawMessage("{}"),
		}, nil
	}
	return p, nil
}

func (s *ProfileService) Update(ctx context.Context, userID string, in domain.UpsertProfileInput) (*domain.Profile, error) {
	return s.repo.Upsert(ctx, userID, in)
}

func (s *ProfileService) UpdateAvatarURL(ctx context.Context, userID, avatarURL string) (*domain.Profile, error) {
	return s.repo.UpdateAvatarURL(ctx, userID, avatarURL)
}
