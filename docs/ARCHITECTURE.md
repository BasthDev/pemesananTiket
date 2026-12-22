# Arsitektur NYX

## Diagram Alur Sistem

```mermaid
flowchart LR
  subgraph Mobile["apps/mobile (Expo + React Native)"]
    Screens["Screens: Beranda, Pesan, Promo, Kupon Saya, Tiket, Profil"]
    Toast["PopupHost (Toast Notification)"]
    AuthCtx["AuthProvider (lib/auth.tsx)"]
    AuthSvc["AuthService → Supabase Auth"]
    ApiCli["apiClient (JSON + Multipart)"]
    Svcs["Services: trips, bookings, payments, points, promotions"]
  end

  subgraph Supabase["Supabase"]
    SBAuth["Supabase Auth (Email + OTP)"]
    SBDB["PostgreSQL (profiles, trips, bookings, promos, poin)"]
    SBStorage["Supabase Storage (bucket: avatars)"]
  end

  subgraph API["apps/api (Golang)"]
    CORS["CORS Middleware"]
    JWT["JWT Middleware (ES256 JWKS / HS256)"]
    Admin["AdminOnly Middleware (ADMIN_EMAILS)"]
    Handlers["Handlers: profile, trip, booking, payment, points, promotion"]
    Services["Services: validasi bisnis + coupon engine"]
    Repos["Repositories (pgxpool, tx + row locks)"]
    Midtrans["Gateway: Midtrans Snap / QRIS test / mock"]
  end

  AdminWeb["Web Admin (eksternal)"]

  Screens --> Toast
  Screens --> AuthCtx
  AuthCtx --> AuthSvc -- "Direct Auth" --> SBAuth
  Screens --> Svcs --> ApiCli
  ApiCli -- "Bearer JWT" --> CORS --> JWT
  JWT --> Handlers --> Services --> Repos --> SBDB
  AdminWeb -- "Bearer JWT admin" --> JWT --> Admin --> Handlers
  Handlers --> Midtrans
  Handlers --> SBStorage
```

## Struktur Monorepo

```text
nyx-project/
├── apps/
│   ├── api/                         # Backend Golang
│   │   ├── cmd/server/main.go       # Entrypoint HTTP server + timeout
│   │   ├── internal/
│   │   │   ├── config/config.go     # Env loader (DB, Supabase, payment, ADMIN_EMAILS)
│   │   │   ├── database/postgres.go # Koneksi pgxpool
│   │   │   ├── domain/              # Struct: profile, trip, booking, payment, points, promotion
│   │   │   ├── gateway/             # midtrans.go, qris.go, testpay.go
│   │   │   ├── handler/             # HTTP handlers per domain
│   │   │   ├── middleware/
│   │   │   │   ├── auth.go          # Verifikasi JWT Supabase (JWKS ECDSA / HMAC)
│   │   │   │   ├── cors.go          # Middleware CORS
│   │   │   │   └── admin.go         # Gate email ADMIN_EMAILS untuk /admin/*
│   │   │   ├── repository/          # Query SQL (tx-aware, row locks)
│   │   │   ├── router/router.go     # Registrasi semua route
│   │   │   └── service/             # Business logic + error sentinels
│   │   ├── migrations/              # 001–013 skema Supabase Postgres
│   │   ├── deploy/                  # systemd unit + nginx conf (VPS)
│   │   ├── Dockerfile
│   │   └── go.mod
│   └── mobile/                      # Aplikasi Expo React Native
│       └── src/
│           ├── app/                 # Expo Router screens
│           ├── components/          # UI components (app-ui, CouponCard, dll)
│           ├── config/              # env.ts & network.ts
│           ├── lib/                 # auth.tsx, apiClient.ts, supabase.ts, theme, utils
│           └── services/            # auth, user, trips, bookings, payments, points, promotions
├── docs/                            # Dokumentasi proyek
├── docker-compose.yml
└── package.json
```

## Pembagian Tanggung Jawab

| Domain | Ditangani Oleh | Catatan |
| :--- | :--- | :--- |
| Sign In / Sign Up / Logout / OTP | Mobile → Supabase Auth | Direct via `@supabase/supabase-js` |
| Ganti Password | Mobile → Supabase Auth | Verifikasi password lama dulu |
| Profil & Avatar | Mobile → API → PostgreSQL + Storage | Avatar max 5 MB, MIME divalidasi server |
| Katalog rute/jadwal kapal | API → `ferry_routes` + `sailings` | `capacity` = sisa kursi real-time |
| Admin inventory (rute, jadwal, harga, kelas, kapal) | Web admin → `/api/v1/admin/*` | CRUD penuh; hapus diblokir bila sudah ada booking |
| Promo/kupon (coupon engine) | API → `promotions` + `promo_redemptions` | Benefit `free_ticket`/`discount`, mode `points`/`claim`, `quota`, `max_per_user`, window kampanye |
| Booking | API → `bookings` | Hold atomik, kursi di-reserve, voucher divalidasi ulang |
| Perubahan tiket (refund/reschedule/upgrade) | API → `booking_adjustments` | Khusus tiket `paid`, deadline H-6; selisih >0 → charge Snap baru, ≤0 → apply langsung; refund via gateway async |
| Pembayaran | API → gateway (Midtrans/QRIS test/mock) | Webhook signature-verified, idempotent settle |
| Poin member | API → `user_points` + `point_transactions` | Ledger append-only, balance di-lock saat mutasi |

## Alur Kritis

### Hold → Bayar → Settle

1. `POST /bookings/hold` — validasi promo (masih aktif? kuota? max_per_user? pax? trip_type? kelas?), reserve kursi atomik, kunci voucher `issued→used` bila `redemption_id` ada, `total_price` dipotong benefit kupon.
2. `POST /bookings/{id}/pay` — `mode:"paid"` langsung lunas (gratis/mock); `mode:"redirect"` kembalikan Snap URL; `mode:"test"` QRIS dummy.
3. Webhook Midtrans / test settle — verifikasi signature + status gateway + gross amount → settle atomik (booking `paid`, poin `earn_booking`). Booking expired tapi dibayar → late-paid revive + voucher re-attach.
4. Cancel/expire — kursi dikembalikan, voucher kembali `issued`/`expired`, attempt pembayaran pending ditutup.

### Adjustment (Ubah Tiket)

1. `POST /bookings/{id}/quote` — simulasi dampak (refund amount / selisih harga) tanpa mengubah state.
2. `POST /bookings/{id}/{refund|reschedule|upgrade}` — booking + semua sailing terkait di-lock `FOR UPDATE` (sorted → anti deadlock), `HasOpen` menolak perubahan ganda.
3. `diff ≤ 0` → `applyChangePlan` dalam satu tx: expire hold stale → restore kursi lama → reserve kursi baru → update booking → adjustment `completed`. Refund dieksekusi async via gateway; gagal → `refund_required` (antrian manual admin).
4. `diff > 0` → adjustment `awaiting_payment` + charge Snap baru (`payment_transactions.adjustment_id`); settle oleh webhook Midtrans yang sama → `SettleAdjustmentCharge` → apply plan + poin dari selisih.
5. Charge `expire`/`deny`/`cancel` → adjustment auto-`failed`, booking bebas diajukan ulang; pembayaran telat → auto-refund.

### Coupon Engine

- `redeem_mode=points`: user tukar poin (`point_costs` per kelas) → saldo dicek `FOR UPDATE`.
- `redeem_mode=claim`: klaim gratis, tetap makan `quota` global.
- `quota` & `max_per_user` dicek di dalam tx dengan baris promo `FOR UPDATE` → tidak bisa race.
- Voucher menyimpan snapshot benefit → edit promo tidak mengubah voucher terbit.
- `honor_issued_after_end=true` → voucher tetap bisa dipakai walau promo sudah di-cut.

## Deployment

- **API:** VPS `api.basthstudio.my.id`, systemd `nyx-api`, di belakang nginx + Cloudflare WARP. Env di `/opt/nyx-api/.env`.
- **DB/Auth/Storage:** Supabase project `ngijvoaaxuaswgvvcxpg`.
- **Mobile:** Expo, env `EXPO_PUBLIC_API_URL` menunjuk API produksi.
- Migrasi SQL di-apply manual ke Supabase (via `DATABASE_URL` pooler) — selalu backup dulu.
