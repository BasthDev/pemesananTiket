# Referensi Golang API (`apps/api`)

Base URL produksi: `https://api.basthstudio.my.id`
Base URL default lokal: `http://<HOST>:8080/api/v1`

Semua endpoint `/api/v1/*` (kecuali `POST /api/v1/payments/midtrans/notify`) wajib menyertakan header:

```http
Authorization: Bearer <supabase_access_token>
```

Middleware memverifikasi JWT menggunakan **ES256 (JWKS Supabase `/auth/v1/.well-known/jwks.json`)** atau **HS256 (`SUPABASE_JWT_SECRET`)**.

Endpoint `/api/v1/admin/*` additionally wajib email user ada di env `ADMIN_EMAILS` (comma-separated). User biasa → `403 admin only`.

Format error umum:

```json
{ "error": "pesan error dalam bahasa Indonesia" }
```

Kode status: `400` input tidak valid · `401` token tidak valid · `402` poin tidak cukup · `403` bukan admin · `404` tidak ditemukan · `409` state/kursi/kuota konflik · `429`-style limit pakai `400` · `502` gateway eksternal gagal.

---

## 1. Health Check

- **Endpoint:** `GET /health`
- **Auth:** Tidak diperlukan
- **Response `200 OK`:**
```json
{ "status": "ok", "db": "connected" }
```
- **Response `503`:** `{ "status": "db_down" }`

---

## 2. Profil

### 2.1 Ambil Profil Saya

- **Endpoint:** `GET /api/v1/profile`
- **Auth:** Bearer JWT
- **Response `200 OK`:**
```json
{
  "auth": { "id": "uuid-user", "email": "user@example.com", "role": "authenticated" },
  "profile": {
    "user_id": "uuid-user",
    "full_name": "Nama Lengkap",
    "username": "nyxuser",
    "bio": "Halo",
    "avatar_url": "https://<project>.supabase.co/storage/v1/object/public/avatars/<uid>/avatar.jpg?t=1700000000",
    "birth_date": "2000-05-10",
    "age": 26,
    "gender": "Male",
    "extra": {},
    "created_at": "2026-01-01T00:00:00Z",
    "updated_at": "2026-01-01T00:00:00Z"
  }
}
```

### 2.2 Buat / Perbarui Profil

- **Endpoint:** `PUT /api/v1/profile`
- **Auth:** Bearer JWT
- **Body:**
```json
{
  "full_name": "Nama Lengkap",
  "username": "nyxuser",
  "bio": "Bio singkat",
  "birth_date": "2000-05-10",
  "age": 26,
  "gender": "Male",
  "extra": {}
}
```
- **Catatan:** `avatar_url` tidak ditimpa bila kosong/tidak dikirim. `username` unik → `409`.

### 2.3 Upload Foto Profil

- **Endpoint:** `POST /api/v1/profile/avatar`
- **Auth:** Bearer JWT
- **Content-Type:** `multipart/form-data`, field `avatar`
- **Validasi:** maks **5 MB**, MIME `image/jpeg|png|webp` (deteksi via `http.DetectContentType`)
- **Proses:** upload ke Supabase Storage bucket `avatars` path `{user_id}/avatar.{ext}` (`x-upsert: true`), simpan URL + cache-buster `?t=<unix_ts>` ke `profiles.avatar_url`.
- **Response `200`:** objek `Profile` terbaru.

---

## 3. Trips (Rute & Jadwal Kapal)

### 3.1 Daftar Rute + Jadwal

- **Endpoint:** `GET /api/v1/trips/routes`
- **Auth:** Bearer JWT
- **Response `200 OK`:**
```json
{
  "routes": [
    {
      "id": "bandaaceh-sabang",
      "from_name": "Banda Aceh",
      "to_name": "Sabang",
      "active": true,
      "sort_order": 1,
      "sailings": [
        {
          "id": "uuid",
          "route_id": "bandaaceh-sabang",
          "depart_time": "09:30",
          "arrive_time": "10:15",
          "duration": "± 45 mnt",
          "carrier": "KM Express Bahari 5",
          "price": 98000,
          "class_prices": { "Ekonomi": 98000, "Kabin": 98000, "Suite": 123000 },
          "days_of_week": null,
          "capacity": { "Ekonomi": 42, "Kabin": 18, "Suite": 5 },
          "capacity_total": { "Ekonomi": 60, "Kabin": 30, "Suite": 10 },
          "available": { "Ekonomi": 42, "Kabin": 18, "Suite": 5 },
          "vessel_id": "km-eb-5",
          "active": true,
          "created_at": "2026-01-01T00:00:00Z"
        }
      ]
    }
  ]
}
```

**Semantik field `sailings`:**

| Field | Arti |
|---|---|
| `capacity` | **sisa kursi real-time** per kelas (berkurang saat booking hold) |
| `capacity_total` | kapasitas maksimum per kelas |
| `available` | alias `capacity` (sisa kursi) untuk client |
| `days_of_week` | `null`/kosong = tiap hari; `[0..6]` = Min..Sab |
| `class_prices` | harga per kelas — key = nama kelas (lihat §3.2) |
| `carrier` | nama kapal (string legacy) |
| `vessel_id` | id kapal di master `vessels` — `null` bila tidak ter-link; lookup detail via `GET /vessels` (§3.3) |

Hanya rute & jadwal `active = true` dan dalam `days_of_week` yang muncul.

> **Performa:** endpoint list publik di-cache server-side — routes 15dtk,
> promotions 30dtk, banners/ports/vessels 60dtk (invalidate instan saat
> admin mutasi data terkait). Stok promo bisa stale ≤30dtk di list, tapi
> redeem tetap divalidasi atomik di DB.
> `available` bisa stale beberapa detik — hold booking tetap divalidasi
> atomik di server, jadi tidak mungkin oversell.

### 3.2 Daftar Kelas Kapal

- **Endpoint:** `GET /api/v1/trips/classes`
- **Auth:** Bearer JWT
- **Response `200 OK`:**
```json
{ "classes": ["Ekonomi", "Kabin", "Suite"] }
```

**Semantik:** kelas **bukan whitelist di kode** — daftar ini adalah union key
`class_prices`/`capacity`/`capacity_total` dari semua `sailings` aktif.
Admin menambah kelas baru cukup dengan memasukkan key baru di `class_prices`
saat create/update sailing; kelas langsung muncul di sini dan bisa dipakai
untuk booking, promo redeem, dan upgrade kelas.

Validasi kelas saat booking/upgrade/redeem dilakukan **per-sailing** terhadap
key `capacity`/`class_prices` jadwal terkait — kelas yang tidak ada di salah
satu leg roundtrip ditolak `400`.

### 3.3 Konten: Banners, Pelabuhan, Armada

Endpoint read-only untuk konten home & halaman jelajah. Semua butuh Bearer JWT.

```
GET /api/v1/banners   → { "banners": [Banner] }
GET /api/v1/ports     → { "ports": [Port] }
GET /api/v1/vessels   → { "vessels": [Vessel] }
```

**Banner** — hero carousel di home, terpisah dari katalog promo:

```json
{
  "id": "banner-ramadan",
  "title": "Promo Ramadhan Spesial",
  "subtitle": "Diskon & poin melimpah untuk member setia",
  "image_url": null,
  "link_type": "promo",
  "link_target": "tiket-gratis-poin",
  "sort_order": 1,
  "active": true,
  "starts_at": null,
  "ends_at": null
}
```

- `link_type`: `none` | `promo` (→ `/promo/{link_target}`) | `route` (→ `/pesan?routeId={link_target}`) | `url` (external)
- Hanya banner `active` **dan** dalam window `starts_at`/`ends_at` yang tampil.

**Port** — master data pelabuhan (13 seed):

```json
{ "id": "tunda", "name": "Pelabuhan Ujong Batee", "city": "Banda Aceh", "province": "Aceh", "image_url": null, "description": "", "sort_order": 1, "active": true }
```

**Vessel** — master data armada (16 seed):

```json
{
  "id": "km-eb-5", "name": "KM Express Bahari 5", "operator": "Express Bahari",
  "vessel_type": "ro_ro", "capacity_total": 200, "year_built": null,
  "image_url": null, "facilities": ["AC","Toilet","TV","Makanan","Mushola"], "active": true
}
```

- `vessel_type`: `fast_boat` | `ro_ro` | `passenger` | `cargo`
- Jadwal yang memakai kapal ini punya `sailings.vessel_id` = `id` di atas.

---

## 4. Promosi & Kupon (Coupon Engine)

### 4.1 Model Promo

Setiap promo punya benefit + aturan yang ditegakkan server-side saat redeem **dan** saat hold booking:

| Field | Tipe | Arti |
|---|---|---|
| `id` | string | slug unik, mis. `hemat-pulang-pergi` |
| `tag`, `title`, `sub`, `detail`, `image_url` | — | konten tampilan |
| `point_costs` | `{"Kelas": poin}` | biaya poin per kelas (mode `points`) |
| `max_passengers` | int | maks penumpang per voucher; `0` = tidak dibatasi |
| `trip_types` | `["oneway","roundtrip"]` | tipe perjalanan yang diizinkan |
| `valid_from` / `valid_until` | timestamp | periode kampanye; `null` = bebas |
| `redeem_validity_days` | int | umur voucher sejak diterbitkan; `null` = 30 hari |
| `benefit_type` | `free_ticket` \| `discount` | jenis benefit |
| `discount_type` / `discount_value` | `percent`\|`fixed` / angka | hanya untuk `discount` |
| `redeem_mode` | `points` \| `claim` | tukar poin, atau klaim gratis |
| `quota` | int | total voucher yang boleh terbit; `null` = unlimited |
| `stock_remaining` | int | dihitung API: `quota - terpakai` (response only) |
| `max_per_user` | int | maks redeem per user per promo; `null` = unlimited; **default 1** |
| `honor_issued_after_end` | bool | voucher terbit tetap berlaku walau promo di-cut/berakhir |
| `active`, `sort_order`, `created_at` | — | kontrol visibilitas |

### 4.2 Daftar Promo Aktif

- **Endpoint:** `GET /api/v1/promotions`
- **Auth:** Bearer JWT
- **Response `200`:** `{ "promotions": [Promotion] }` — hanya `active` + dalam window kampanye. Jika `stock_remaining = 0` → tombol redeem harus disabled ("Voucher telah habis").

### 4.3 Redeem / Klaim Kupon

- **Endpoint:** `POST /api/v1/promotions/{id}/redeem`
- **Auth:** Bearer JWT
- **Body:** `{ "class": "Ekonomi" }` — harus ada di `point_costs` (mode `points`) atau salah satu kelas valid.
- **Response `201`:** objek `PromoRedemption`:
```json
{
  "id": "uuid",
  "user_id": "uuid",
  "promo_id": "hemat-pulang-pergi",
  "class": "Ekonomi",
  "points_cost": 0,
  "status": "issued",
  "booking_id": null,
  "expires_at": "2027-01-21T00:00:00Z",
  "created_at": "2026-12-22T00:00:00Z",
  "benefit_type": "discount",
  "discount_type": "percent",
  "discount_value": 10
}
```
- **Error:**
  - `404` promo tidak ada/nonaktif/di luar periode
  - `400 kuota voucher promo ini sudah habis` — `quota` global tercapai
  - `400 batas redeem promo ini untuk akunmu sudah tercapai` — `max_per_user` tercapai
  - `402 poin tidak cukup` — mode `points`, saldo kurang
- **Race safety:** baris promo di-lock `SELECT ... FOR UPDATE` dalam transaksi → quota & max_per_user tidak bisa ditembus request bersamaan (terverifikasi: 5 claim konkuren → tepat 1 sukses saat sisa 1).

### 4.4 Voucher Saya

- **Endpoint:** `GET /api/v1/redemptions/me`
- **Auth:** Bearer JWT
- **Response `200`:** `{ "redemptions": [PromoRedemption] }` — max 50 terbaru.
- **Status voucher:** `issued` (belum dipakai) → `used` (terpakai booking) → `expired`. Voucher `issued` yang `expires_at` lewat tetap dihitung kuota tapi tidak bisa dipakai saat hold.

---

## 5. Poin Member

### 5.1 Saldo & Riwayat Poin

- **Endpoint:** `GET /api/v1/points/me?limit=50`
- **Auth:** Bearer JWT
- **Response `200`:**
```json
{
  "balance": 1250,
  "transactions": [
    {
      "id": "uuid",
      "user_id": "uuid",
      "delta": -100,
      "reason": "redeem_promo",
      "booking_id": null,
      "promo_redemption_id": "uuid",
      "note": "Tukar poin promo Hemat Tiket Pulang-Pergi",
      "created_at": "2026-12-22T00:00:00Z"
    }
  ]
}
```
- `reason`: `earn_booking` (poin dari pembayaran), `redeem_promo`, dll.

---

## 6. Booking & Pembayaran

### 6.1 Hold Booking (buat pesanan)

- **Endpoint:** `POST /api/v1/bookings/hold`
- **Auth:** Bearer JWT
- **Body:**
```json
{
  "sailing_id": "uuid",
  "departure_date": "2026-12-25",
  "trip_type": "roundtrip",
  "class": "Ekonomi",
  "qty": 1,
  "redemption_id": "uuid-voucher",
  "return_sailing_id": "uuid",
  "return_departure_date": "2026-12-28",
  "passengers": [
    { "title": "Mr", "name": "Budi Santoso", "nationality": "Indonesia", "passport": "" }
  ]
}
```
- **Aturan server-side:**
  - `qty` harus sama dengan `len(passengers)` dan `<= promo.max_passengers` (bila voucher dipakai).
  - `trip_type` harus ada di `promo.trip_types` (bila voucher dipakai).
  - `class` harus cocok dengan `redemption.class`.
  - Promo induk voucher dicek ulang: nonaktif/di-cut → `400 redeem promo tidak valid atau sudah dipakai` — **kecuali** `honor_issued_after_end = true`.
  - Benefit `discount` → `total_price` dipotong sesuai snapshot di voucher; `free_ticket` → `total_price = 0`.
  - Kursi di-`ReserveSeats` atomik (`jsonb_set` + row lock) → tidak bisa oversell.
- **Response `201`:** objek `Booking` (status `pending`, ada `payment_expires_at`).
- **Error:** `409 kursi untuk kelas ini sudah penuh`, `400 input tidak valid`, `404 data tidak ditemukan`.

### 6.2 Daftar Booking Saya

- **Endpoint:** `GET /api/v1/bookings/me`
- **Response `200`:** `{ "bookings": [Booking] }`

### 6.3 Detail Booking

- **Endpoint:** `GET /api/v1/bookings/{id}`
- **Response `200`:** objek `Booking`.

### 6.4 Mulai Pembayaran

- **Endpoint:** `POST /api/v1/bookings/{id}/pay`
- **Auth:** Bearer JWT
- **Body (opsional):** `{ "return_url": "nyxapp://payment-return" }` — deep-link kembali ke app.
- **Response `200`** — `PayResult`:
```json
{
  "mode": "redirect",
  "booking": { "...": "Booking" },
  "redirect_url": "https://app.sandbox.midtrans.com/snap/v2/...",
  "order_id": "uuid-transaksi"
}
```
- **`mode` yang mungkin:**
  - `paid` — booking gratis (kupon `free_ticket`) atau provider `mock` → langsung lunas, Midtrans dilewati.
  - `redirect` — buka `redirect_url` (Snap Midtrans / QRIS), lalu polling `GET /bookings/{id}` sampai `status = "paid"` (di-settle webhook).
  - `test` — provider `test` (dev only): `qr_code` + `order_id` untuk `POST /payments/test/settle`.
- **Error:** booking bukan milik user / status salah → `400/409`.

### 6.4a Cek Status Pembayaran (rekonsiliasi)

- **Endpoint:** `POST /api/v1/bookings/{id}/check-payment`
- **Auth:** Bearer JWT
- **Response `200`:** objek `Booking` terbaru.
- **Fungsi:** jaring pengaman bila webhook payment gateway belum sampai atau gagal diverifikasi. Server mengecek status transaksi Snap langsung ke Midtrans (Snap Status API — Catatan: transaksi Snap tidak bisa di-query lewat Core API `/v2/{order_id}/status`, selalu 404) dan men-settle booking bila sudah `settlement`/`capture-accept`. Idempotent — aman dipanggil berulang (app memanggil saat polling halaman pembayaran).
- **Catatan verifikasi webhook:** notifikasi Midtrans diverifikasi berjenjang — signature SHA512 → Core Get Status API → Snap Status API (via `payment_url` tersimpan). Transaksi Snap yang signature-nya tidak cocok tetap bisa settle selama field order_id/status/gross_amount cocok dengan status resmi gateway.

### 6.5 Batalkan Booking

- **Endpoint:** `POST /api/v1/bookings/{id}/cancel`
- **Response `200`:** Booking dengan `status = "cancelled"`. Kursi dikembalikan, voucher `used` → kembali `issued` (atau `expired` bila voucher sendiri sudah lewat `expires_at`).

### 6.6 Webhook Midtrans (tanpa auth user)

- **Endpoint:** `POST /api/v1/payments/midtrans/notify`
- **Auth:** verifikasi signature Midtrans + `GET /v2/{order_id}/status` ke API Midtrans + cek `gross_amount`.
- **Proses:** idempotent — booking di-lock row-level, transaksi `pending` di-`ExpirePendingByBooking`, settle atomik: `status=paid`, kursi tetap ter-reserve, poin `earn_booking` dicatat.
- **Late payment:** booking sempat expired → pembayaran tetap dihonor, voucher di-reattach (`ReattachRedemptionUsed`); kalau voucher sudah terpakai booking lain → tetap settle + tercatat di log untuk audit.

### 6.7 Test Settle (dev only)

- **Endpoint:** `POST /api/v1/payments/test/settle`
- **Auth:** Bearer JWT + hanya aktif bila `PAYMENT_PROVIDER=test`
- **Body:** `{ "order_id": "uuid-transaksi" }`
- Mensimulasikan pembayaran QRIS test — **tidak ada di production**.

### 6.8 Perubahan Tiket (Refund / Reschedule / Upgrade)

Berlaku untuk booking `status = "paid"`, hanya sebelum **H-6 jam** dari jadwal keberangkatan (kaki pertama). Maksimal 1 perubahan `open` per booking — pengajuan baru ditolak `409` selama masih ada yang `pending`/`awaiting_payment`/`processing`.

**Alur umum:**

```
POST /bookings/{id}/quote   → hitung dampak (tanpa mengubah apa pun)
POST /bookings/{id}/{aksi}  → ajukan perubahan
GET  /bookings/{id}/adjustments → riwayat + status
POST /adjustments/{aid}/pay → lanjutkan pembayaran selisih (bila Snap sempat kedaluwarsa)
```

`{aksi}` = `refund` | `reschedule` | `upgrade`.

**Quote** — `POST /api/v1/bookings/{id}/quote`

Body per `type`:

```json
{ "type": "refund" }
{ "type": "reschedule", "sailing_id": "...", "departure_date": "2026-12-31",
  "return_sailing_id": "...", "return_departure_date": "2026-01-02" }
{ "type": "upgrade", "class": "Suite" }
```

Response `200`:

```json
{ "type": "upgrade", "new_total_price": 123000, "difference": 25000, "refund_amount": 0 }
```

- `difference > 0` → user bayar selisih; `< 0` → selisih di-refund; `refund_amount` terisi hanya untuk refund penuh.

**Submit** — `POST /api/v1/bookings/{id}/refund` (tanpa body), `.../reschedule` dan `.../upgrade` (body sama seperti quote + `return_url` opsional).

Response `200` — `AdjustmentResult`:

```json
{
  "mode": "completed | redirect | paid",
  "adjustment": { "id": "...", "type": "upgrade", "status": "awaiting_payment",
                  "new_class": "Suite", "new_total_price": 123000,
                  "difference": 25000, "...": "..." },
  "redirect_url": "https://app.sandbox.midtrans.com/snap/...",
  "order_id": "...", "payment_id": "...",
  "booking": { "...": "Booking" }
}
```

- `mode = "completed"` — diff ≤ 0 (atau refund): perubahan langsung diterapkan; untuk refund, dana diproses async via gateway → status akhir `completed` atau `refund_required` (gagal → antrian manual admin).
- `mode = "redirect"` — diff > 0: buka `redirect_url` Snap untuk bayar selisih; settle oleh webhook Midtrans yang sama (`adjustment_id` di `payment_transactions` mengarahkan ke `SettleAdjustmentCharge`).
- `mode = "paid"` — adjustment sudah selesai.

**Charge expired/gagal:** webhook `expire`/`deny`/`cancel` pada transaksi `adjustment_id` → adjustment otomatis `failed`, user bebas mengajukan ulang. Pembayaran yang tetap masuk setelah adjustment `failed` → tx `paid` lalu **auto-refund**.

**Dampak per jenis:**

| Aksi | Kursi | Voucher promo | Poin |
|---|---|---|---|
| `refund` | dilepas | kembali `issued`/`expired` | clawback poin `earn_booking` |
| `reschedule` | pindah ke jadwal baru (harus tersedia) | tetap terpakai | poin dihitung ulang dari total baru |
| `upgrade`/turun kelas | pindah kelas di jadwal sama | kelas terkunci voucher → `400` | poin dihitung ulang dari total baru |

**Error umum:** booking bukan `paid` / lewat H-6 / ada perubahan open → `400`/`409`; target sold out → `409`; kelas promo → `400`.

**Riwayat:** `GET /api/v1/bookings/{id}/adjustments` → `{ "adjustments": [BookingAdjustment] }`.

**Resume bayar:** `POST /api/v1/adjustments/{aid}/pay` body `{ "return_url": "..." }` → Snap URL baru (atau yang masih pending). Hanya untuk status `awaiting_payment`.

---

## 6.9 Notifications (Push / FCM)

Push notification dikirim via **Firebase Cloud Messaging (FCM)**. Mobile app
mendaftarkan FCM device token per user; backend mengirim notif saat event
transaksional terjadi.

```
POST   /api/v1/notifications/devices    → daftarkan token device
DELETE /api/v1/notifications/devices    → hapus token (logout)
```

- **POST body:** `{ "token": "<fcm-device-token>", "platform": "android" }`
- **Response `200`:** `{ "status": "ok", "enabled": true|false }` —
  `enabled=false` berarti backend belum dikonfigurasi Firebase
  (`FIREBASE_*` kosong); token tetap tersimpan dan otomatis aktif begitu
  kredensial diisi, jadi aman untuk release tanpa Firebase.
- **Event yang memicu push:** tiket lunas dibayar, booking dibatalkan,
  refund diproses (otomatis/manual), perubahan tiket selesai.

---

## 7. Admin API (integrasi web admin)

Semua endpoint admin butuh `Authorization: Bearer <token user dengan email di ADMIN_EMAILS>`.

### 7.1 Promotions CRUD

```
GET    /api/v1/admin/promotions        → semua promo + stock_remaining
POST   /api/v1/admin/promotions        → buat promo (body = PromoInput)
PUT    /api/v1/admin/promotions/{id}   → update promo (body = PromoInput, full payload)
DELETE /api/v1/admin/promotions/{id}   → hapus promo
```

**Contoh body create:**
```json
{
  "id": "promo-lebaran-2026",
  "tag": "Promo",
  "title": "Diskon Lebaran 15%",
  "sub": "Hemat untuk mudik",
  "detail": "...",
  "image_url": "https://...",
  "point_costs": {},
  "max_passengers": 4,
  "trip_types": ["oneway", "roundtrip"],
  "valid_from": "2026-03-01T00:00:00Z",
  "valid_until": "2026-03-31T23:59:59Z",
  "redeem_validity_days": 30,
  "benefit_type": "discount",
  "discount_type": "percent",
  "discount_value": 15,
  "redeem_mode": "claim",
  "quota": 100,
  "max_per_user": 1,
  "honor_issued_after_end": false,
  "active": true,
  "sort_order": 3
}
```

Validasi server: `benefit_type` ∈ {`free_ticket`,`discount`}, `discount` butuh `discount_type`+`discount_value` valid (percent ≤ 100), `redeem_mode` ∈ {`points`,`claim`} — mode `points` wajib `point_costs` non-empty, `quota`/`max_per_user` > 0 bila diisi, `max_per_user` kosong saat create → default **1**.

### 7.2 Routes CRUD

```
GET    /api/v1/admin/routes       → semua rute + jadwal (termasuk nonaktif)
POST   /api/v1/admin/routes       → buat rute
PUT    /api/v1/admin/routes/{id}  → update rute
DELETE /api/v1/admin/routes/{id}  → hapus (409 bila punya sailing/booking)
```

**Body route:** `{ "id": "slug", "from_name": "Banda Aceh", "to_name": "Sabang", "active": true, "sort_order": 1 }`

### 7.3 Sailings CRUD (jadwal kapal)

```
GET    /api/v1/admin/sailings       → semua jadwal flat + from_name/to_name
POST   /api/v1/admin/sailings       → buat jadwal
PUT    /api/v1/admin/sailings/{id}  → update jadwal
DELETE /api/v1/admin/sailings/{id}  → hapus (409 bila sudah ada booking)
```

**Body sailing:**
```json
{
  "route_id": "bandaaceh-sabang",
  "depart_time": "09:30",
  "arrive_time": "10:15",
  "duration_label": "± 45 mnt",
  "carrier": "KM Express Bahari 5",
  "price": 98000,
  "class_prices": { "Ekonomi": 98000, "Kabin": 98000, "Suite": 123000 },
  "days_of_week": null,
  "capacity": { "Ekonomi": 60, "Kabin": 30, "Suite": 10 },
  "vessel_id": "km-eb-5",
  "active": true
}
```

**Semantik `capacity` saat update:** diinterpretasikan sebagai **total kursi baru** per kelas. Server menghitung `sisa = total_baru − terjual` per kelas → kursi terjual tidak pernah hilang/terhitung dobel. `capacity_total` di DB = maks, `capacity` = sisa real-time.

**Validasi:** format jam `HH:MM[:SS]`, key kelas non-kosong & harga ≥ 0 (kelas = data, lihat §3.2), `days_of_week` ⊆ 0–6, `vessel_id` harus ada di tabel `vessels` bila diisi (kosong = `null`), unique `(route_id, depart_time)` → `400` bila duplikat.

### 7.4 Check-in / Scan Tiket

```
POST /api/v1/checkin/scan   (admin only)
Body: { "qr": "NYX-XXXXXX-OUT" }
```

Scan QR e-tiket di pelabuhan. Payload yang didukung:

| Format QR | Leg |
|---|---|
| `NYX-XXXXXX-OUT` | outbound (pergi) — dipakai juga untuk tiket oneway |
| `NYX-XXXXXX-RET` | return (pulang) |
| `NYX-XXXXXX` | outbound |
| `<uuid>` / `<uuid>:outbound` / `<uuid>:return` | kompatibel tiket lama (QR = booking.id) |

**Response `ok:true`:**
```json
{
  "ok": true, "reason": "ok",
  "message": "Check-in BERHASIL — leg PERGI",
  "leg": "outbound", "code": "NYX-XXXXXX",
  "route_from": "Karimunjawa", "route_to": "Jepara",
  "carrier": "KM Sinar Bahari", "class": "Ekonomi", "qty": 1,
  "departure": "2026-12-24 13:00:00", "arrive": "15:15:00",
  "expires_at": "2026-12-24T14:00:00+07:00",
  "passengers": [{"title":"Tuan","name":"Basth","nationality":"Indonesia"}],
  "booking_id": "...", "trip_type": "roundtrip"
}
```

**`reason` selain `ok`:**
- `already_used` — leg sudah discan (disertai `scanned_at`)
- `expired` — lewat jadwal berangkat + grace 1 jam (WIB)
- `not_paid` — booking belum lunas / cancelled / refunded / expired
- `not_found` — kode tidak dikenal
- `invalid_leg` — scan `RET` pada tiket oneway

Scan leg dicatat atomik di `outbound_scanned_at` / `return_scanned_at` — scan ganda mustahil (single `UPDATE ... WHERE scanned_at IS NULL`). Kode booking `NYX-XXXXXX` (alfabet tanpa 0/O/1/I) unik per booking, muncul di semua response booking (`code`, `outbound_scanned_at`, `return_scanned_at`).

### 7.5 Payment Admin — Refund Queue & Retry

```
GET  /api/v1/admin/payments/refund-queue            → antrian refund gagal
POST /api/v1/admin/payments/{orderID}/retry-refund  → retry refund gateway
```

**Refund queue** me-list semua `payment_transactions` berstatus
`refund_required` (refund ke gateway gagal — kursi sudah lepas, uang user
belum kembali). Response: `{ "items": [ { payment_transaction + booking_code } ] }`
urut terlama dulu. Web admin harus memonitor ini — item yang muncul berarti
ada dana user yang tertahan.

**Retry refund** menjalankan ulang refund ke gateway untuk satu order.
Keamanan idempotency:

- Nominal = `refund_pending_amount` yang tersimpan saat kegagalan pertama
  (migration 017) → `refund_key` yang dikirim ke Midtrans **identik** dengan
  percobaan awal → provider mendedupe, over-refund mustahil.
- Respons duplikat dari Midtrans dikenali sebagai sukses (`ErrRefundDuplicate`)
  → status DB disinkronkan, bukan stuck `refund_required`.
- Hanya untuk tx `refund_required`; order lain → `404`.

**SOP refund manual via dashboard Midtrans:** JIKA admin refund manual lewat
dashboard gateway, WAJIB update status transaksi di DB/system kami setelahnya
— refund_key dashboard bukan key sistem, jadi `retry-refund` tidak akan
mendeteksinya sebagai duplikat dan bisa double-refund.

### 7.6 Admin Content CRUD (banners / ports / vessels)

Master data konten — pola sama untuk ketiga entitas: `GET` list (semua,
termasuk nonaktif) + `POST` upsert (body mengandung `id`) + `DELETE /{id}`.

```
GET    /api/v1/admin/banners        → semua banner
POST   /api/v1/admin/banners        → buat/update banner
DELETE /api/v1/admin/banners/{id}

GET    /api/v1/admin/ports          → semua pelabuhan
POST   /api/v1/admin/ports          → buat/update pelabuhan
DELETE /api/v1/admin/ports/{id}

GET    /api/v1/admin/vessels        → semua kapal
POST   /api/v1/admin/vessels        → buat/update kapal
DELETE /api/v1/admin/vessels/{id}
```

**Body banner:** `{ "id", "title", "subtitle", "image_url", "link_type"(none|promo|route|url), "link_target", "sort_order", "active", "starts_at"(YYYY-MM-DD|RFC3339|""), "ends_at" }` — `starts_at`/`ends_at` kosong = tanpa batas waktu; `ends_at` harus ≥ `starts_at`.

**Body port:** `{ "id", "name", "city", "province", "image_url", "description", "sort_order", "active" }`

**Body vessel:** `{ "id", "name", "operator", "vessel_type"(fast_boat|ro_ro|passenger|cargo), "capacity_total", "year_built", "image_url", "facilities": ["AC",...], "active" }`

### 7.7 Housekeeping Sweep

```
POST /api/v1/admin/sweep
→ { "expired_bookings": n, "expired_redemptions": n }
```

Menjalankan pembersihan kedaluwarsa secara manual: booking `held` yang lewat
`payment_expires_at` → `expired` + kursi dikembalikan + voucher dilepas, dan
`promo_redemptions` `issued` yang lewat `expires_at` → `expired`. Aman
dipanggil kapan saja (idempotent); booking sweeper internal juga sudah jalan
otomatis tiap 30 detik — endpoint ini terutama untuk redemption & trigger
dari web admin/cron eksternal.

---

## 8. Environment Variables Backend

```env
PORT=8080
DATABASE_URL=postgresql://...pooler.supabase.com:5432/postgres
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_JWT_SECRET=<jwt-secret>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
SUPABASE_AVATAR_BUCKET=avatars
ADMIN_EMAILS=admin@example.com

# Payment
PAYMENT_PROVIDER=midtrans        # midtrans | test | "" (mock → pay langsung lunas)
MIDTRANS_SERVER_KEY=<key>
MIDTRANS_IS_PRODUCTION=false
TEST_QRIS_MERCHANT_ID=...
TEST_QRIS_MERCHANT_NAME=...

# Push notification (opsional — kosong = nonaktif, semua kirim di-skip)
FIREBASE_PROJECT_ID=<firebase-project-id>
FIREBASE_CLIENT_EMAIL=<service-account-client-email>
FIREBASE_PRIVATE_KEY=<service-account-private-key-PEM>
```
