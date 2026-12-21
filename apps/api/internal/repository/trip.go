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
		       s.capacity, s.active, s.created_at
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
		var priceRaw, capRaw []byte
		if err := sailRows.Scan(&s.ID, &s.RouteID, &s.DepartTime, &s.ArriveTime,
			&s.Duration, &s.Carrier, &s.Price, &priceRaw, &s.DaysOfWeek,
			&capRaw, &s.Active, &s.CreatedAt); err != nil {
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
		sailings = append(sailings, s)
	}
	if err := sailRows.Err(); err != nil {
		return nil, err
	}

	// sold quantities per sailing+class (active bookings only),
	// counting the sailing as outbound leg OR return leg
	soldRows, err := r.db.Query(ctx, `
		SELECT leg.sailing_id, b.class, COALESCE(SUM(b.qty), 0)
		FROM public.bookings b
		JOIN LATERAL (
			VALUES (b.sailing_id), (b.return_sailing_id)
		) AS leg(sailing_id) ON leg.sailing_id IS NOT NULL
		WHERE b.status IN ('held', 'paid')
		  AND NOT (b.status = 'held' AND b.payment_expires_at < NOW())
		GROUP BY leg.sailing_id, b.class
	`)
	if err != nil {
		return nil, err
	}
	defer soldRows.Close()

	sold := map[string]map[string]int{} // sailingID -> class -> qty
	for soldRows.Next() {
		var sid, class string
		var qty int
		if err := soldRows.Scan(&sid, &class, &qty); err != nil {
			return nil, err
		}
		if sold[sid] == nil {
			sold[sid] = map[string]int{}
		}
		sold[sid][class] = qty
	}
	if err := soldRows.Err(); err != nil {
		return nil, err
	}

	for _, s := range sailings {
		idx, ok := routeIdx[s.RouteID]
		if !ok {
			continue
		}
		s.Available = map[string]int{}
		for class, cap := range s.Capacity {
			avail := cap - sold[s.ID][class]
			if avail < 0 {
				avail = 0
			}
			s.Available[class] = avail
		}
		routes[idx].Sailings = append(routes[idx].Sailings, s)
	}

	return routes, nil
}

// GetSailingForUpdate locks the sailing row inside a transaction so
// concurrent holds on the same sailing serialize (slot-capacity lock).
func (r *TripRepository) GetSailingForUpdate(ctx context.Context, tx pgx.Tx, id string) (*domain.Sailing, error) {
	var s domain.Sailing
	var priceRaw, capRaw []byte
	err := tx.QueryRow(ctx, `
		SELECT id, route_id, depart_time::text, arrive_time::text,
		       duration_label, carrier, price, class_prices, days_of_week,
		       capacity, active, created_at
		FROM public.sailings
		WHERE id = $1
		FOR UPDATE
	`, id).Scan(&s.ID, &s.RouteID, &s.DepartTime, &s.ArriveTime,
		&s.Duration, &s.Carrier, &s.Price, &priceRaw, &s.DaysOfWeek,
		&capRaw, &s.Active, &s.CreatedAt)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(priceRaw, &s.ClassPrices); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(capRaw, &s.Capacity); err != nil {
		return nil, err
	}
	return &s, nil
}
