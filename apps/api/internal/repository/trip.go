package repository

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
)

type TripRepository struct {
	db *pgxpool.Pool
}

func NewTripRepository(db *pgxpool.Pool) *TripRepository {
	return &TripRepository{db: db}
}

func (r *TripRepository) ListRoutesWithSailings(ctx context.Context) ([]domain.RouteWithSailings, error) {
	routeRows, err := r.db.Query(ctx, `
		SELECT id, from_name, to_name, active, sort_order, created_at
		FROM public.ferry_routes
		WHERE active
		ORDER BY sort_order, id
	`)
	if err != nil {
		return nil, err
	}
	defer routeRows.Close()

	routes := []domain.RouteWithSailings{}
	routeIdx := map[string]int{}
	for routeRows.Next() {
		var rt domain.FerryRoute
		if err := routeRows.Scan(&rt.ID, &rt.FromName, &rt.ToName, &rt.Active, &rt.SortOrder, &rt.CreatedAt); err != nil {
			return nil, err
		}
		routeIdx[rt.ID] = len(routes)
		routes = append(routes, domain.RouteWithSailings{FerryRoute: rt, Sailings: []domain.Sailing{}})
	}
	if err := routeRows.Err(); err != nil {
		return nil, err
	}
	if len(routes) == 0 {
		return routes, nil
	}

	sailRows, err := r.db.Query(ctx, `
		SELECT s.id, s.route_id, s.depart_time::text, s.arrive_time::text,
		       s.duration_label, s.carrier, s.price, s.class_prices, s.days_of_week,
		       s.capacity, s.capacity_total, s.vessel_id, s.active, s.created_at
		FROM public.sailings s
		WHERE s.active
		ORDER BY s.route_id, s.depart_time
	`)
	if err != nil {
		return nil, err
	}
	defer sailRows.Close()

	sailings := []domain.Sailing{}
	for sailRows.Next() {
		var s domain.Sailing
		var priceRaw, capRaw, capTotalRaw []byte
		if err := sailRows.Scan(&s.ID, &s.RouteID, &s.DepartTime, &s.ArriveTime,
			&s.Duration, &s.Carrier, &s.Price, &priceRaw, &s.DaysOfWeek,
			&capRaw, &capTotalRaw, &s.VesselID, &s.Active, &s.CreatedAt); err != nil {
			return nil, err
		}
		if len(priceRaw) > 0 {
			if err := json.Unmarshal(priceRaw, &s.ClassPrices); err != nil {
				return nil, err
			}
		}
		if len(capRaw) > 0 {
			if err := json.Unmarshal(capRaw, &s.Capacity); err != nil {
				return nil, err
			}
		}
		if len(capTotalRaw) > 0 {
			if err := json.Unmarshal(capTotalRaw, &s.CapacityTotal); err != nil {
				return nil, err
			}
		}
		sailings = append(sailings, s)
	}
	if err := sailRows.Err(); err != nil {
		return nil, err
	}

	for _, s := range sailings {
		idx, ok := routeIdx[s.RouteID]
		if !ok {
			continue
		}
		// public.sailings.capacity now stores real-time remaining seats.
		s.Available = make(map[string]int, len(s.Capacity))
		for class, rem := range s.Capacity {
			if rem < 0 {
				rem = 0
			}
			s.Available[class] = rem
		}
		routes[idx].Sailings = append(routes[idx].Sailings, s)
	}

	return routes, nil
}

// GetSailingForUpdate locks the sailing row inside a transaction so
// concurrent holds/restores on the same sailing serialize cleanly.
func (r *TripRepository) GetSailingForUpdate(ctx context.Context, tx pgx.Tx, id string) (*domain.Sailing, error) {
	var s domain.Sailing
	var priceRaw, capRaw, capTotalRaw []byte
	err := tx.QueryRow(ctx, `
		SELECT id, route_id, depart_time::text, arrive_time::text,
		       duration_label, carrier, price, class_prices, days_of_week,
		       capacity, capacity_total, vessel_id, active, created_at
		FROM public.sailings
		WHERE id = $1
		FOR UPDATE
	`, id).Scan(&s.ID, &s.RouteID, &s.DepartTime, &s.ArriveTime,
		&s.Duration, &s.Carrier, &s.Price, &priceRaw, &s.DaysOfWeek,
		&capRaw, &capTotalRaw, &s.VesselID, &s.Active, &s.CreatedAt)
	if err != nil {
		return nil, err
	}
	if len(priceRaw) > 0 {
		if err := json.Unmarshal(priceRaw, &s.ClassPrices); err != nil {
			return nil, err
		}
	}
	if len(capRaw) > 0 {
		if err := json.Unmarshal(capRaw, &s.Capacity); err != nil {
			return nil, err
		}
	}
	if len(capTotalRaw) > 0 {
		if err := json.Unmarshal(capTotalRaw, &s.CapacityTotal); err != nil {
			return nil, err
		}
	}
	return &s, nil
}

// ReserveSeats atomically checks and deducts qty seats from sailings.capacity[class].
// Returns false when the class does not exist or remaining seats are insufficient.
// Caller must be inside a transaction (ideally holding the row lock via GetSailingForUpdate).
func (r *TripRepository) ReserveSeats(ctx context.Context, tx pgx.Tx, sailingID, class string, qty int) (bool, error) {
	tag, err := tx.Exec(ctx, `
		UPDATE public.sailings
		SET capacity = jsonb_set(
			capacity,
			ARRAY[$2],
			to_jsonb((capacity->>$2)::int - $3),
			false
		)
		WHERE id = $1
		  AND capacity ? $2
		  AND (capacity->>$2)::int >= $3
	`, sailingID, class, qty)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

// ---------- Admin inventory ----------

func scanSailing(row interface {
	Scan(dest ...any) error
}) (*domain.Sailing, error) {
	var s domain.Sailing
	var priceRaw, capRaw, capTotalRaw []byte
	if err := row.Scan(&s.ID, &s.RouteID, &s.DepartTime, &s.ArriveTime,
		&s.Duration, &s.Carrier, &s.Price, &priceRaw, &s.DaysOfWeek,
		&capRaw, &capTotalRaw, &s.VesselID, &s.Active, &s.CreatedAt); err != nil {
		return nil, err
	}
	if len(priceRaw) > 0 {
		if err := json.Unmarshal(priceRaw, &s.ClassPrices); err != nil {
			return nil, err
		}
	}
	if len(capRaw) > 0 {
		if err := json.Unmarshal(capRaw, &s.Capacity); err != nil {
			return nil, err
		}
	}
	if len(capTotalRaw) > 0 {
		if err := json.Unmarshal(capTotalRaw, &s.CapacityTotal); err != nil {
			return nil, err
		}
	}
	return &s, nil
}

const sailingCols = `id, route_id, depart_time::text, arrive_time::text,
	duration_label, carrier, price, class_prices, days_of_week,
	capacity, capacity_total, vessel_id, active, created_at`

// ListAllRoutesWithSailings mengembalikan SEMUA rute + jadwal termasuk
// nonaktif — khusus admin.
func (r *TripRepository) ListAllRoutesWithSailings(ctx context.Context) ([]domain.RouteWithSailings, error) {
	routeRows, err := r.db.Query(ctx, `
		SELECT id, from_name, to_name, active, sort_order, created_at
		FROM public.ferry_routes
		ORDER BY sort_order, id
	`)
	if err != nil {
		return nil, err
	}
	defer routeRows.Close()

	routes := []domain.RouteWithSailings{}
	routeIdx := map[string]int{}
	for routeRows.Next() {
		var rt domain.FerryRoute
		if err := routeRows.Scan(&rt.ID, &rt.FromName, &rt.ToName, &rt.Active, &rt.SortOrder, &rt.CreatedAt); err != nil {
			return nil, err
		}
		routeIdx[rt.ID] = len(routes)
		routes = append(routes, domain.RouteWithSailings{FerryRoute: rt, Sailings: []domain.Sailing{}})
	}
	if err := routeRows.Err(); err != nil {
		return nil, err
	}

	sailRows, err := r.db.Query(ctx, `
		SELECT `+sailingCols+`
		FROM public.sailings
		ORDER BY route_id, depart_time
	`)
	if err != nil {
		return nil, err
	}
	defer sailRows.Close()

	for sailRows.Next() {
		s, err := scanSailing(sailRows)
		if err != nil {
			return nil, err
		}
		if idx, ok := routeIdx[s.RouteID]; ok {
			routes[idx].Sailings = append(routes[idx].Sailings, *s)
		}
	}
	return routes, sailRows.Err()
}

// ListAllSailings flat list dengan nama rute — untuk admin booking view.
func (r *TripRepository) ListAllSailings(ctx context.Context) ([]domain.AdminSailing, error) {
	rows, err := r.db.Query(ctx, `
		SELECT s.id, s.route_id, s.depart_time::text, s.arrive_time::text,
		       s.duration_label, s.carrier, s.price, s.class_prices, s.days_of_week,
		       s.capacity, s.capacity_total, s.vessel_id, s.active, s.created_at,
		       rt.from_name, rt.to_name
		FROM public.sailings s
		JOIN public.ferry_routes rt ON rt.id = s.route_id
		ORDER BY rt.sort_order, s.depart_time
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []domain.AdminSailing{}
	for rows.Next() {
		var a domain.AdminSailing
		var s domain.Sailing
		var priceRaw, capRaw, capTotalRaw []byte
		if err := rows.Scan(&s.ID, &s.RouteID, &s.DepartTime, &s.ArriveTime,
			&s.Duration, &s.Carrier, &s.Price, &priceRaw, &s.DaysOfWeek,
			&capRaw, &capTotalRaw, &s.VesselID, &s.Active, &s.CreatedAt,
			&a.FromName, &a.ToName); err != nil {
			return nil, err
		}
		if len(priceRaw) > 0 {
			if err := json.Unmarshal(priceRaw, &s.ClassPrices); err != nil {
				return nil, err
			}
		}
		if len(capRaw) > 0 {
			if err := json.Unmarshal(capRaw, &s.Capacity); err != nil {
				return nil, err
			}
		}
		if len(capTotalRaw) > 0 {
			if err := json.Unmarshal(capTotalRaw, &s.CapacityTotal); err != nil {
				return nil, err
			}
		}
		a.Sailing = s
		out = append(out, a)
	}
	return out, rows.Err()
}

func (r *TripRepository) GetSailing(ctx context.Context, id string) (*domain.Sailing, error) {
	return scanSailing(r.db.QueryRow(ctx, `
		SELECT `+sailingCols+` FROM public.sailings WHERE id = $1
	`, id))
}

func (r *TripRepository) RouteExists(ctx context.Context, id string) (bool, error) {
	var ok bool
	err := r.db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM public.ferry_routes WHERE id = $1)`, id).Scan(&ok)
	return ok, err
}

func (r *TripRepository) GetRoute(ctx context.Context, id string) (*domain.FerryRoute, error) {
	var rt domain.FerryRoute
	err := r.db.QueryRow(ctx, `
		SELECT id, from_name, to_name, active, sort_order, created_at
		FROM public.ferry_routes WHERE id = $1
	`, id).Scan(&rt.ID, &rt.FromName, &rt.ToName, &rt.Active, &rt.SortOrder, &rt.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &rt, nil
}

func (r *TripRepository) CreateRoute(ctx context.Context, rt *domain.FerryRoute) error {
	return r.db.QueryRow(ctx, `
		INSERT INTO public.ferry_routes (id, from_name, to_name, active, sort_order)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING created_at
	`, rt.ID, rt.FromName, rt.ToName, rt.Active, rt.SortOrder).Scan(&rt.CreatedAt)
}

func (r *TripRepository) UpdateRoute(ctx context.Context, rt *domain.FerryRoute) (bool, error) {
	tag, err := r.db.Exec(ctx, `
		UPDATE public.ferry_routes
		SET from_name = $2, to_name = $3, active = $4, sort_order = $5
		WHERE id = $1
	`, rt.ID, rt.FromName, rt.ToName, rt.Active, rt.SortOrder)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

func (r *TripRepository) DeleteRoute(ctx context.Context, id string) (bool, error) {
	tag, err := r.db.Exec(ctx, `DELETE FROM public.ferry_routes WHERE id = $1`, id)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

func (r *TripRepository) CreateSailing(ctx context.Context, s *domain.Sailing) error {
	capJSON, _ := json.Marshal(s.CapacityTotal)
	remJSON, _ := json.Marshal(s.Capacity)
	priceJSON, _ := json.Marshal(s.ClassPrices)
	return r.db.QueryRow(ctx, `
		INSERT INTO public.sailings
			(route_id, depart_time, arrive_time, duration_label, carrier,
			 price, class_prices, days_of_week, capacity, capacity_total,
			 vessel_id, active)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
		RETURNING id, created_at
	`, s.RouteID, s.DepartTime, s.ArriveTime, s.Duration, s.Carrier,
		s.Price, priceJSON, s.DaysOfWeek, remJSON, capJSON, s.VesselID, s.Active).
		Scan(&s.ID, &s.CreatedAt)
}

// UpdateSailing menulis ulang jadwal. capacity (sisa kursi) DIHITUNG ULANG
// oleh service: remaining = capacity_total_baru - terjual, supaya kursi
// yang sudah dipesan tidak pernah dobel atau hilang.
func (r *TripRepository) UpdateSailing(ctx context.Context, s *domain.Sailing) (bool, error) {
	capJSON, _ := json.Marshal(s.Capacity)
	capTotalJSON, _ := json.Marshal(s.CapacityTotal)
	priceJSON, _ := json.Marshal(s.ClassPrices)
	tag, err := r.db.Exec(ctx, `
		UPDATE public.sailings SET
			route_id = $2, depart_time = $3, arrive_time = $4,
			duration_label = $5, carrier = $6, price = $7,
			class_prices = $8, days_of_week = $9,
			capacity = $10, capacity_total = $11, vessel_id = $12, active = $13
		WHERE id = $1
	`, s.ID, s.RouteID, s.DepartTime, s.ArriveTime, s.Duration, s.Carrier,
		s.Price, priceJSON, s.DaysOfWeek, capJSON, capTotalJSON, s.VesselID, s.Active)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

func (r *TripRepository) SailingHasBookings(ctx context.Context, id string) (bool, error) {
	var ok bool
	err := r.db.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM public.bookings
			WHERE sailing_id = $1 OR return_sailing_id = $1
		)
	`, id).Scan(&ok)
	return ok, err
}

func (r *TripRepository) RouteHasBookings(ctx context.Context, id string) (bool, error) {
	var ok bool
	err := r.db.QueryRow(ctx, `
		SELECT EXISTS(
			SELECT 1 FROM public.bookings b
			JOIN public.sailings s ON s.id = b.sailing_id OR s.id = b.return_sailing_id
			WHERE s.route_id = $1
		)
	`, id).Scan(&ok)
	return ok, err
}

func (r *TripRepository) DeleteSailing(ctx context.Context, id string) (bool, error) {
	tag, err := r.db.Exec(ctx, `DELETE FROM public.sailings WHERE id = $1`, id)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

// RestoreSeats atomically returns qty seats back to sailings.capacity[class],
// clamped to capacity_total[class] so remaining seats can never exceed the max.
// Caller must only invoke this for a booking that atomically transitioned out of 'held'.
func (r *TripRepository) RestoreSeats(ctx context.Context, tx pgx.Tx, sailingID, class string, qty int) error {
	_, err := tx.Exec(ctx, `
		UPDATE public.sailings
		SET capacity = jsonb_set(
			capacity,
			ARRAY[$2],
			to_jsonb(
				LEAST(
					COALESCE((capacity->>$2)::int, 0) + $3,
					COALESCE((capacity_total->>$2)::int, COALESCE((capacity->>$2)::int, 0) + $3)
				)
			),
			false
		)
		WHERE id = $1
		  AND capacity ? $2
	`, sailingID, class, qty)
	return err
}

// ListClasses mengembalikan semua nama kelas yang dipakai di sailings aktif.
// Sumber kebenaran kelas adalah key JSONB class_prices/capacity/capacity_total —
// kelas baru cukup ditambahkan admin lewat class_prices tanpa ubah kode.
func (r *TripRepository) ListClasses(ctx context.Context) ([]string, error) {
	rows, err := r.db.Query(ctx, `
		SELECT DISTINCT k FROM (
			SELECT jsonb_object_keys(class_prices) AS k FROM public.sailings WHERE active
			UNION ALL
			SELECT jsonb_object_keys(capacity) FROM public.sailings WHERE active
			UNION ALL
			SELECT jsonb_object_keys(capacity_total) FROM public.sailings WHERE active
		) t
		ORDER BY k
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var k string
		if err := rows.Scan(&k); err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	return out, rows.Err()
}
