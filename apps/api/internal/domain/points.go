package domain

import "time"

type PointTransaction struct {
	ID                string    `json:"id"`
	UserID            string    `json:"user_id"`
	Delta             int       `json:"delta"`
	Reason            string    `json:"reason"`
	BookingID         *string   `json:"booking_id"`
	PromoRedemptionID *string   `json:"promo_redemption_id"`
	Note              string    `json:"note"`
	CreatedAt         time.Time `json:"created_at"`
}

type PointAccount struct {
	UserID    string    `json:"user_id"`
	Balance   int       `json:"balance"`
	UpdatedAt time.Time `json:"updated_at"`
}
