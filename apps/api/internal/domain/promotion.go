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
	Active             bool           `json:"active"`
	SortOrder          int            `json:"sort_order"`
	CreatedAt          time.Time      `json:"created_at"`
}

type PromoRedemption struct {
	ID         string     `json:"id"`
	UserID     string     `json:"user_id"`
	PromoID    string     `json:"promo_id"`
	Class      string     `json:"class"`
	PointsCost int        `json:"points_cost"`
	Status     string     `json:"status"`
	BookingID  *string    `json:"booking_id"`
	ExpiresAt  *time.Time `json:"expires_at"`
	CreatedAt  time.Time  `json:"created_at"`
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
