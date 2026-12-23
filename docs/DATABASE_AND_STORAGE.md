# Database & Storage

PostgreSQL Supabase. Semua migrasi terletak di `apps/api/migrations/` dan dijalankan berurutan terhadap schema `public`.

## 1. Daftar Tabel

| Tabel | Migrasi | Keterangan |
|---|---|---|
| `profiles` | `001`, `002` | Profil user (relasi `auth.users`) |
| `ferry_routes` | `004` | Rute perjalanan (from → to) |
| `sailings` | `004`, `009_sailing_capacity_total` | Jadwal kapal per rute (carrier, jam, harga, kelas, kapasitas) |
| `user_points` | `005` | Saldo poin member per user |
| `point_transactions` | `005` | Ledger poin (delta +, reason) |
| `promotions` | `006`, `011`, `012`, `013` | Katalog promo/kupon + aturan benefit |
| `promo_redemptions` | `006`, `012` | Voucher yang diterbitkan per user |
| `bookings` | `007`, `008` | Pesanan (oneway/roundtrip, penumpang, status) |
| `payment_transactions` | `009`, `010`, `014` | Attempt pembayaran gateway (Midtrans/QRIS test) + charge selisih adjustment |
| `booking_adjustments` | `014` | Permintaan perubahan tiket paid: refund/reschedule/upgrade |
| `device_tokens` | `018` | Token FCM per device user (push notification) |
| `banners` | `019` | Hero carousel promo home (link ke promo/rute/url + window waktu) |
| `ports` | `019` | Master data pelabuhan (13 seed) |
| `vessels` | `019` | Master data armada kapal (16 seed) + fasilitas |
| `storage.objects` | `003` | Bucket `avatars` (Supabase Storage, bukan tabel app) |

## 2. Skema per Tabel

### `profiles`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `user_id` | UUID PK → `auth.users` | = `sub` JWT |
| `full_name`, `username` (unique), `bio`, `avatar_url` | TEXT |Profil dasar; avatar dari Supabase Storage |
| `birth_date`, `age`, `gender` | DATE/INT/TEXT | nullable |
| `extra` | JSONB | data ekstensi, di-merge saat update |
| `created_at`, `updated_at` | TIMESTAMPTZ | |

### `ferry_routes`

`id` (slug PK), `from_name`, `to_name`, `active`, `sort_order`, `created_at`.

### `sailings`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | UUID PK | |
| `route_id` | FK → `ferry_routes` | |
| `depart_time`, `arrive_time` | TEXT `HH:MM[:SS]` | |
| `duration_label`, `carrier` | TEXT | `carrier` = nama kapal |
| `price` | INT | harga dasar |
| `class_prices` | JSONB `{"Kelas": harga}` | |
| `days_of_week` | JSONB/int[] | `null` = harian; 0=Min..6=Sab |
| `capacity` | JSONB `{"Kelas": sisa}` | **real-time**, di-decrement saat hold |
| `capacity_total` | JSONB `{"Kelas": maks}` | diisi migrasi `009` |
| `vessel_id` | TEXT FK → `vessels` NULL | link ke master armada (migrasi `019`, backfill by `carrier` name) |
| `active`, `created_at` | | unique `(route_id, depart_time)` |

### `user_points` & `point_transactions`

- `user_points`: `user_id` PK, `balance` INT, `updated_at` — baris di-lock `FOR UPDATE` saat mutasi.
- `point_transactions`: ledger append-only — `delta`, `reason` (`earn_booking`, `redeem_promo`, …), `booking_id`, `promo_redemption_id`, `note`.

### `promotions`

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | TEXT PK | slug, mis. `hemat-pulang-pergi` |
| `tag`, `title`, `sub`, `detail`, `image_url` | TEXT | konten |
| `point_costs` | JSONB `{"Kelas": poin}` | mode `points` |
| `max_passengers` | INT | `0` = tanpa batas |
| `trip_types` | JSONB `["oneway","roundtrip"]` | |
| `valid_from`, `valid_until` | TIMESTAMPTZ | window kampanye, `NULL` = bebas |
| `redeem_validity_days` | INT | umur voucher, `NULL` → 30 hari |
| `benefit_type` | TEXT | `free_ticket` \| `discount` |
| `discount_type`, `discount_value` | TEXT / NUMERIC | `percent`\|`fixed` |
| `redeem_mode` | TEXT | `points` \| `claim` |
| `quota` | INT NULL | total voucher, `NULL` = unlimited |
| `max_per_user` | INT NULL DEFAULT 1 | maks redeem per user; `NULL` = unlimited |
| `honor_issued_after_end` | BOOL | voucher terbit tetap berlaku saat promo di-cut |
| `active`, `sort_order`, `created_at` | | |

### `promo_redemptions`

Voucher per user: `id`, `user_id`, `promo_id`, `class`, `points_cost`, `status` (`issued`/`used`/`expired`), `booking_id`, `expires_at`, plus **snapshot benefit** (`benefit_type`, `discount_type`, `discount_value`) — diisi saat redeem sehingga edit promo belakangan tidak mengubah voucher yang sudah terbit.

### `bookings`

`id`, `code` (UNIQUE, format `NYX-XXXXXX` — kode e-tiket/check-in), `user_id`, `sailing_id` (FK), `route_id`, `trip_type`, `class`, `passengers` (JSONB), `qty`, `departure_date`, `return_sailing_id`/`return_departure_date` (roundtrip), `unit_price`, `total_price` (sudah dipotong diskon kupon), `points_used`, `redemption_id` (FK → `promo_redemptions`), `status` (`pending`/`paid`/`expired`/`cancelled`/`refunded`), `payment_expires_at`, `paid_at`, `outbound_scanned_at`/`return_scanned_at` (check-in per leg, migrasi `015`), timestamps.

### `payment_transactions`

Satu baris per attempt bayar: `order_id` unik, `method`, `gross_amount`, `fee_amount`, `status` (`pending`/`paid`/`failed`/`expired`/`refunded`/`refund_required`), `payment_url`, `gateway_response` JSONB. Kolom `014`: `adjustment_id` (FK → `booking_adjustments`, NULL = pembayaran booking biasa) dan `refunded_amount` (akumulasi dana yang sudah di-refund — sisa refundable = `gross_amount - refunded_amount`).

### `device_tokens` (migrasi `018`)

Token FCM per device: `user_id` FK → `auth.users`, `token`, `platform`, unique `(user_id, token)` — upsert saat register, dihapus saat logout. Backend membaca token untuk kirim push via FCM HTTP v1.

### `banners` / `ports` / `vessels` (migrasi `019`)

- `banners`: konten hero home — `link_type` (`none`/`promo`/`route`/`url`) + `link_target`, `sort_order`, `active`, window `starts_at`/`ends_at`.
- `ports`: master pelabuhan — `name`, `city`, `province`, `description`, `sort_order`, `active`.
- `vessels`: master armada — `name`, `operator`, `vessel_type` (`fast_boat`/`ro_ro`/`passenger`/`cargo`), `capacity_total`, `year_built`, `facilities` JSONB array, `active`.

### `booking_adjustments`

Satu baris per permintaan perubahan tiket `paid` (maks 1 yang `open` per booking — ditegakkan `HasOpen` + unique parsial):

- `type`: `refund` | `reschedule` | `upgrade` (naik/turun kelas)
- `status`: `pending` → `awaiting_payment` (diff > 0, menunggu charge selisih) → `processing` → `completed` | `failed` | `refund_required`
- Field target: `new_sailing_id`/`new_departure_date`, `new_return_sailing_id`/`new_return_departure_date` (reschedule), `new_class`/`new_unit_price`/`new_total_price` (snapshot harga saat request), `difference` (+ bayar / − refund), `refund_amount`, `charge_payment_id` (FK → `payment_transactions`), `note`, `completed_at`.

## 3. Integritas & Race Safety

- **Kuota promo:** redeem mengunci baris `promotions ... FOR UPDATE` dalam tx → `quota` & `max_per_user` tidak bisa ditembus request konkuren.
- **Kursi:** `capacity` di-decrement atomik via `jsonb_set` + row lock pada `sailings`; update `capacity_total` admin menghitung ulang sisa = total baru − terjual.
- **Voucher:** status transisi `issued → used` atomik (`WHERE status='issued'`); release saat cancel/expire mengembalikan ke `issued`/`expired`.
- **Bayar:** booking di-lock row-level; `ExpirePendingByBooking` menutup attempt lama; webhook idempotent; late-paid me-reattach voucher.
- **Adjustment:** booking + semua sailing terkait di-lock `FOR UPDATE` (urutan id sorted → anti deadlock); `HasOpen` mencegah 2 perubahan konkuren; kursi lama direstore & baru di-reserve atomik dalam tx yang sama; charge selisih `expire`/`deny`/`cancel` → adjustment otomatis `failed` (`FailIfAwaitingPayment`, hanya jika masih `awaiting_payment`); pembayaran telat untuk adjustment yang sudah `failed` → tx `paid` lalu auto-refund.
- **FK proteksi:** `bookings.sailing_id` mencegah hapus sailing yang punya booking (API balas `409` dengan pesan jelas — gunakan `active=false` untuk nonaktifkan).
- **Check-in:** `MarkLegScanned` = single `UPDATE ... WHERE <leg>_scanned_at IS NULL` → scan ganda mustahil walau konkuren; expiry leg = tanggal + jam berangkat (WIB) + grace 1 jam.

## 4. Supabase Storage (`avatars`)

- Bucket **`avatars`** (public), limit 5 MB, MIME JPEG/PNG/WebP — dibuat migrasi `003`.
- Path: `{user_id}/avatar.{jpg|png|webp}`, upload `x-upsert: true` oleh API pakai `SUPABASE_SERVICE_ROLE_KEY` (client tidak perlu write access langsung).
- `avatar_url` disimpan dengan cache-buster `?t=<unix_ts>`.
