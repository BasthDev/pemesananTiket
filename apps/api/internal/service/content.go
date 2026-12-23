package service

import (
	"context"
	"strings"
	"sync"
	"time"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

// contentCacheTTL — cache server-side untuk list publik (jarang berubah,
// dibaca tiap buka app). Mutasi admin langsung meng-invalidate.
const contentCacheTTL = 60 * time.Second

// ContentService — master data banners, ports, vessels.
type ContentService struct {
	repo *repository.ContentRepository

	mu        sync.RWMutex
	banners   []domain.Banner
	bannersAt time.Time
	ports     []domain.Port
	portsAt   time.Time
	vessels   []domain.Vessel
	vesselsAt time.Time
}

func NewContentService(repo *repository.ContentRepository) *ContentService {
	return &ContentService{repo: repo}
}

// invalidate dipanggil setelah mutasi admin agar cache publik langsung fresh.
func (s *ContentService) invalidate() {
	s.mu.Lock()
	s.banners, s.ports, s.vessels = nil, nil, nil
	s.mu.Unlock()
}

// ---------- Banners ----------

var validLinkTypes = map[string]bool{
	"none": true, "promo": true, "route": true, "url": true,
}

func (s *ContentService) ListBanners(ctx context.Context) ([]domain.Banner, error) {
	s.mu.RLock()
	if s.banners != nil && time.Since(s.bannersAt) < contentCacheTTL {
		out := s.banners
		s.mu.RUnlock()
		cacheHit("banners")
		return out, nil
	}
	s.mu.RUnlock()
	cacheMiss("banners")

	b, err := s.repo.ListActiveBanners(ctx, time.Now())
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.banners, s.bannersAt = b, time.Now()
	s.mu.Unlock()
	return b, nil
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
	s.invalidate()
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
	s.invalidate()
	return nil
}

// ---------- Ports ----------

func (s *ContentService) ListPorts(ctx context.Context) ([]domain.Port, error) {
	s.mu.RLock()
	if s.ports != nil && time.Since(s.portsAt) < contentCacheTTL {
		out := s.ports
		s.mu.RUnlock()
		cacheHit("ports")
		return out, nil
	}
	s.mu.RUnlock()
	cacheMiss("ports")

	p, err := s.repo.ListPorts(ctx, true)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.ports, s.portsAt = p, time.Now()
	s.mu.Unlock()
	return p, nil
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
	s.invalidate()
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
	s.invalidate()
	return nil
}

// ---------- Vessels ----------

var validVesselTypes = map[string]bool{
	"fast_boat": true, "ro_ro": true, "passenger": true, "cargo": true,
}

func (s *ContentService) ListVessels(ctx context.Context) ([]domain.Vessel, error) {
	s.mu.RLock()
	if s.vessels != nil && time.Since(s.vesselsAt) < contentCacheTTL {
		out := s.vessels
		s.mu.RUnlock()
		cacheHit("vessels")
		return out, nil
	}
	s.mu.RUnlock()
	cacheMiss("vessels")

	v, err := s.repo.ListVessels(ctx, true)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.vessels, s.vesselsAt = v, time.Now()
	s.mu.Unlock()
	return v, nil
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
	s.invalidate()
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
	s.invalidate()
	return nil
}
