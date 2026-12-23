package domain

import (
	"encoding/json"
	"time"
)

type Profile struct {
	UserID    string          `json:"user_id"`
	FullName  string          `json:"full_name"`
	Username  *string         `json:"username"`
	Bio       string          `json:"bio"`
	AvatarURL string          `json:"avatar_url"`
	BirthDate *string         `json:"birth_date"`
	Age       *int            `json:"age"`
	Gender    string          `json:"gender"`
	Phone     string          `json:"phone"`
	Extra     json.RawMessage `json:"extra"`
	CreatedAt time.Time       `json:"created_at"`
	UpdatedAt time.Time       `json:"updated_at"`
}

type UpsertProfileInput struct {
	FullName  string          `json:"full_name"`
	Username  *string         `json:"username"`
	Bio       string          `json:"bio"`
	AvatarURL string          `json:"avatar_url"`
	BirthDate *string         `json:"birth_date"`
	Age       *int            `json:"age"`
	Gender    string          `json:"gender"`
	Phone     string          `json:"phone"`
	Extra     json.RawMessage `json:"extra"`
}
