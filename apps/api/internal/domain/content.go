package domain

import "time"

// ---------- Banners (hero carousel home) ----------

type Banner struct {
	ID         string     `json:"id"`
	Title      string     `json:"title"`
	Subtitle   string     `json:"subtitle"`
	ImageURL   *string    `json:"image_url"`
	LinkType   string     `json:"link_type"`   // none | promo | route | url
	LinkTarget string     `json:"link_target"` // promo id / route id / URL
	SortOrder  int        `json:"sort_order"`
	Active     bool       `json:"active"`
	StartsAt   *time.Time `json:"starts_at"`
	EndsAt     *time.Time `json:"ends_at"`
	CreatedAt  time.Time  `json:"created_at"`
}

type BannerInput struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	Subtitle   string `json:"subtitle"`
	ImageURL   string `json:"image_url"`
	LinkType   string `json:"link_type"`
	LinkTarget string `json:"link_target"`
	SortOrder  int    `json:"sort_order"`
	Active     bool   `json:"active"`
	StartsAt   string `json:"starts_at"` // RFC3339 / "2006-01-02", kosong = null
	EndsAt     string `json:"ends_at"`
}

// ---------- Ports (master data pelabuhan) ----------

type Port struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	City        string    `json:"city"`
	Province    string    `json:"province"`
	ImageURL    *string   `json:"image_url"`
	Description string    `json:"description"`
	SortOrder   int       `json:"sort_order"`
	Active      bool      `json:"active"`
	CreatedAt   time.Time `json:"created_at"`
}

type PortInput struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	City        string `json:"city"`
	Province    string `json:"province"`
	ImageURL    string `json:"image_url"`
	Description string `json:"description"`
	SortOrder   int    `json:"sort_order"`
	Active      bool   `json:"active"`
}

// ---------- Vessels (master data armada) ----------

type Vessel struct {
	ID            string    `json:"id"`
	Name          string    `json:"name"`
	Operator      string    `json:"operator"`
	VesselType    string    `json:"vessel_type"` // fast_boat | ro_ro | passenger | cargo
	CapacityTotal int       `json:"capacity_total"`
	YearBuilt     *int      `json:"year_built"`
	ImageURL      *string   `json:"image_url"`
	Facilities    []string  `json:"facilities"`
	Active        bool      `json:"active"`
	CreatedAt     time.Time `json:"created_at"`
}

type VesselInput struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Operator      string   `json:"operator"`
	VesselType    string   `json:"vessel_type"`
	CapacityTotal int      `json:"capacity_total"`
	YearBuilt     *int     `json:"year_built"`
	ImageURL      string   `json:"image_url"`
	Facilities    []string `json:"facilities"`
	Active        bool     `json:"active"`
}
