# Panduan Admin API — Cara Pakai Lengkap

Dokumen ini untuk admin / developer web yang akan mengonsumsi **Admin API** NYX.
Tujuannya: tidak ada yang bingung saat setup — semua endpoint, format request,
response, dan alur kerja ada di sini.

> Untuk referensi shape data lengkap per field, lihat juga [`API.md`](./API.md).
> Dokumen ini fokus ke **cara pakai** (workflow), bukan sekadar daftar endpoint.

---

## 1. Konsep Dasar (wajib baca dulu)

### 1.1 Base URL

```
https://api.basthstudio.my.id/api/v1
```

Semua endpoint admin diawali `/admin/` — **kecuali** check-in scan yang di `/checkin/scan`.

### 1.2 Autentikasi

Setiap request admin butuh header:

```
Authorization: Bearer <access_token>
Content-Type: application/json
```

`access_token` adalah **JWT dari Supabase Auth** — token yang sama yang dipakai
mobile app setelah login. Tidak ada API key terpisah untuk admin.

**Syarat jadi admin:** email akun harus terdaftar di env `ADMIN_EMAILS`
(backend, comma-separated). Email lain yang login biasa → `403 Forbidden` di
semua endpoint `/admin/*`.

#### Cara mendapatkan token untuk testing

Paling mudah: login dari mobile app pakai akun admin, lalu ambil token.
Atau via Supabase (magic link):

```bash
# 1. Generate magic link (butuh service_role_key — admin backend only)
curl -X POST "https://<project>.supabase.co/auth/v1/admin/generate_link" \
  -H "apikey: <SERVICE_ROLE_KEY>" \
  -H "Authorization: Bearer <SERVICE_ROLE_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"type":"magiclink","email":"admin@domain.com"}'

# 2. Verify → dapat access_token
curl -X POST "https://<project>.supabase.co/auth/v1/verify" \
  -H "apikey: <ANON_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"type":"magiclink","token_hash":"<hashed_token>"}'
```

Token berlaku ~1 jam — untuk web admin, simpan & refresh seperti login biasa
(Supabase SDK `supabase.auth` di frontend web sudah handle ini otomatis).

### 1.3 Format Error

Semua error berbentuk JSON sederhana:

```json
{ "error": "pesan error dalam Bahasa Indonesia" }
```

| HTTP | Arti | Penyebab umum |
|---|---|---|
| `400` | Input tidak valid | field wajib kosong, format salah, `id` tidak valid |
| `401` | Unauthorized | token tidak ada / expired / invalid |
| `403` | Forbidden | email tidak ada di `ADMIN_EMAILS` |
| `404` | Tidak ditemukan | id tidak ada di DB |
| `409` | Conflict | state tidak valid: hapus data yang punya relasi, duplikat jadwal, promo habis, dsb |

---

## 2. Quick Start — Tes Koneksi

```bash
BASE="https://api.basthstudio.my.id/api/v1"
TOKEN="<access_token_admin>"

# Health check (tanpa auth)
curl "$BASE/../health"   # → {"status":"ok","db":"connected"}

# Tes admin — list rute
curl "$BASE/admin/routes" -H "Authorization: Bearer $TOKEN"
# → { "routes": [ { "id": "...", "from_name": "...", "sailings": [...] } ] }
```

Kalau dapat `200` + array → koneksi & hak admin OK. Kalau `403` → email belum
didaftarkan di `ADMIN_EMAILS`. Kalau `401` → token salah/expired.

Contoh JavaScript (untuk web admin):

```js
const API = 'https://api.basthstudio.my.id/api/v1';

async function adminAPI(path, { method = 'GET', body } = {}) {
  const { data: { session } } = await supabase.auth.getSession(); // supabase-js
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error((await res.json()).error);
  return res.json();
}

// Pakai:
const { routes } = await adminAPI('/admin/routes');
```

---

## 3. Modul: Rute & Jadwal Kapal (Trips)

Ini modul paling penting — mengatur rute, jadwal, harga, kelas, dan kapal.

### 3.1 Lihat Semua (untuk halaman admin)

```
GET /admin/routes    → semua rute + jadwal bersarang (termasuk nonaktif)
GET /admin/sailings  → semua jadwal flat + from_name/to_name tiap jadwal
```

`GET /admin/routes` response:

```json
{
  "routes": [
    {
      "id": "bandaaceh-sabang",
      "from_name": "Banda Aceh",
      "to_name": "Sabang",
      "active": true,
      "sort_order": 1,
      "sailings": [ { "id": "uuid-...", "depart_time": "09:30", "...": "..." } ]
    }
  ]
}
```

`GET /admin/sailings` response (flat, lebih mudah untuk tabel):

```json
{
  "sailings": [
    {
      "id": "uuid-...",
      "route_id": "bandaaceh-sabang",
      "from_name": "Banda Aceh",
      "to_name": "Sabang",
      "depart_time": "09:30",
      "arrive_time": "10:15",
      "duration": "± 45 mnt",
      "carrier": "KM Express Bahari 5",
      "vessel_id": "km-eb-5",
      "price": 98000,
      "class_prices": { "Ekonomi": 98000, "Kabin": 98000, "Suite": 123000 },
      "days_of_week": null,
      "capacity": { "Ekonomi": 42, "Kabin": 18, "Suite": 5 },
      "capacity_total": { "Ekonomi": 60, "Kabin": 30, "Suite": 10 },
      "available": { "Ekonomi": 42, "Kabin": 18, "Suite": 5 },
      "active": true
    }
  ]
}
```

**Penting soal `capacity`:**
- `capacity_total` = kursi **maksimum** per kelas
- `capacity` = kursi **sisa real-time** (berkurang saat ada booking)
- Saat **update** jadwal, kirim `capacity` = **total baru** — server otomatis
  hitung `sisa = total_baru − terjual`, jadi kursi terjual tidak pernah hilang.

### 3.2 Buat Rute Baru

```
POST /admin/routes
```

```json
{
  "id": "bandaaceh-mlabuh",
  "from_name": "Banda Aceh",
  "to_name": "Mlahule",
  "active": true,
  "sort_order": 14
}
```

- `id` = **slug** unik, lowercase + tanda hubung saja (`a-z`, `0-9`, `-`), maks 64 char.
- `sort_order` kecil = tampil duluan di app.
- `active: false` = rute disembunyikan dari app tapi data tidak dihapus.

Response `201` → objek route yang dibuat.

### 3.3 Update / Hapus Rute

```
PUT    /admin/routes/{id}   → body sama seperti create (full replace)
DELETE /admin/routes/{id}   → hapus permanen
```

- `DELETE` balas `409` bila rute masih punya jadwal atau booking → nonaktifkan
  saja dengan `active: false`.

### 3.4 Buat Jadwal Kapal (Sailing)

```
POST /admin/sailings
```

```json
{
  "route_id": "bandaaceh-sabang",
  "depart_time": "14:00",
  "arrive_time": "14:45",
  "duration_label": "± 45 mnt",
  "carrier": "KM Express Bahari 2",
  "vessel_id": "km-eb-2",
  "price": 98000,
  "class_prices": { "Ekonomi": 98000, "Kabin": 115000, "Suite": 150000 },
  "days_of_week": null,
  "capacity": { "Ekonomi": 60, "Kabin": 30, "Suite": 10 },
  "active": true
}
```

**Penjelasan field:**

| Field | Aturan |
|---|---|
| `depart_time` / `arrive_time` | format `HH:MM` atau `HH:MM:SS` (24 jam) |
| `carrier` | nama kapal (teks bebas, tampil di app) |
| `vessel_id` | **opsional** — id dari `GET /vessels` (§5.3). Kosong = `null` |
| `price` | harga dasar (≥ 0) |
| `class_prices` | harga per kelas — **key = nama kelas bebas** ("Ekonomi", "Kabin VIP", dst). Kelas baru otomatis muncul di app |
| `days_of_week` | `null`/`[]` = tiap hari; `[0,1,2,3,4,5,6]` = Min..Sab. Contoh `[1,2,3,4,5]` = Senin–Jumat saja |
| `capacity` | **total kursi** per kelas — key harus sama dengan `class_prices` |

**Aturan penting:**
- Satu rute **tidak boleh** punya 2 jadwal dengan `depart_time` sama → `400`.
- Kelas yang ada di `capacity` tapi tidak di `class_prices` (atau sebaliknya)
  tetap valid — app menampilkan union keduanya.

### 3.5 Update / Hapus Jadwal

```
PUT    /admin/sailings/{id}   → body sama (full replace)
DELETE /admin/sailings/{id}   → hapus permanen
```

- `DELETE` balas `409` bila jadwal sudah punya booking → set `active: false`.
- `PUT` dengan `capacity` lebih kecil dari kursi terjual → sisa di-clamp ke 0
  (kursi terjual tetap aman, tidak dobel).

---

## 4. Modul: Promo / Kupon

### 4.1 Lihat Semua Promo

```
GET /admin/promotions  → array promo lengkap (termasuk nonaktif)
```

### 4.2 Buat Promo

```
POST /admin/promotions
```

```json
{
  "id": "promo-lebaran-2026",
  "tag": "EVENT",
  "title": "Promo Lebaran Spesial",
  "sub": "Diskon 20% semua rute",
  "detail": "Berlaku 1-31 Maret untuk member NYX",
  "image_url": null,
  "benefit_type": "discount",
  "discount_type": "percent",
  "discount_value": 20,
  "redeem_mode": "claim",
  "quota": 500,
  "max_per_user": 1,
  "trip_types": ["oneway", "roundtrip"],
  "valid_from": "2026-03-01T00:00:00Z",
  "valid_until": "2026-03-31T23:59:59Z",
  "redeem_validity_days": 14,
  "point_costs": {},
  "max_passengers": 0,
  "honor_issued_after_end": false,
  "active": true,
  "sort_order": 1
}
```

**Dua mode promo (`redeem_mode`) — pilih salah satu:**

| Mode | Cara user dapat | Field wajib | Cocok untuk |
|---|---|---|---|
| `points` | Tukar poin member | `point_costs` terisi | reward loyalitas |
| `claim` | Klaim gratis, stok terbatas | `quota` (>0 disarankan) | campaign marketing |

**Dua jenis benefit (`benefit_type`):**

| Benefit | Field | Contoh |
|---|---|---|
| `free_ticket` | — | Tiket gratis pakai poin/voucher |
| `discount` | `discount_type` + `discount_value` | `percent`+20 = diskon 20%; `fixed`+25000 = potongan Rp25rb |

**Field penting:**

| Field | Aturan |
|---|---|
| `id` | slug unik — **wajib diisi saat create** |
| `point_costs` | `{"Kelas": poin}` — wajib untuk mode `points`. Key kelas harus sesuai kelas di sailing |
| `max_per_user` | maks redeem per user; `null`/tidak diisi = default **1** |
| `quota` | total voucher yang bisa di-claim; `null` = unlimited |
| `honor_issued_after_end` | `true` = voucher yang sudah terbit tetap berlaku walau promo di-cut lebih awal |
| `redeem_validity_days` | umur voucher setelah redeem; `null` = 30 hari |
| `valid_from`/`valid_until` | window promo tampil & bisa diredeem (RFC3339); `null` = bebas |

**Validasi yang akan ditolak `400`:**
- `benefit_type` bukan `free_ticket`/`discount`
- `discount` tanpa `discount_type`/`discount_value`, percent > 100
- `redeem_mode` bukan `points`/`claim`
- mode `points` tapi `point_costs` kosong
- `quota`/`max_per_user` ≤ 0

### 4.3 Update / Hapus Promo

```
PUT    /admin/promotions/{id}  → body sama seperti create (id di URL, tidak di body)
DELETE /admin/promotions/{id}
```

- `PUT` adalah **full replace** — kirim semua field, bukan cuma yang berubah.
- Edit `point_costs`/`discount` **tidak mengubah voucher yang sudah terbit** —
  tiap redemption menyimpan snapshot benefit saat redeem.

---

## 5. Modul: Konten (Banner, Pelabuhan, Armada)

### 5.1 Banner (hero carousel di home app)

```
GET    /admin/banners        → semua banner (termasuk nonaktif)
POST   /admin/banners        → buat/update (upsert by id)
DELETE /admin/banners/{id}
```

```json
{
  "id": "banner-event-agustus",
  "title": "Event Musik Sabang",
  "subtitle": "17 Agustus — diskon tiket pulang pergi",
  "image_url": "https://.../banner.jpg",
  "link_type": "route",
  "link_target": "bandaaceh-sabang",
  "sort_order": 1,
  "active": true,
  "starts_at": "2026-08-01",
  "ends_at": "2026-08-17"
}
```

- `link_type`: `none` (tidak bisa diklik) | `promo` (buka promo `link_target`) | `route` (buka form pesan rute `link_target`) | `url` (buka link eksternal)
- `starts_at`/`ends_at`: format `YYYY-MM-DD` atau RFC3339; kosong = tanpa batas.
  `ends_at` harus ≥ `starts_at`.
- Banner nonaktif / di luar window **tidak tampil** di app.

### 5.2 Pelabuhan (master data destinasi)

```
GET    /admin/ports        → semua pelabuhan
POST   /admin/ports        → buat/update (upsert by id)
DELETE /admin/ports/{id}
```

```json
{
  "id": "baru",
  "name": "Pelabuhan Baru",
  "city": "Kota Baru",
  "province": "Provinsi X",
  "image_url": null,
  "description": "Terminal penumpang utama",
  "sort_order": 14,
  "active": true
}
```

`id` bebas (slug disarankan). Tampil di halaman **Destinasi** app.

### 5.3 Armada (master data kapal)

```
GET    /admin/vessels        → semua kapal
POST   /admin/vessels        → buat/update (upsert by id)
DELETE /admin/vessels/{id}
```

```json
{
  "id": "km-baru-1",
  "name": "KM Baru 1",
  "operator": "Express Bahari",
  "vessel_type": "ro_ro",
  "capacity_total": 200,
  "year_built": 2021,
  "image_url": null,
  "facilities": ["AC", "Toilet", "TV", "Makanan", "Mushola"],
  "active": true
}
```

- `vessel_type`: `fast_boat` | `ro_ro` | `passenger` | `cargo` — nilai lain → `400`
- Setelah kapal dibuat, tautkan ke jadwal lewat `vessel_id` di sailing (§3.4)
- Tampil di halaman **Armada** app

---

## 6. Modul: Pembayaran & Refund

### 6.1 Antrian Refund Gagal

```
GET /admin/payments/refund-queue
→ { "items": [ { ...payment_transaction + booking_code } ] }
```

Item di sini = pembayaran yang **sudah lunas tapi refund ke gateway gagal**
(status `refund_required`). Uang user tertahan — **wajib dimonitor tiap hari**.

### 6.2 Retry Refund

```
POST /admin/payments/{orderID}/retry-refund
→ 200 = refund berhasil / 404 = order tidak dalam antrian
```

- `orderID` = field `order_id` di item refund-queue (bukan UUID internal).
- Retry memakai `refund_key` deterministik → **idempotent**, tidak akan
  double-refund walau dipanggil berkali-kali.

### 6.3 Refund Manual via Dashboard Midtrans (SOP)

Jika refund dilakukan **manual lewat dashboard Midtrans** (bukan retry-refund):

1. Catat `order_id` + nominal refund yang dilakukan.
2. **WAJIB** update status transaksi di sistem (hubungi backend/dev) —
   refund dashboard tidak memakai `refund_key` sistem, jadi `retry-refund`
   tidak akan mendeteksinya sebagai duplikat → risiko **double-refund**.

---

## 7. Modul: Check-in Tiket (Petugas Pelabuhan)

```
POST /checkin/scan
Body: { "qr": "NYX-XXXXXX-OUT" }
```

Scan QR e-tiket. Format yang diterima:

| Format QR | Leg |
|---|---|
| `NYX-XXXXXX-OUT` | keberangkatan (pergi) |
| `NYX-XXXXXX-RET` | kepulangan (roundtrip) |
| `NYX-XXXXXX` | keberangkatan |
| `<uuid>` / `<uuid>:outbound` / `<uuid>:return` | format lama |

**Response sukses:**

```json
{
  "ok": true,
  "reason": "ok",
  "booking_code": "NYX-ABC123",
  "leg": "outbound",
  "passengers": [ { "title": "Tuan", "name": "..." } ],
  "route": "Banda Aceh → Sabang",
  "departure": "..."
}
```

**Response gagal** tetap HTTP 200 dengan `ok:false` + `reason`:
`not_found` (QR salah), `already_scanned` (sudah check-in leg itu),
`expired`/`wrong_leg`/`not_paid` dll — UI tinggal tampilkan `message`.

---

## 8. Modul: Housekeeping Sweep

```
POST /admin/sweep
→ { "expired_bookings": 3, "expired_redemptions": 1 }
```

Menjalankan pembersihan manual: booking `held` kedaluwarsa → `expired` + kursi
dikembalikan + voucher dilepas; voucher promo kedaluwarsa → `expired`.

- **Aman dipanggil kapan saja** — idempotent, tidak ada efek samping bila tidak ada yang expired.
- Booking hold sebenarnya sudah auto-sweep tiap 30 detik — endpoint ini untuk
  redemption + trigger dari cron/web admin.
- Bisa dijadwalkan via cron eksternal (cron-job.org, GitHub Actions, dsb).

---

## 9. Workflow Contoh (end-to-end)

### 9.1 Menambah rute baru lengkap

```
1. POST /admin/vessels        → daftarkan kapal (kalau belum ada)
2. POST /admin/routes         → buat rute "bandaaceh-mlabuh"
3. POST /admin/sailings       → tambah jadwal, isi vessel_id dari langkah 1
4. GET  /trips/routes         → verifikasi rute muncul di app (butuh login user biasa)
```

### 9.2 Launching campaign promo

```
1. POST /admin/promotions     → buat promo (mode claim + quota)
2. POST /admin/banners        → buat banner yang link_type=promo → promo.id
3. (opsional) POST /admin/sweep → pastikan voucher lama tidak menggantung
```

### 9.3 Menutup rute musiman

```
PUT /admin/routes/{id}  body: { ..., "active": false }
```

Jangan `DELETE` — booking lama butuh relasi rute tetap ada.

---

## 10. Checklist Go-Live Web Admin

- [ ] Akun admin didaftarkan di `ADMIN_EMAILS` backend
- [ ] Login via Supabase Auth → `session.access_token` untuk semua call
- [ ] Error handling: baca `error` dari JSON, map 400/401/403/404/409
- [ ] Halaman wajib: Refund Queue (monitor harian), Sailings, Promotions
- [ ] Konfirmasi `vessel_id` di sailing memakai id dari `GET /vessels`
- [ ] `PUT` promo/sailing/routes = full replace — form harus kirim semua field
- [ ] Jangan pernah `DELETE` data yang punya booking — pakai `active:false`
