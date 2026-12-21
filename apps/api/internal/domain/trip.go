package domain

import "time"

type FerryRoute struct {
	ID        string    `json:"id"`
	FromName  string    `json:"from_name"`
	ToName    string    `json:"to_name"`
	Active    bool      `json:"active"`
	SortOrder int       `json:"sort_order"`
	CreatedAt time.Time `json:"created_at"`
}

type Sailing struct {
	ID            string         `json:"id"`
	RouteID       string         `json:"route_id"`
	DepartTime    string         `json:"depart_time"`
	ArriveTime    string         `json:"arrive_time"`
	Duration      string         `json:"duration"`
	Carrier       string         `json:"carrier"`
	Price         int            `json:"price"`
	ClassPrices   map[string]int `json:"class_prices"`
	DaysOfWeek    []int32        `json:"days_of_week"`
	Capacity      map[string]int `json:"capacity"`
	CapacityTotal map[string]int `json:"capacity_total"`
	Available     map[string]int `json:"available"`
	Active        bool           `json:"active"`
	CreatedAt     time.Time      `json:"created_at"`
}

type RouteWithSailings struct {
	FerryRoute
	Sailings []Sailing `json:"sailings"`
}
