package repository

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

type DeviceTokenRepository struct {
	db *pgxpool.Pool
}

func NewDeviceTokenRepository(db *pgxpool.Pool) *DeviceTokenRepository {
	return &DeviceTokenRepository{db: db}
}

// Upsert mendaftarkan/menyegarkan token device untuk user.
func (r *DeviceTokenRepository) Upsert(ctx context.Context, userID, token, platform string) error {
	_, err := r.db.Exec(ctx, `
		INSERT INTO public.device_tokens (user_id, token, platform)
		VALUES ($1, $2, $3)
		ON CONFLICT (user_id, token) DO UPDATE
		SET platform = EXCLUDED.platform, updated_at = NOW()
	`, userID, token, platform)
	return err
}

// DeleteByToken menghapus token (saat user logout / token revoked).
func (r *DeviceTokenRepository) DeleteByToken(ctx context.Context, userID, token string) error {
	_, err := r.db.Exec(ctx, `
		DELETE FROM public.device_tokens WHERE user_id = $1 AND token = $2
	`, userID, token)
	return err
}

// DeleteByTokenValue menghapus token di SEMUA user — dipakai saat FCM
// melaporkan token invalid (device uninstall/ganti token), jadi token
// mati tidak menumpuk di DB.
func (r *DeviceTokenRepository) DeleteByTokenValue(ctx context.Context, token string) error {
	_, err := r.db.Exec(ctx, `DELETE FROM public.device_tokens WHERE token = $1`, token)
	return err
}

// TokensByUser mengembalikan semua token aktif milik user.
func (r *DeviceTokenRepository) TokensByUser(ctx context.Context, userID string) ([]string, error) {
	rows, err := r.db.Query(ctx, `
		SELECT token FROM public.device_tokens WHERE user_id = $1
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var t string
		if err := rows.Scan(&t); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}
