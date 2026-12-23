# NYX — Laporan Stress Test Menyeluruh

**Tanggal:** 23 Desember 2026
**Target:** API produksi `https://api.basthstudio.my.id/api/v1` + Supabase Auth `ngijvoaaxuaswgvvcxpg.supabase.co` + PostgreSQL (Supabase pooler)
**Metode:** 3 lapis — (1) DB-level concurrency test (`cmd/stresstest`, 5 skenario, service layer langsung), (2) HTTP stress test otomatis (`stress-test.mjs`, 100+ assertion), (3) retest terfokus (`stress-retest.mjs`) + OTP interaktif end-to-end.

---

## ⚠️ PENTING — Password akun admin berubah

Selama test OTP forgot-password end-to-end, password `basithachmed@gmail.com` **sudah diganti** ke:

```
Nyx!Stress2026
```

Silakan login dengan password itu, lalu ganti lagi via **Ganti Password** di aplikasi kalau mau password sendiri. Flow reset terbukti bekerja sempurna.

---

## Ringkasan Eksekutif

| Lapisan | Skenario | Hasil |
|---|---|---|
| DB stress test (service layer) | 5 skenario concurrency | **5/5 PASS** |
| HTTP API + Auth stress test | ~105 assertion | **100 PASS, 5 FAIL** → semua FAIL = bug nyata, sudah di-fix & diverifikasi |
| Retest setelah fix (lokal) | 22 assertion | **22/22 PASS** |
| OTP forgot-password interaktif | verify → update → login → refresh | **4/4 PASS** |

**3 bug nyata ditemukan dan sudah diperbaiki** (commit `a69f63a`):
1. Path ID non-UUID → HTTP 500 + bocor SQLSTATE mentah (harusnya 400)
2. `trip_type=roundtrip` tanpa kaki pulang bisa dibuat (harusnya ditolak)
3. Admin create promotion tanpa `trip_types` → 500 constraint violation (harusnya default/400)

**Catatan deploy:** fix API sudah di-push ke `main` tapi **belum ter-deploy ke VPS** (cloudflared SSH masih bermasalah). Bug masih live di produksi sampai deploy.

---

## Detail per Fase

### P0 — Health & Connectivity ✅

| Test | Hasil | Latency |
|---|---|---|
| `GET /health` | 200 `{"status":"ok","db":"connected"}` | ~350–500ms |
| `GET /api/v1/trips/routes` tanpa token | 401 (benar) | ~130–540ms |
| Supabase `/auth/v1/health` | 200 | ~210–460ms |

### P1 — Supabase Auth ✅ (15/15)

| Test | Hasil |
|---|---|
| Admin createUser (service role) | 200, user dibuat |
| createUser email duplikat | 422 (ditolak) |
| Login password salah | 400 (ditolak) |
| Login benar user A & B | 200, `expires_in=3600` |
| `grant_type=refresh_token` | 200, access token baru |
| signUp email yang sudah ada | 200 tapi **tanpa session** (anti-enumerasi ✅) |
| signUp email baru | 200, `session=false` → wajib konfirmasi OTP/email |
| resend OTP signup | **429 rate-limit** (`over_email_send_rate_limit`, cooldown ~57s) — perilaku Supabase bawaan, normal |
| verifyOtp recovery token ngawur `000000` | 403 (ditolak) |
| `POST /auth/v1/recover` email valid | 200, OTP terkirim |
| `POST /auth/v1/recover` email tak dikenal | 200 `{}` — **anti-enumerasi ✅** |
| `PUT /auth/v1/user` token sampah | 403 |
| Login body malformed JSON | 400 |

### OTP Forgot-Password Interaktif (email asli) ✅

| Langkah | Hasil |
|---|---|
| `POST /auth/v1/recover` → basithachmed@gmail.com | 200, email OTP diterima |
| `verifyOtp {type:'recovery', token:'055441'}` | 200, **session dibuat** |
| `PUT /auth/v1/user {password}` | 200, password ter-update |
| Login `grant_type=password` password baru | 200, session OK (auto-login setelah reset ✅) |
| `grant_type=refresh_token` | 200 |
| **Reuse OTP yang sama** | 403 `otp_expired` — one-time use ✅ |

### P2 — AuthN/AuthZ API ✅ (6/6)

| Test | Hasil |
|---|---|
| JWT tampered (signature diubah) | 401 |
| JWT string sampah | 401 |
| User biasa → `/admin/routes` | 403 |
| User biasa → `/admin/promotions` | 403 |
| Admin → `/admin/routes` | 200 |
| Semua endpoint tanpa token | 401 |

### P3 — Read Endpoints ✅ (8/8, 1 catatan)

`GET /profile`, `/trips/routes`, `/points/me`, `/promotions`, `/bookings/me`, `/redemptions/me` → semua 200.
Latency reads: **p50 ≈ 90–130ms, p95 ≈ 150–240ms** (from Indonesia → VPS).

- `GET /bookings/{uuid-zero}` → 404 ✅
- `GET /bookings/' OR '1'='1` → **500 ❌** → root cause: uuid parse error bocor ke client. **DI-FIX** (sekarang 400 `"id tidak valid"`).

### P4 — Booking: Validasi Input ✅ (13/14, 1 bug)

Semua ditolak dengan benar (400): body kosong, sailing_id kosong, tanggal lampau, format tanggal salah, class invalid (`"kelas tidak valid"`), passengers kosong, penumpang tanpa nama, trip_type invalid.

**Temuan:**
- `sailing_id` uuid valid tapi tidak ada → 404 (bukan 400 — dapat diterima)
- **`qty` field diabaikan server** — qty diturunkan dari `len(passengers)`. `qty:0`, `qty:-3`, `qty:3` dengan 1 pax semua → 201 dengan `qty=1`. Tidak berbahaya (tidak bisa inject seat), tapi API silently ignore field — inkonsistensi minor, dicatat sebagai observasi.
- **BUG:** `trip_type:'roundtrip'` tanpa `return_sailing_id`/`return_departure_date` → **201 booking dibuat** ❌. Booking roundtrip tanpa kaki pulang = data inkonsisten (checkin leg RET error, reschedule ambigu). **DI-FIX** → sekarang 400.
- `trip_type:'oneway'` DENGAN return leg → 400 (ditolak dengan benar — asimetris dengan bug di atas)

### P5 — Booking Lifecycle ✅

| Test | Hasil | Catatan |
|---|---|---|
| Hold valid → 201 | ✅ | ~165ms, code `NYX-XXXXXX` |
| Hold qty=2 (2 pax) → 201 | ✅ | |
| Hold ke-3 penuhi sisa 1 kursi → 201 | ✅ | kapasitas Ekonomi=4 |
| Hold ke-4 melebihi kapasitas | 409 `"kursi untuk kelas ini sudah penuh"` | ✅ soldout benar |
| Hold roundtrip valid (2 sailing beda rute) → 201 | ✅ | ~210ms |
| User B hold sailing penuh → 409 | ✅ | |
| User B hold class lain (Kabin) → 201 | ✅ | |
| User A baca booking user B | 404 | ✅ ownership enforced |
| User A cancel booking user B | 404 | ✅ |
| Cancel held → 200, status `cancelled` | ✅ | kursi dikembalikan |
| Double cancel | 409 `"status data tidak valid"` | ✅ tepat 1 sukses |
| Cancel id ngawur | 404 | ✅ |

### P6 — Payment (Midtrans Snap sandbox) ✅

| Test | Hasil |
|---|---|
| `POST /bookings/{id}/pay` | 200 `mode=redirect` + URL `app.sandbox.midtrans.com/snap/...` (~426ms — panggil Midtrans API) |
| Pay ulang booking sama | 200 idempotent (charge existing dikembalikan) |
| `check-payment` | 200 (rekonsiliasi Snap Status API) |
| `POST /payments/test/settle` | 404 — **tidak terekspos di production** ✅ (hanya aktif `PAYMENT_PROVIDER=test`) |
| Webhook `/payments/midtrans/notify` signature salah | 400 ditolak ✅ |

### P7 — Paid-state flows (simulasi settle via DB) ✅

Karena Snap sandbox butuh simulasi manual, booking ditandai `paid` langsung di DB + row `payment_transactions` — mensimulasikan hasil webhook.

| Test | Hasil |
|---|---|
| Quote refund | 200, `refund_amount=50000` (= gross) |
| Quote reschedule (sailing searah lain) | 200, `difference=0` (harga sama) |
| Quote upgrade Ekonomi→Kabin | 200, `difference=+25000` ✅ |
| Quote type invalid | 400 |
| **Refund eksekusi** | 200 → adjustment `completed`, booking → `refunded`, `payment_transactions.refunded_amount=50000 status=refunded` ✅ |
| GET adjustments | 200, tercatat lengkap |

Catatan: refund jalan mulus meski transaksi Snap aslinya belum pernah dibayar — gateway refund Midtrans pada order unpaid tampaknya di-skip/diterima. Perlu dicatat: **perlu dipastikan refund hanya untuk payment yang benar-benar paid di gateway** (di test ini state DB memang sudah `paid`).

### P8 — Check-in/Scan Tiket ✅

| Test | Hasil |
|---|---|
| Scan `NYX-XXXXXX` (booking paid) | `ok:true`, "Check-in BERHASIL — leg PERGI", data penumpang lengkap |
| Scan ulang `-OUT` | `reason=already_used` ✅ anti double-checkin |
| Scan `-RET` di tiket oneway | `reason=invalid_leg` ✅ |
| Scan lowercase `nyx-xxxxxx` | match (sudah `already_used` — case-insensitive ✅) |
| Scan QR ngawur `NYX-XXXXXX` | `reason=not_found` |
| Scan body kosong | 400 |
| Scan oleh user non-admin | **403** ✅ admin only |

### P9 — Promotions & Points ✅

| Test | Hasil |
|---|---|
| `GET /promotions` | 200, 3 promo aktif |
| Redeem "Tiket Gratis dengan Poin" (user poin=0) | **402 "poin tidak cukup"** ✅ |
| Redeem ulang | 402 lagi (konsisten) |
| `GET /redemptions/me`, `/points/me` | 200, balance 0 konsisten |
| Redeem promo id ngawur | 404 |

### P10 — Concurrency via API ✅

| Test | Hasil |
|---|---|
| **12 hold paralel** sisa kapasitas=2 | **ok=2, rejected=10** — oversell mustahil ✅ (1.5s untuk 12 request paralel) |
| Capacity JSONB setelah race | `{Ekonomi:0, Kabin:0}` — tidak negatif ✅ |
| **10 cancel paralel** booking yang sama | **tepat 1 sukses**, 9 ditolak ✅ |
| Burst `40x GET /health` paralel | 40/40 → 200, p50=243ms p95=598ms |
| Burst `30x GET /trips/routes` (auth) | 30/30 → 200, p50=299ms p95=1215ms |
| Burst `10x login gagal` paralel | semua 400 konsisten (tidak ada 500/timeout) |

### P11 — Admin CRUD ✅ (setelah fix)

| Test | Hasil |
|---|---|
| Create route → update → delete | 201/200/200 ✅ |
| Create sailing → update → delete | 201/200/200 ✅ |
| Delete sailing yang punya booking | **409 ditolak** ✅ (integritas data) |
| Create promotion LENGKAP | 201 ✅ |
| **Create promotion TANPA `trip_types`** | **500 → DI-FIX, sekarang 201 dengan default `["oneway","roundtrip"]`** |
| `GET /admin/promotions`, `/admin/sailings` | 200 |

### P12 — Profile ✅

| Test | Hasil |
|---|---|
| `PUT /profile` (full_name, username, phone, gender, birth_date) | 200 |
| `PUT` body malformed | 400 |
| Observasi: username `'a'` (1 char) diterima | 200 — tidak ada validasi min-length username di server. Minor. |

---

## Bug yang Ditemukan & Status

| # | Bug | Severity | Status |
|---|---|---|---|
| 1 | Path ID non-UUID → HTTP 500 + SQLSTATE `22P02` bocor ke client (5 endpoint: GET/pay/cancel/check-payment/adjustments booking + semua endpoint lain yang pakai `writeServiceError`) | **Medium** — info leak + salah status code | ✅ Fixed `a69f63a` — sekarang 400 `"id tidak valid"`. Verified lokal 5/5 endpoint. |
| 2 | `trip_type=roundtrip` tanpa return leg → booking dibuat (201) | **Medium** — data inkonsisten: tiket roundtrip tanpa kaki pulang, checkin RET error, reschedule ambigu | ✅ Fixed `a69f63a` — sekarang 400. Verified lokal. |
| 3 | Admin `POST /admin/promotions` tanpa `trip_types` → 500 `null value in column` | **Low-Medium** — admin UI bisa crash kalau field tidak dikirim | ✅ Fixed `a69f63a` — default `["oneway","roundtrip"]`. Verified lokal (201). |
| 4 | `qty` di HoldBookingInput diabaikan (derived dari passengers) | Info — tidak berbahaya, tapi field menyesatkan | 📋 Observasi — tidak diubah (perlu keputusan: reject mismatch atau hapus field) |
| 5 | Username 1 karakter diterima | Info — tidak ada min-length | 📋 Observasi |
| 6 | `stress_token.txt` JWT admin expired → diganti mint via `generate_link` | — | ✅ tooling handle otomatis |

## Observasi Performa & Rate Limit

- **DB stress test (200 goroutine paralel, pool 15 koneksi Supabase pooler):** semua invariant `remaining + active = total` terjaga di semua skenario. p50 latency ~13s untuk 200 concurrent — **pooler Supabase (session mode, limit ~15) adalah bottleneck**, bukan bug aplikasi. Untuk beban nyata, pertimbangkan pooler transaction mode atau naikkan limit pool.
- **HTTP reads:** p50 ~90–130ms, p95 ~150–240ms — sehat.
- **Email rate limit Supabase:** resend OTP kena 429 dengan cooldown ~57s — bawaan Supabase, normal untuk anti-spam.
- **Midtrans call** menambah ~300ms di endpoint pay — normal.

## Cara Reproduce

```bash
# DB-level stress test (butuh DATABASE_URL di apps/api/.env)
cd apps/api && go run ./cmd/stresstest

# HTTP stress test penuh (~2-3 menit, butuh stress_token.txt opsional)
node stress-test.mjs          # → stress-results.json

# Retest terfokus (bisa arahkan ke server lokal)
STRESS_API_URL=http://localhost:8080/api/v1 node stress-retest.mjs

# Helper SQL satu kali
cd apps/api && go build -o tmpdb.exe ./cmd/tmpdb
./tmpdb.exe "SELECT ..."     # output JSON
./tmpdb.exe - < query.sql    # via stdin
```

Cleanup: script otomatis menghapus sailing/booking/user test yang dibuat. Data stress tidak tertinggal di DB.

## Sisa Pekerjaan

1. **Deploy fix API ke VPS** — masih blocked (cloudflared SSH `websocket: bad handshake`). Bug #1–3 masih live di produksi sampai binary baru jalan.
2. Uji OTP signup (bukan recovery) dengan email baru yang benar-benar menerima email — butuh email kedua di luar basithachmed@gmail.com.
3. Uji payment end-to-end dengan Midtrans sandbox simulator (snap redirection → bayar pakai kartu test Midtrans) untuk memvalidasi webhook settle → poin → e-ticket.
