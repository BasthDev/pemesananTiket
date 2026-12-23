package service

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/repository"
)

// isUniqueViolation mendeteksi pelanggaran unique constraint Postgres
// (mis. duplikat route id atau jadwal route+jam yang sama) → 400, bukan 500.
func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

var (
	ErrNotFound           = errors.New("data tidak ditemukan")
	ErrSoldOut            = errors.New("kursi untuk kelas ini sudah penuh")
	ErrInsufficientPoints = errors.New("poin tidak cukup")
	ErrInvalidClass       = errors.New("kelas tidak valid")
	ErrInvalidState       = errors.New("status data tidak valid untuk aksi ini")
	ErrRedemptionInvalid  = errors.New("redeem promo tidak valid atau sudah dipakai")
	ErrPromoSoldOut       = errors.New("kuota voucher promo ini sudah habis")
	ErrPromoUserLimit     = errors.New("batas redeem promo ini untuk akunmu sudah tercapai")
	ErrInvalidInput       = errors.New("input tidak valid")
	ErrPaymentInProgress  = errors.New("pembayaran sedang diproses, coba lagi sebentar")
)

// routesCacheTTL — cache server-side untuk endpoint terpanas
// (/trips/routes). Perubahan admin langsung meng-invalidate cache,
// TTL hanya backstop untuk perubahan langsung di DB.
const routesCacheTTL = 15 * time.Second

type TripService struct {
	repo    *repository.TripRepository
	content *repository.ContentRepository // untuk validasi vessel_id

	cacheMu     sync.RWMutex
	routesCache []domain.RouteWithSailings
	routesAt    time.Time
}

func NewTripService(repo *repository.TripRepository, content *repository.ContentRepository) *TripService {
	return &TripService{repo: repo, content: content}
}

// invalidateRoutesCache dipanggil setelah mutasi rute/sailing oleh admin.
func (s *TripService) invalidateRoutesCache() {
	s.cacheMu.Lock()
	s.routesCache = nil
	s.routesAt = time.Time{}
	s.cacheMu.Unlock()
}

// Classes mengembalikan semua nama kelas yang dijual di sailings aktif.
func (s *TripService) Classes(ctx context.Context) ([]string, error) {
	return s.repo.ListClasses(ctx)
}

func (s *TripService) ListRoutes(ctx context.Context) ([]domain.RouteWithSailings, error) {
	s.cacheMu.RLock()
	if s.routesCache != nil && time.Since(s.routesAt) < routesCacheTTL {
		out := s.routesCache
		s.cacheMu.RUnlock()
		cacheHit("trips/routes")
		return out, nil
	}
	s.cacheMu.RUnlock()
	cacheMiss("trips/routes")

	routes, err := s.repo.ListRoutesWithSailings(ctx)
	if err != nil {
		return nil, err
	}
	s.cacheMu.Lock()
	s.routesCache = routes
	s.routesAt = time.Now()
	s.cacheMu.Unlock()
	return routes, nil
}

// ---------- Admin inventory (jadwal, kapal, harga, kelas) ----------

func (s *TripService) AdminListRoutes(ctx context.Context) ([]domain.RouteWithSailings, error) {
	return s.repo.ListAllRoutesWithSailings(ctx)
}

func (s *TripService) AdminListSailings(ctx context.Context) ([]domain.AdminSailing, error) {
	return s.repo.ListAllSailings(ctx)
}

func validRouteID(id string) bool {
	if id == "" || len(id) > 64 {
		return false
	}
	for _, r := range id {
		if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
			return false
		}
	}
	return true
}

func (s *TripService) CreateRoute(ctx context.Context, in *domain.RouteInput) (*domain.FerryRoute, error) {
	if !validRouteID(in.ID) || in.FromName == "" || in.ToName == "" {
		return nil, ErrInvalidInput
	}
	rt := &domain.FerryRoute{
		ID: in.ID, FromName: in.FromName, ToName: in.ToName,
		Active: true, SortOrder: in.SortOrder,
	}
	if err := s.repo.CreateRoute(ctx, rt); err != nil {
		if isUniqueViolation(err) {
			return nil, ErrInvalidInput
		}
		return nil, err
	}
	s.invalidateRoutesCache()
	return rt, nil
}

func (s *TripService) UpdateRoute(ctx context.Context, id string, in *domain.RouteInput) (*domain.FerryRoute, error) {
	if in.FromName == "" || in.ToName == "" {
		return nil, ErrInvalidInput
	}
	rt := &domain.FerryRoute{
		ID: id, FromName: in.FromName, ToName: in.ToName,
		Active: in.Active, SortOrder: in.SortOrder,
	}
	ok, err := s.repo.UpdateRoute(ctx, rt)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrNotFound
	}
	s.invalidateRoutesCache()
	return rt, nil
}

func (s *TripService) DeleteRoute(ctx context.Context, id string) error {
	has, err := s.repo.RouteHasBookings(ctx, id)
	if err != nil {
		return err
	}
	if has {
		return ErrInvalidState
	}
	ok, err := s.repo.DeleteRoute(ctx, id)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	s.invalidateRoutesCache()
	return nil
}

func parseClock(v string) (string, error) {
	if len(v) == 5 {
		v += ":00"
	}
	if _, err := time.Parse("15:04:05", v); err != nil {
		return "", ErrInvalidInput
	}
	return v, nil
}

func validateClassMap(m map[string]int, allowEmpty bool) bool {
	if len(m) == 0 {
		return allowEmpty
	}
	for k, v := range m {
		if k == "" || v < 0 {
			return false
		}
	}
	return true
}

func (s *TripService) validateSailing(ctx context.Context, in *domain.SailingInput) error {
	if _, err := parseClock(in.DepartTime); err != nil {
		return err
	}
	if _, err := parseClock(in.ArriveTime); err != nil {
		return err
	}
	if in.Price < 0 || in.Carrier == "" {
		return ErrInvalidInput
	}
	if !validateClassMap(in.ClassPrices, true) || !validateClassMap(in.Capacity, false) {
		return ErrInvalidInput
	}
	for _, d := range in.DaysOfWeek {
		if d < 0 || d > 6 {
			return ErrInvalidInput
		}
	}
	if in.VesselID != "" && s.content != nil {
		ok, err := s.content.VesselExists(ctx, in.VesselID)
		if err != nil {
			return err
		}
		if !ok {
			return ErrInvalidInput
		}
	}
	return nil
}

// vesselPtr mengubah string kosong → nil (kolom vessel_id nullable).
func vesselPtr(id string) *string {
	if id == "" {
		return nil
	}
	return &id
}

func (s *TripService) CreateSailing(ctx context.Context, in *domain.SailingInput) (*domain.Sailing, error) {
	if err := s.validateSailing(ctx, in); err != nil {
		return nil, err
	}
	exists, err := s.repo.RouteExists(ctx, in.RouteID)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, ErrInvalidInput
	}
	dep, _ := parseClock(in.DepartTime)
	arr, _ := parseClock(in.ArriveTime)
	sl := &domain.Sailing{
		RouteID: in.RouteID, DepartTime: dep, ArriveTime: arr,
		Duration: in.DurationLabel, Carrier: in.Carrier, Price: in.Price,
		ClassPrices: in.ClassPrices, DaysOfWeek: in.DaysOfWeek,
		Capacity: in.Capacity, CapacityTotal: in.Capacity,
		VesselID: vesselPtr(in.VesselID), Active: true,
	}
	if err := s.repo.CreateSailing(ctx, sl); err != nil {
		if isUniqueViolation(err) {
			return nil, ErrInvalidInput
		}
		return nil, err
	}
	s.invalidateRoutesCache()
	return sl, nil
}

func (s *TripService) UpdateSailing(ctx context.Context, id string, in *domain.SailingInput) (*domain.Sailing, error) {
	if err := s.validateSailing(ctx, in); err != nil {
		return nil, err
	}
	exists, err := s.repo.RouteExists(ctx, in.RouteID)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, ErrInvalidInput
	}
	cur, err := s.repo.GetSailing(ctx, id)
	if err != nil {
		return nil, err
	}
	if cur == nil {
		return nil, ErrNotFound
	}

	// Sisa kursi per kelas = total_lama - terjual. Total baru tidak boleh
	// membuat sisa negatif → clamp ke 0 (kursi terjual tetap terhitung).
	remaining := map[string]int{}
	for class, newTotal := range in.Capacity {
		sold := 0
		if cur.CapacityTotal != nil {
			if oldTotal, ok := cur.CapacityTotal[class]; ok {
				sold = oldTotal - cur.Capacity[class]
				if sold < 0 {
					sold = 0
				}
			}
		}
		rem := newTotal - sold
		if rem < 0 {
			rem = 0
		}
		remaining[class] = rem
	}

	dep, _ := parseClock(in.DepartTime)
	arr, _ := parseClock(in.ArriveTime)
	sl := &domain.Sailing{
		ID: id, RouteID: in.RouteID, DepartTime: dep, ArriveTime: arr,
		Duration: in.DurationLabel, Carrier: in.Carrier, Price: in.Price,
		ClassPrices: in.ClassPrices, DaysOfWeek: in.DaysOfWeek,
		Capacity: remaining, CapacityTotal: in.Capacity,
		VesselID: vesselPtr(in.VesselID), Active: in.Active,
	}
	ok, err := s.repo.UpdateSailing(ctx, sl)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrNotFound
	}
	s.invalidateRoutesCache()
	return sl, nil
}

func (s *TripService) DeleteSailing(ctx context.Context, id string) error {
	has, err := s.repo.SailingHasBookings(ctx, id)
	if err != nil {
		return err
	}
	if has {
		return ErrInvalidState
	}
	ok, err := s.repo.DeleteSailing(ctx, id)
	if err != nil {
		return err
	}
	if !ok {
		return ErrNotFound
	}
	s.invalidateRoutesCache()
	return nil
}
