package repository

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
)

// ContentRepository — master data banners, ports, vessels.
// Pola sama dengan repository lain: pool langsung, tanpa tx (single-row ops).
type ContentRepository struct {
	db *pgxpool.Pool
}

func NewContentRepository(db *pgxpool.Pool) *ContentRepository {
	return &ContentRepository{db: db}
}

// ---------- Banners ----------

const bannerCols = `id, title, subtitle, image_url, link_type, link_target,
	sort_order, active, starts_at, ends_at, created_at`

func scanBanner(row interface{ Scan(dest ...any) error }) (*domain.Banner, error) {
	var b domain.Banner
	err := row.Scan(&b.ID, &b.Title, &b.Subtitle, &b.ImageURL, &b.LinkType,
		&b.LinkTarget, &b.SortOrder, &b.Active, &b.StartsAt, &b.EndsAt, &b.CreatedAt)
	return &b, err
}

// ListActiveBanners untuk publik: active + dalam window starts_at/ends_at.
func (r *ContentRepository) ListActiveBanners(ctx context.Context, now time.Time) ([]domain.Banner, error) {
	rows, err := r.db.Query(ctx, `
		SELECT `+bannerCols+` FROM public.banners
		WHERE active
		  AND (starts_at IS NULL OR starts_at <= $1)
		  AND (ends_at IS NULL OR ends_at >= $1)
		ORDER BY sort_order, id
	`, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Banner{}
	for rows.Next() {
		b, err := scanBanner(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *b)
	}
	return out, rows.Err()
}

func (r *ContentRepository) ListAllBanners(ctx context.Context) ([]domain.Banner, error) {
	rows, err := r.db.Query(ctx, `
		SELECT `+bannerCols+` FROM public.banners ORDER BY sort_order, id
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Banner{}
	for rows.Next() {
		b, err := scanBanner(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *b)
	}
	return out, rows.Err()
}

func (r *ContentRepository) UpsertBanner(ctx context.Context, b *domain.Banner) error {
	return r.db.QueryRow(ctx, `
		INSERT INTO public.banners
			(id, title, subtitle, image_url, link_type, link_target,
			 sort_order, active, starts_at, ends_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
		ON CONFLICT (id) DO UPDATE SET
			title = EXCLUDED.title, subtitle = EXCLUDED.subtitle,
			image_url = EXCLUDED.image_url, link_type = EXCLUDED.link_type,
			link_target = EXCLUDED.link_target, sort_order = EXCLUDED.sort_order,
			active = EXCLUDED.active, starts_at = EXCLUDED.starts_at,
			ends_at = EXCLUDED.ends_at
		RETURNING created_at
	`, b.ID, b.Title, b.Subtitle, b.ImageURL, b.LinkType, b.LinkTarget,
		b.SortOrder, b.Active, b.StartsAt, b.EndsAt).Scan(&b.CreatedAt)
}

func (r *ContentRepository) DeleteBanner(ctx context.Context, id string) (bool, error) {
	tag, err := r.db.Exec(ctx, `DELETE FROM public.banners WHERE id = $1`, id)
	return tag.RowsAffected() > 0, err
}

// ---------- Ports ----------

const portCols = `id, name, city, province, image_url, description,
	sort_order, active, created_at`

func scanPort(row interface{ Scan(dest ...any) error }) (*domain.Port, error) {
	var p domain.Port
	err := row.Scan(&p.ID, &p.Name, &p.City, &p.Province, &p.ImageURL,
		&p.Description, &p.SortOrder, &p.Active, &p.CreatedAt)
	return &p, err
}

func (r *ContentRepository) ListPorts(ctx context.Context, activeOnly bool) ([]domain.Port, error) {
	q := `SELECT ` + portCols + ` FROM public.ports`
	if activeOnly {
		q += ` WHERE active`
	}
	q += ` ORDER BY sort_order, id`
	rows, err := r.db.Query(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Port{}
	for rows.Next() {
		p, err := scanPort(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *p)
	}
	return out, rows.Err()
}

func (r *ContentRepository) UpsertPort(ctx context.Context, p *domain.Port) error {
	return r.db.QueryRow(ctx, `
		INSERT INTO public.ports
			(id, name, city, province, image_url, description, sort_order, active)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
		ON CONFLICT (id) DO UPDATE SET
			name = EXCLUDED.name, city = EXCLUDED.city,
			province = EXCLUDED.province, image_url = EXCLUDED.image_url,
			description = EXCLUDED.description, sort_order = EXCLUDED.sort_order,
			active = EXCLUDED.active
		RETURNING created_at
	`, p.ID, p.Name, p.City, p.Province, p.ImageURL, p.Description,
		p.SortOrder, p.Active).Scan(&p.CreatedAt)
}

func (r *ContentRepository) DeletePort(ctx context.Context, id string) (bool, error) {
	tag, err := r.db.Exec(ctx, `DELETE FROM public.ports WHERE id = $1`, id)
	return tag.RowsAffected() > 0, err
}

// ---------- Vessels ----------

const vesselCols = `id, name, operator, vessel_type, capacity_total,
	year_built, image_url, facilities, active, created_at`

func scanVessel(row interface{ Scan(dest ...any) error }) (*domain.Vessel, error) {
	var v domain.Vessel
	var facRaw []byte
	err := row.Scan(&v.ID, &v.Name, &v.Operator, &v.VesselType, &v.CapacityTotal,
		&v.YearBuilt, &v.ImageURL, &facRaw, &v.Active, &v.CreatedAt)
	if err != nil {
		return nil, err
	}
	if len(facRaw) > 0 {
		if err := json.Unmarshal(facRaw, &v.Facilities); err != nil {
			return nil, err
		}
	}
	if v.Facilities == nil {
		v.Facilities = []string{}
	}
	return &v, nil
}

func (r *ContentRepository) ListVessels(ctx context.Context, activeOnly bool) ([]domain.Vessel, error) {
	q := `SELECT ` + vesselCols + ` FROM public.vessels`
	if activeOnly {
		q += ` WHERE active`
	}
	q += ` ORDER BY name`
	rows, err := r.db.Query(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.Vessel{}
	for rows.Next() {
		v, err := scanVessel(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *v)
	}
	return out, rows.Err()
}

func (r *ContentRepository) UpsertVessel(ctx context.Context, v *domain.Vessel) error {
	facJSON, _ := json.Marshal(v.Facilities)
	return r.db.QueryRow(ctx, `
		INSERT INTO public.vessels
			(id, name, operator, vessel_type, capacity_total,
			 year_built, image_url, facilities, active)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
		ON CONFLICT (id) DO UPDATE SET
			name = EXCLUDED.name, operator = EXCLUDED.operator,
			vessel_type = EXCLUDED.vessel_type,
			capacity_total = EXCLUDED.capacity_total,
			year_built = EXCLUDED.year_built, image_url = EXCLUDED.image_url,
			facilities = EXCLUDED.facilities, active = EXCLUDED.active
		RETURNING created_at
	`, v.ID, v.Name, v.Operator, v.VesselType, v.CapacityTotal,
		v.YearBuilt, v.ImageURL, facJSON, v.Active).Scan(&v.CreatedAt)
}

// VesselExists dipakai validasi sailings.vessel_id.
func (r *ContentRepository) VesselExists(ctx context.Context, id string) (bool, error) {
	var ok bool
	err := r.db.QueryRow(ctx,
		`SELECT EXISTS(SELECT 1 FROM public.vessels WHERE id = $1)`, id).Scan(&ok)
	return ok, err
}

func (r *ContentRepository) DeleteVessel(ctx context.Context, id string) (bool, error) {
	tag, err := r.db.Exec(ctx, `DELETE FROM public.vessels WHERE id = $1`, id)
	return tag.RowsAffected() > 0, err
}
