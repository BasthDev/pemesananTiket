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
	VesselID      *string        `json:"vessel_id"` // link ke master vessels (opsional)
	Active        bool           `json:"active"`
	CreatedAt     time.Time      `json:"created_at"`
}

type RouteWithSailings struct {
	FerryRoute
	Sailings []Sailing `json:"sailings"`
}

// AdminSailing adalah sailing + konteks rute untuk panel admin.
type AdminSailing struct {
	Sailing
	FromName string `json:"from_name"`
	ToName   string `json:"to_name"`
}

// RouteInput payload admin untuk create/update ferry_routes.
type RouteInput struct {
	ID        string `json:"id"`
	FromName  string `json:"from_name"`
	ToName    string `json:"to_name"`
	Active    bool   `json:"active"`
	SortOrder int    `json:"sort_order"`
}

// SailingInput payload admin untuk create/update sailings.
// Capacity = kapasitas MAKS per kelas; service menghitung ulang sisa
// kursi (capacity) dari kapasitas lama dikurangi tiket terjual.
type SailingInput struct {
	ID            string         `json:"id"`
	RouteID       string         `json:"route_id"`
	DepartTime    string         `json:"depart_time"` // "HH:MM" atau "HH:MM:SS"
	ArriveTime    string         `json:"arrive_time"`
	DurationLabel string         `json:"duration_label"`
	Carrier       string         `json:"carrier"` // nama kapal
	Price         int            `json:"price"`
	ClassPrices   map[string]int `json:"class_prices"`
	DaysOfWeek    []int32        `json:"days_of_week"` // 0=Min..6=Sab; kosong = harian
	Capacity      map[string]int `json:"capacity"`     // total per kelas
	VesselID      string         `json:"vessel_id"`    // opsional — id di tabel vessels
	Active        bool           `json:"active"`
}
