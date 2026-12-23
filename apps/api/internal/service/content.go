package service

import (
	"context"
	"strings"
	"time"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

// ContentService — master data banners, ports, vessels.
type ContentService struct {
	repo *repository.ContentRepository
}

func NewContentService(repo *repository.ContentRepository) *ContentService {
	return &ContentService{repo: repo}
}

// ---------- Banners ----------

var validLinkTypes = map[string]bool{
	"none": true, "promo": true, "route": true, "url": true,
}

func (s *ContentService) ListBanners(ctx context.Context) ([]domain.Banner, error) {
	return s.repo.ListActiveBanners(ctx, time.Now())
}

func (s *ContentService) AdminListBanners(ctx context.Context) ([]domain.Banner, error) {
	return s.repo.ListAllBanners(ctx)
}

// parseTimePtr menerima "" (→ nil), "YYYY-MM-DD" (→ awal/akhir hari UTC)
// atau RFC3339.
func parseTimePtr(v string, endOfDay bool) (*time.Time, error) {
	v = strings.TrimSpace(v)
	if v == "" {
		return nil, nil
	}
	if t, err := time.Parse(time.RFC3339, v); err == nil {
		return &t, nil
	}
	if t, err := time.Parse("2006-01-02", v); err == nil {
		if endOfDay {
			t = t.Add(24*time.Hour - time.Second)
		}
		return &t, nil
	}
	return nil, ErrInvalidInput
}

func (s *ContentService) validateBanner(in *domain.BannerInput) (*domain.Banner, error) {
	if strings.TrimSpace(in.ID) == "" || strings.TrimSpace(in.Title) == "" {
		return nil, ErrInvalidInput
	}
	if !validLinkTypes[in.LinkType] {
		return nil, ErrInvalidInput
	}
	starts, err := parseTimePtr(in.StartsAt, false)
	if err != nil {
		return nil, err
	}
	ends, err := parseTimePtr(in.EndsAt, true)
	if err != nil {
		return nil, err
	}
	if starts != nil && ends != nil && ends.Before(*starts) {
		return nil, ErrInvalidInput
	}
	var img *string
	if u := strings.TrimSpace(in.ImageURL); u != "" {
		img = &u
	}
	return &domain.Banner{
		ID: in.ID, Title: strings.TrimSpace(in.Title),
		Subtitle: in.Subtitle, ImageURL: img,
		LinkType: in.LinkType, LinkTarget: strings.TrimSpace(in.LinkTarget),
		SortOrder: in.SortOrder, Active: in.Active,
		StartsAt: starts, EndsAt: ends,
	}, nil
}

func (s *ContentService) SaveBanner(ctx context.Context, in *domain.BannerInput) (*domain.Banner, error) {
	b, err := s.validateBanner(in)
	if err != nil {
		return nil, err
	}
	if err := s.repo.UpsertBanner(ctx, b); err != nil {
		return nil, err
	}
	return b, nil
}

func (s *ContentService) DeleteBanner(ctx context.Context, id string) error {
	ok, err := s.repo.DeleteBanner(ctx, id)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	return nil
}

// ---------- Ports ----------

func (s *ContentService) ListPorts(ctx context.Context) ([]domain.Port, error) {
	return s.repo.ListPorts(ctx, true)
}

func (s *ContentService) AdminListPorts(ctx context.Context) ([]domain.Port, error) {
	return s.repo.ListPorts(ctx, false)
}

func (s *ContentService) SavePort(ctx context.Context, in *domain.PortInput) (*domain.Port, error) {
	if strings.TrimSpace(in.ID) == "" || strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.City) == "" {
		return nil, ErrInvalidInput
	}
	var img *string
	if u := strings.TrimSpace(in.ImageURL); u != "" {
		img = &u
	}
	p := &domain.Port{
		ID: in.ID, Name: strings.TrimSpace(in.Name), City: strings.TrimSpace(in.City),
		Province: strings.TrimSpace(in.Province), ImageURL: img,
		Description: in.Description, SortOrder: in.SortOrder, Active: in.Active,
	}
	if err := s.repo.UpsertPort(ctx, p); err != nil {
		return nil, err
	}
	return p, nil
}

func (s *ContentService) DeletePort(ctx context.Context, id string) error {
	ok, err := s.repo.DeletePort(ctx, id)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	return nil
}

// ---------- Vessels ----------

var validVesselTypes = map[string]bool{
	"fast_boat": true, "ro_ro": true, "passenger": true, "cargo": true,
}

func (s *ContentService) ListVessels(ctx context.Context) ([]domain.Vessel, error) {
	return s.repo.ListVessels(ctx, true)
}

func (s *ContentService) AdminListVessels(ctx context.Context) ([]domain.Vessel, error) {
	return s.repo.ListVessels(ctx, false)
}

func (s *ContentService) SaveVessel(ctx context.Context, in *domain.VesselInput) (*domain.Vessel, error) {
	if strings.TrimSpace(in.ID) == "" || strings.TrimSpace(in.Name) == "" {
		return nil, ErrInvalidInput
	}
	if !validVesselTypes[in.VesselType] {
		return nil, ErrInvalidInput
	}
	if in.CapacityTotal < 0 {
		return nil, ErrInvalidInput
	}
	if in.YearBuilt != nil && (*in.YearBuilt < 1900 || *in.YearBuilt > 2100) {
		return nil, ErrInvalidInput
	}
	var img *string
	if u := strings.TrimSpace(in.ImageURL); u != "" {
		img = &u
	}
	fac := in.Facilities
	if fac == nil {
		fac = []string{}
	}
	v := &domain.Vessel{
		ID: in.ID, Name: strings.TrimSpace(in.Name),
		Operator: strings.TrimSpace(in.Operator), VesselType: in.VesselType,
		CapacityTotal: in.CapacityTotal, YearBuilt: in.YearBuilt,
		ImageURL: img, Facilities: fac, Active: in.Active,
	}
	if v.Operator == "" {
		v.Operator = "Express Bahari"
	}
	if err := s.repo.UpsertVessel(ctx, v); err != nil {
		return nil, err
	}
	return v, nil
}

func (s *ContentService) DeleteVessel(ctx context.Context, id string) error {
	ok, err := s.repo.DeleteVessel(ctx, id)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	return nil
}
