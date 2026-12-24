package config

import (
	"os"
	"strings"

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

	// AdminEmails: daftar email (comma-separated) yang boleh akses
	// /api/v1/admin/* — coupon engine CRUD untuk integrasi web admin.
	AdminEmails []string

	// AdminAPIKeys: peta API key → identitas operator untuk integrasi
	// sistem eksternal (petugas/pelabuhan milik partner). Request dengan
	// header X-Admin-Key yang cocok bypass JWT Supabase di endpoint
	// check-in, dan identitas operator ikut tercatat di context.
	// Format env ADMIN_API_KEYS: "key1=OperatorA,key2=OperatorB".
	// ADMIN_API_KEY tunggal tetap didukung (identitas "admin-key").
	AdminAPIKeys map[string]string

	// Firebase Cloud Messaging (push notification). Semua kosong = fitur
	// nonaktif: endpoint device tetap jalan, pengiriman di-skip diam-diam.
	// FIREBASE_PRIVATE_KEY diisi PEM service account (\n literal boleh).
	FirebaseProjectID   string
	FirebaseClientEmail string
	FirebasePrivateKey  string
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

	var adminEmails []string
	for _, e := range strings.Split(os.Getenv("ADMIN_EMAILS"), ",") {
		if e = strings.TrimSpace(e); e != "" {
			adminEmails = append(adminEmails, e)
		}
	}

	// ADMIN_API_KEYS="key1=Nama Operator,key2=Nama Operator2"
	adminAPIKeys := map[string]string{}
	for _, pair := range strings.Split(os.Getenv("ADMIN_API_KEYS"), ",") {
		if k, v, ok := strings.Cut(strings.TrimSpace(pair), "="); ok && k != "" {
			adminAPIKeys[k] = strings.TrimSpace(v)
		}
	}
	if single := os.Getenv("ADMIN_API_KEY"); single != "" {
		adminAPIKeys[single] = "admin-key"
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
		AdminEmails:          adminEmails,
		AdminAPIKeys:         adminAPIKeys,
		FirebaseProjectID:    os.Getenv("FIREBASE_PROJECT_ID"),
		FirebaseClientEmail:  os.Getenv("FIREBASE_CLIENT_EMAIL"),
		FirebasePrivateKey:   strings.ReplaceAll(os.Getenv("FIREBASE_PRIVATE_KEY"), `\n`, "\n"),
	}
}
