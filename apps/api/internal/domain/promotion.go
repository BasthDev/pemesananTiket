package domain

import (
	"encoding/json"
	"time"
)

type Promotion struct {
	ID                 string         `json:"id"`
	Tag                string         `json:"tag"`
	Title              string         `json:"title"`
	Sub                string         `json:"sub"`
	Detail             string         `json:"detail"`
	ImageURL           *string        `json:"image_url"`
	PointCosts         map[string]int `json:"point_costs"`
	MaxPassengers      int            `json:"max_passengers"`
	TripTypes          []string       `json:"trip_types"`
	ValidFrom          *time.Time     `json:"valid_from"`
	ValidUntil         *time.Time     `json:"valid_until"`
	RedeemValidityDays *int           `json:"redeem_validity_days"`
	BenefitType        string         `json:"benefit_type"`   // free_ticket | discount
	DiscountType       *string        `json:"discount_type"`  // percent | fixed
	DiscountValue      *float64       `json:"discount_value"` // persen atau IDR
	RedeemMode         string         `json:"redeem_mode"`    // points | claim
	Quota              *int           `json:"quota"`          // NULL = unlimited
	// MaxPerUser membatasi berapa kali satu user boleh redeem promo ini.
	// NULL = unlimited; DEFAULT di DB = 1.
	MaxPerUser *int `json:"max_per_user"`
	// StockRemaining dihitung saat list (quota - terpakai); nil = tanpa quota.
	StockRemaining      *int      `json:"stock_remaining,omitempty"`
	HonorIssuedAfterEnd bool      `json:"honor_issued_after_end"`
	Active              bool      `json:"active"`
	SortOrder           int       `json:"sort_order"`
	CreatedAt           time.Time `json:"created_at"`
}

// PromoInput adalah payload admin untuk create/update promo.
type PromoInput struct {
	ID                  string         `json:"id"`
	Tag                 string         `json:"tag"`
	Title               string         `json:"title"`
	Sub                 string         `json:"sub"`
	Detail              string         `json:"detail"`
	ImageURL            *string        `json:"image_url"`
	PointCosts          map[string]int `json:"point_costs"`
	MaxPassengers       int            `json:"max_passengers"`
	TripTypes           []string       `json:"trip_types"`
	ValidFrom           *time.Time     `json:"valid_from"`
	ValidUntil          *time.Time     `json:"valid_until"`
	RedeemValidityDays  *int           `json:"redeem_validity_days"`
	BenefitType         string         `json:"benefit_type"`
	DiscountType        *string        `json:"discount_type"`
	DiscountValue       *float64       `json:"discount_value"`
	RedeemMode          string         `json:"redeem_mode"`
	Quota               *int           `json:"quota"`
	MaxPerUser          *int           `json:"max_per_user"`
	HonorIssuedAfterEnd bool           `json:"honor_issued_after_end"`
	Active              *bool          `json:"active"`
	SortOrder           int            `json:"sort_order"`
}

type PromoRedemption struct {
	ID            string     `json:"id"`
	UserID        string     `json:"user_id"`
	PromoID       string     `json:"promo_id"`
	Class         string     `json:"class"`
	PointsCost    int        `json:"points_cost"`
	Status        string     `json:"status"`
	BookingID     *string    `json:"booking_id"`
	ExpiresAt     *time.Time `json:"expires_at"`
	CreatedAt     time.Time  `json:"created_at"`
	BenefitType   string     `json:"benefit_type"`
	DiscountType  *string    `json:"discount_type"`
	DiscountValue *float64   `json:"discount_value"`
}

type RedeemInput struct {
	Class string `json:"class"`
}

// MarshalPointCosts is a helper kept for clarity when scanning JSONB.
func ParsePointCosts(raw json.RawMessage) (map[string]int, error) {
	out := map[string]int{}
	if len(raw) == 0 {
		return out, nil
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return out, nil
}
