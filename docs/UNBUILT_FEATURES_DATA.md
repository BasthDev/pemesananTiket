# Data untuk Fitur yang Belum Dibangun (Go API)

Dokumen ini berisi skema tabel + seed data untuk fitur yang **sudah direncanakan**. Status terkini:

| # | Fitur | Status |
|---|---|---|
| 1 | Payment transactions | ✅ SUDAH DIBANGUN |
| 2 | Notifications | 🟡 SEBAGIAN — push FCM sudah jalan (migrasi 018 `device_tokens` + `POST/DELETE /notifications/devices`); **in-app notification center (tabel `notifications` + list/read endpoints) BELUM dibangun** |
| 3 | Banners | ✅ SUDAH DIBANGUN (migrasi 019 + `GET /banners` + admin CRUD §7.6) |
| 4 | Ports | ✅ SUDAH DIBANGUN (migrasi 019 + `GET /ports` + admin CRUD + layar Destinasi) |
| 5 | Vessels | ✅ SUDAH DIBANGUN (migrasi 019 + `sailings.vessel_id` + `GET /vessels` + admin CRUD + layar Armada) |
| 6 | Housekeeping sweep | ✅ SUDAH DIBANGUN (`POST /admin/sweep` — expire holds + redemptions) |

Migrasi `019_content.sql` (banners/ports/vessels) sudah dijalankan. Migrasi `018_device_tokens.sql` juga sudah dijalankan.

---

## 1. Payment Transactions (`009_payment_transactions.sql`) — ✅ SUDAH DIBANGUN

Payment gateway sudah terintegrasi: `internal/gateway` (interface `Gateway` + Midtrans Snap client), `service.PaymentService`, `handler.PaymentHandler`, repo `payment_transactions`. Endpoint: `POST /bookings/{id}/pay` (return `mode: paid|redirect`) + webhook `POST /api/v1/payments/midtrans/notify`. Total bayar selalu dari `bookings.total_price` (server-side), tidak pernah dari client. Mobile membuka `redirect_url` via `expo-web-browser` lalu polling status. Aktif saat `MIDTRANS_SERVER_KEY` diisi; kosong = mode mock.

```sql
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  method TEXT NOT NULL,                 -- 'qris','gopay','va_bca','indomaret','card', dst
  channel_order_id TEXT,                -- ID dari payment gateway
  gross_amount INT NOT NULL CHECK (gross_amount >= 0),
  fee_amount INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','failed','expired','refunded')),
  gateway_response JSONB NOT NULL DEFAULT '{}'::jsonb,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_paytx_booking
  ON public.payment_transactions(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_paytx_status
  ON public.payment_transactions(status) WHERE status = 'pending';
```

Catatan implementasi Go:
- Endpoint webhook `POST /api/v1/payments/webhook` (public, diverifikasi signature gateway)
- `service.PaymentService` update `bookings.status='paid'` + insert `points_ledger` dalam satu tx — reuse pola `BookingService.PayBooking`
- Method IDs sudah didefinisikan di mobile `payment/[id].tsx` (`METHOD_GROUPS`)

---

## 2. Notifications (`010_notifications.sql`) — 🟡 SEBAGIAN

**Sudah dibangun:** push notification via Firebase Cloud Messaging — tabel `device_tokens` (migrasi 018), endpoint `POST/DELETE /api/v1/notifications/devices`, trigger kirim di booking paid/cancel/refund/adjustment. Kredensial Firebase via env `FIREBASE_*`; kosong = nonaktif. Detail: `API.md` §6.9.

**Belum dibangun:** in-app notification center (bell icon + list + mark read). Skema di bawah masih relevan untuk fase berikutnya:

```sql
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'info'
    CHECK (type IN ('booking','promo','points','reminder','system')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  data JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {"booking_id":"...","route":"..."}
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications(user_id, created_at DESC) WHERE read_at IS NULL;
```

Seed contoh (untuk user tertentu, opsional — digenerate runtime oleh service):

```sql
-- Contoh payload yang akan ditulis service nanti:
-- {"type":"booking","title":"Tiket Dikonfirmasi","body":"Tiket Ba Banda Aceh → Sabang telah lunas","data":{"booking_id":"<uuid>"}}
-- {"type":"reminder","title":"Berangkat Besok","body":"KM Express Bahari 2 berangkat 10:00 dari Banda Aceh","data":{"booking_id":"<uuid>"}}
```

Endpoint yang dibutuhkan:
- `GET /api/v1/notifications` — list + unread count
- `POST /api/v1/notifications/{id}/read`
- `POST /api/v1/notifications/read-all`
- Trigger/cron opsional: insert reminder H-1 dari `bookings` berstatus `paid`

---

## 3. Banners / Hero Carousel (`011_banners.sql`) — ✅ SUDAH DIBANGUN

Diimplementasikan di migrasi `019_content.sql` (tabel `banners` + 2 seed). Endpoint `GET /api/v1/banners` (public, filter active + window waktu) + admin CRUD `/admin/banners`. Mobile: slider banner di home di atas slider promo, `link_type` promo/route/url ditangani client.

Home saat ini hanya menampilkan `promotions` di `SnapCardSlider`. Kalau mau banner promo terpisah dari katalog promo (banner tanpa redeem/poin):

```sql
CREATE TABLE IF NOT EXISTS public.banners (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  link_type TEXT NOT NULL DEFAULT 'none'
    CHECK (link_type IN ('none','promo','route','url')),
  link_target TEXT NOT NULL DEFAULT '',   -- promo id / route id / URL
  sort_order INT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.banners (id, title, subtitle, image_url, link_type, link_target, sort_order) VALUES
  ('banner-ramadan', 'Promo Ramadhan Spesial', 'Diskon khusus rute Jawa – Bali', NULL, 'promo', 'tiket-gratis-poin', 1),
  ('banner-newroute', 'Rute Baru Karimunjawa', 'Sekarang bisa pesan online dari NYX', NULL, 'route', 'jepara-karimunjawa', 2);
```

Endpoint: `GET /api/v1/banners` (filter `active` + window `starts_at`/`ends_at`).

---

## 4. Pelabuhan / Destinations (`012_ports.sql`) — ✅ SUDAH DIBANGUN

Diimplementasikan di migrasi `019_content.sql` (tabel `ports` + 13 seed). Endpoint `GET /api/v1/ports` + admin CRUD `/admin/ports`. Mobile: layar `destinasi.tsx` (quick action "Destinasi" di home).

```sql
CREATE TABLE IF NOT EXISTS public.ports (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  province TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  description TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.ports (id, name, city, province, sort_order) VALUES
  ('tunda', 'Pelabuhan Ujong Batee', 'Banda Aceh', 'Aceh', 1),
  ('sabang', 'Pelabuhan Sabang', 'Sabang', 'Aceh', 2),
  ('jepara', 'Pelabuhan Tanjung Mas', 'Jepara', 'Jawa Tengah', 3),
  ('kartini', 'Pelabuhan Kartini', 'Jepara', 'Jawa Tengah', 4),
  ('kupang', 'Pelabuhan Tenau', 'Kupang', 'Nusa Tenggara Timur', 5),
  ('guepi', 'Pelabuhan Guepi', 'Rote', 'Nusa Tenggara Timur', 6),
  ('ilir', 'Pelabuhan 36 Ilir', 'Palembang', 'Sumatera Selatan', 7),
  ('muntok', 'Pelabuhan Muntok', 'Muntok', 'Kepulauan Bangka Belitung', 8),
  ('pipi', 'Pelabuhan Pipi', 'Pangkal Pinang', 'Kepulauan Bangka Belitung', 9),
  ('tanjung', 'Pelabuhan Tanjung Perak', 'Gresik', 'Jawa Timur', 10),
  ('bawean', 'Pelabuhan Bawean', 'Bawean', 'Jawa Timur', 11),
  ('kalianget', 'Pelabuhan Kalianget', 'Kalianget', 'Jawa Timur', 12),
  ('kangean', 'Pelabuhan Kangean', 'Kangean', 'Jawa Timur', 13);
```

Opsional: tambah kolom `port_from_id`/`port_to_id` ke `ferry_routes` agar rute terhubung ke master pelabuhan.

---

## 5. Armada Kapal (`013_vessels.sql`) — ✅ SUDAH DIBANGUN

Diimplementasikan di migrasi `019_content.sql` (tabel `vessels` + 16 seed + `sailings.vessel_id` di-backfill by carrier name — 28 jadwal ter-link). Endpoint `GET /api/v1/vessels` + admin CRUD `/admin/vessels`; `vessel_id` juga ada di payload sailing & input admin sailing. Mobile: layar `armada.tsx` (quick action "Armada" di home).

Saat ini `sailings.carrier` cuma string. Kalau mau halaman detail armada (foto, spesifikasi, fasilitas):

```sql
CREATE TABLE IF NOT EXISTS public.vessels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  operator TEXT NOT NULL DEFAULT 'Express Bahari',
  vessel_type TEXT NOT NULL DEFAULT 'fast_boat'
    CHECK (vessel_type IN ('fast_boat','ro_ro','passenger','cargo')),
  capacity_total INT NOT NULL DEFAULT 0,
  year_built INT,
  image_url TEXT,
  facilities JSONB NOT NULL DEFAULT '[]'::jsonb,  -- ["AC","Toilet","TV","Makanan"]
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.vessels (id, name, vessel_type, capacity_total, facilities) VALUES
  ('km-eb-1', 'KM Express Bahari 1', 'fast_boat', 100, '["AC","Toilet","Snack"]'),
  ('km-eb-2', 'KM Express Bahari 2', 'fast_boat', 100, '["AC","Toilet","Snack"]'),
  ('km-eb-3', 'KM Express Bahari 3', 'fast_boat', 100, '["AC","Toilet","Snack"]'),
  ('km-eb-4', 'KM Express Bahari 4', 'fast_boat', 100, '["AC","Toilet","Snack"]'),
  ('km-eb-5', 'KM Express Bahari 5', 'ro_ro', 200, '["AC","Toilet","TV","Makanan"," mushola"]'),
  ('km-eb-6', 'KM Express Bahari 6', 'ro_ro', 200, '["AC","Toilet","TV","Makanan"]'),
  ('km-eb-7', 'KM Express Bahari 7', 'ro_ro', 150, '["AC","Toilet"]'),
  ('km-eb-8', 'KM Express Bahari 8', 'ro_ro', 200, '["AC","Toilet","TV","Makanan"]'),
  ('km-eb-9', 'KM Express Bahari 9', 'ro_ro', 200, '["AC","Toilet","TV","Makanan"]'),
  ('km-bahari-jaya', 'KM Bahari Jaya', 'ro_ro', 250, '["AC","Toilet","TV","Makanan"," mushola"]'),
  ('km-bahari-jaya-2', 'KM Bahari Jaya 2', 'ro_ro', 250, '["AC","Toilet","TV","Makanan"]'),
  ('km-sinar-bahari', 'KM Sinar Bahari', 'passenger', 300, '["AC","Toilet","TV","Makanan"," mushola"]'),
  ('km-sinar-bahari-2', 'KM Sinar Bahari 2', 'passenger', 300, '["AC","Toilet","TV","Makanan"]'),
  ('km-bahari-mulia', 'KM Bahari Mulia', 'passenger', 280, '["AC","Toilet","TV","Makanan"]'),
  ('km-bahari-express', 'KM Bahari Express', 'ro_ro', 220, '["AC","Toilet","TV","Makanan"]'),
  ('km-bahari-express-2', 'KM Bahari Express 2', 'ro_ro', 220, '["AC","Toilet","TV","Makanan"]');
```

Opsional: `sailings.vessel_id TEXT REFERENCES vessels(id)` pengganti/pendamping `carrier` string. Mapping nama carrier seed → vessel id ada di daftar atas.

---

## 6. Jadwal Kadaluarsa Otomatis (Housekeeping) — ✅ SUDAH DIBANGUN

Endpoint `POST /api/v1/admin/sweep` (admin only) mengeksekusi kedua UPDATE di bawah dan mengembalikan counter `{expired_bookings, expired_redemptions}`. Booking `held` juga di-sweep otomatis tiap 30 detik oleh sweeper internal; endpoint ini menutup redemption expiry + trigger manual.

```sql
-- Contoh cron (pg_cron) atau dipanggil endpoint admin:
UPDATE public.bookings
SET status = 'expired', updated_at = NOW()
WHERE status = 'held' AND payment_expires_at < NOW();

UPDATE public.promo_redemptions
SET status = 'expired'
WHERE status = 'issued' AND expires_at < NOW();
```

Endpoint opsional: `POST /api/v1/admin/sweep` (protected, service-role only).

---

## Prioritas Saran

| Fitur | Kenapa duluan |
| :--- | :--- |
| Payment transactions | Blocker untuk gateway asli; pola tx-nya sama dengan booking |
| Notifications | Paling terasa user (konfirmasi, pengingat H-1) |
| Vessels | `carrier` sudah string — tinggal link ke master data |
| Banners | Mudah, langsung memperkaya home |
| Ports | Berguna kalau ada fitur cari/jelajah destinasi |
