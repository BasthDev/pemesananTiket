package config

import (
	"os"

	"github.com/joho/godotenv"
)

type Config struct {
	Port                 string
	SupabaseJWTSecret    string
	SupabaseURL          string
	SupabaseServiceKey   string
	SupabaseAvatarBucket string
	DatabaseURL          string

	// Payment gateway (Midtrans Snap). Kosong = mode mock (pay langsung sukses).
	MidtransServerKey string
	MidtransIsProd    bool
}

func Load() *Config {
	_ = godotenv.Load()

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	bucket := os.Getenv("SUPABASE_AVATAR_BUCKET")
	if bucket == "" {
		bucket = "avatars"
	}

	return &Config{
		Port:                 port,
		SupabaseJWTSecret:    os.Getenv("SUPABASE_JWT_SECRET"),
		SupabaseURL:          os.Getenv("SUPABASE_URL"),
		SupabaseServiceKey:   os.Getenv("SUPABASE_SERVICE_ROLE_KEY"),
		SupabaseAvatarBucket: bucket,
		DatabaseURL:          os.Getenv("DATABASE_URL"),
		MidtransServerKey:    os.Getenv("MIDTRANS_SERVER_KEY"),
		MidtransIsProd:       os.Getenv("MIDTRANS_IS_PRODUCTION") == "true",
	}
}
