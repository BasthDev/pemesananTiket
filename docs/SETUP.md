# Panduan Setup Lokal

## 1. Prasyarat

- **Go** `1.22+` (module saat ini menggunakan `go 1.27.4`)
- **Node.js** `20+` & npm
- **Akun Supabase** (Auth, PostgreSQL, Storage bucket `avatars`)
- **Expo Go** di perangkat fisik atau Android Emulator / iOS Simulator

---

## 2. Konfigurasi Environment Variable

### Backend (`apps/api/.env`)

```env
PORT=8080
DATABASE_URL=postgres://<user>:<password>@<host>:5432/<db>?sslmode=require
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_JWT_SECRET=<jwt-secret-dari-dashboard>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key-rahasia>
SUPABASE_AVATAR_BUCKET=avatars
ADMIN_EMAILS=admin@example.com

# Payment gateway (opsional — kosong = mock, pay langsung lunas)
PAYMENT_PROVIDER=midtrans        # midtrans | test | ""
MIDTRANS_SERVER_KEY=
MIDTRANS_IS_PRODUCTION=false
TEST_QRIS_MERCHANT_ID=
TEST_QRIS_MERCHANT_NAME=

# Push notification via Firebase Cloud Messaging (opsional)
# Kosongkan semua = fitur nonaktif total (device tetap bisa register,
# pengiriman di-skip). Ambil dari Firebase Console → Project Settings →
# Service Accounts → Generate new private key.
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
```

### Mobile (`apps/mobile/.env`)

```env
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
EXPO_PUBLIC_API_URL=http://localhost:8080/api/v1
```

> **Catatan:** File `src/config/network.ts` otomatis mengganti `localhost` / `127.0.0.1` dengan IP host Expo Metro bundler (atau `10.0.2.2` di Android Emulator), sehingga perangkat fisik di Wi-Fi yang sama tetap dapat terhubung ke Golang API lokal.

---

## 3. Menjalankan Aplikasi

### Backend Golang

```powershell
cd d:\nyx-project\apps\api
go run ./cmd/server
```

Atau via Docker Compose dari root:

```powershell
cd d:\nyx-project
docker compose up --build
```

### Mobile Expo

```powershell
cd d:\nyx-project\apps\mobile
npm install
npm run start
```

### Dari Root Workspace

```powershell
cd d:\nyx-project
npm run dev     # Windows Terminal split pane (API + Mobile)
```

---

## 4. Verifikasi & Troubleshooting

- **Cek API:** Buka `http://localhost:8080/health` → pastikan response `{"status":"ok","db":"connected"}`.
- **Upload avatar gagal (`502`):** Pastikan bucket `avatars` sudah dibuat di Supabase Storage (Public bucket) dan `SUPABASE_SERVICE_ROLE_KEY` benar.
- **OTP tidak masuk ke email:** Cek template **Confirm signup** di Supabase Auth (pastikan berisi `{{ .Token }}`) serta folder spam/rate limit SMTP Supabase.
- **Network error di HP fisik:** Pastikan HP dan komputer berada pada jaringan Wi-Fi yang sama dan Windows Firewall mengizinkan port `8080`.
