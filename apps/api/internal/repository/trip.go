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
		       s.capacity, s.capacity_total, s.active, s.created_at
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
			&capRaw, &capTotalRaw, &s.Active, &s.CreatedAt); err != nil {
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
		       capacity, capacity_total, active, created_at
		FROM public.sailings
		WHERE id = $1
		FOR UPDATE
	`, id).Scan(&s.ID, &s.RouteID, &s.DepartTime, &s.ArriveTime,
		&s.Duration, &s.Carrier, &s.Price, &priceRaw, &s.DaysOfWeek,
		&capRaw, &capTotalRaw, &s.Active, &s.CreatedAt)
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
