package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
)

type ProfileRepository struct {
	db *pgxpool.Pool
}

func NewProfileRepository(db *pgxpool.Pool) *ProfileRepository {
	return &ProfileRepository{db: db}
}

func (r *ProfileRepository) GetByUserID(ctx context.Context, userID string) (*domain.Profile, error) {
	var p domain.Profile
	q := `
		SELECT user_id, full_name, username, bio, avatar_url, birth_date::text, age, gender, phone, extra, created_at, updated_at
		FROM public.profiles
		WHERE user_id = $1
	`
	err := r.db.QueryRow(ctx, q, userID).Scan(
		&p.UserID,
		&p.FullName,
		&p.Username,
		&p.Bio,
		&p.AvatarURL,
		&p.BirthDate,
		&p.Age,
		&p.Gender,
		&p.Phone,
		&p.Extra,
		&p.CreatedAt,
		&p.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (r *ProfileRepository) Upsert(ctx context.Context, userID string, in domain.UpsertProfileInput) (*domain.Profile, error) {
	extra := in.Extra
	if len(extra) == 0 {
		extra = json.RawMessage("{}")
	}

	var p domain.Profile
	q := `
		INSERT INTO public.profiles (user_id, full_name, username, bio, avatar_url, birth_date, age, gender, phone, extra, updated_at)
		VALUES ($1, $2, NULLIF($3, ''), $4, $5, NULLIF($6, '')::date, $7, $8, $9, $10::jsonb, NOW())
		ON CONFLICT (user_id) DO UPDATE SET
			full_name = EXCLUDED.full_name,
			username = COALESCE(EXCLUDED.username, public.profiles.username),
			bio = EXCLUDED.bio,
			avatar_url = CASE WHEN EXCLUDED.avatar_url = '' THEN public.profiles.avatar_url ELSE EXCLUDED.avatar_url END,
			birth_date = COALESCE(EXCLUDED.birth_date, public.profiles.birth_date),
			age = COALESCE(EXCLUDED.age, public.profiles.age),
			gender = CASE WHEN EXCLUDED.gender = '' THEN public.profiles.gender ELSE EXCLUDED.gender END,
			phone = CASE WHEN EXCLUDED.phone = '' THEN public.profiles.phone ELSE EXCLUDED.phone END,
			extra = public.profiles.extra || EXCLUDED.extra,
			updated_at = NOW()
		RETURNING user_id, full_name, username, bio, avatar_url, birth_date::text, age, gender, phone, extra, created_at, updated_at
	`
	err := r.db.QueryRow(
		ctx,
		q,
		userID,
		in.FullName,
		in.Username,
		in.Bio,
		in.AvatarURL,
		in.BirthDate,
		in.Age,
		in.Gender,
		in.Phone,
		[]byte(extra),
	).Scan(
		&p.UserID,
		&p.FullName,
		&p.Username,
		&p.Bio,
		&p.AvatarURL,
		&p.BirthDate,
		&p.Age,
		&p.Gender,
		&p.Phone,
		&p.Extra,
		&p.CreatedAt,
		&p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func (r *ProfileRepository) UpdateAvatarURL(ctx context.Context, userID, avatarURL string) (*domain.Profile, error) {
	var p domain.Profile
	q := `
		INSERT INTO public.profiles (user_id, avatar_url, updated_at)
		VALUES ($1, $2, NOW())
		ON CONFLICT (user_id) DO UPDATE SET
			avatar_url = EXCLUDED.avatar_url,
			updated_at = NOW()
		RETURNING user_id, full_name, username, bio, avatar_url, birth_date::text, age, gender, phone, extra, created_at, updated_at
	`
	err := r.db.QueryRow(ctx, q, userID, avatarURL).Scan(
		&p.UserID,
		&p.FullName,
		&p.Username,
		&p.Bio,
		&p.AvatarURL,
		&p.BirthDate,
		&p.Age,
		&p.Gender,
		&p.Phone,
		&p.Extra,
		&p.CreatedAt,
		&p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return &p, nil
}
