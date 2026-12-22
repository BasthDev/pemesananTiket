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

	// Payment gateway. PAYMENT_PROVIDER: "midtrans" (default jika
	// MIDTRANS_SERVER_KEY diisi), "test" (QRIS dummy + settle simulasi,
	// KHUSUS development), "" → mock (pay langsung lunas).
	PaymentProvider    string
	MidtransServerKey  string
	MidtransIsProd     bool
	TestQRISMerchantID string
	TestQRISMerchantNm string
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
		PaymentProvider:      os.Getenv("PAYMENT_PROVIDER"),
		MidtransServerKey:    os.Getenv("MIDTRANS_SERVER_KEY"),
		MidtransIsProd:       os.Getenv("MIDTRANS_IS_PRODUCTION") == "true",
		TestQRISMerchantID:   os.Getenv("TEST_QRIS_MERCHANT_ID"),
		TestQRISMerchantNm:   os.Getenv("TEST_QRIS_MERCHANT_NAME"),
	}
}
