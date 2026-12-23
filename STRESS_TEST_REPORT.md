# NYX — Laporan Stress Test Menyeluruh

**Tanggal:** 23 Desember 2026
**Target:** API produksi NYX + Supabase Auth + PostgreSQL (Supabase pooler). Domain & project ref sengaja tidak dicantumkan — dokumen ini memuat peta bug, jangan disebar di luar tim.
**Metode:** 3 lapis — (1) DB-level concurrency test (`cmd/stresstest`, 5 skenario, service layer langsung), (2) HTTP stress test otomatis (`stress-test.mjs`, 100+ assertion), (3) retest terfokus (`stress-retest.mjs`, termasuk race condition) + OTP interaktif end-to-end.

> **Status deploy:** ✅ **SUDAH LIVE.** Fix di-deploy ke produksi 23 Des 2026 (SSH langsung via IP + key `nyx_vps` — jalur cloudflared tidak dipakai) dan `stress-retest.mjs` dijalankan ulang ke produksi: **39/39 PASS**. Semua bug di bawah **sudah tertutup di live**.

---

## ⚠️ Aksi yang perlu dilakukan manual

- Password akun `basithachmed@gmail.com` **berubah saat test OTP forgot-password** (flow reset bekerja sempurna — justru itu yang dites). Password baru **tidak dicantumkan di dokumen ini** — silakan set password baru lewat flow Lupa Password di aplikasi.
- ~~Deploy API~~ — ✅ selesai via SSH langsung (`root@<VPS-IP>` + key `~/.ssh/nyx_vps`); cloudflared tidak diperlukan. Retest produksi 39/39 PASS.
- ~~Hardening SSH~~ — ✅ VPS kini **key-only**: `PermitRootLogin prohibit-password` + `PasswordAuthentication no` (satu-satunya user bershell adalah root; key login terverifikasi tetap jalan). fail2ban sshd jail aktif.

---

## Ringkasan Eksekutif

| Lapisan | Skenario | Hasil |
|---|---|---|
| DB stress test (service layer) | 5 skenario concurrency | **5/5 PASS** |
| HTTP API + Auth stress test | ~105 assertion | **100 PASS, 5 FAIL** |
| Retest setelah fix (lokal, binary terbaru) | 30 assertion | **30/30 PASS** |
| **Retest ke produksi pasca-deploy (final)** | 39 assertion | **39/39 PASS** |
| OTP forgot-password interaktif | verify → update → login → refresh | **4/4 PASS** |

**9 bug/masalah ditemukan (ringkasan di bawah memuat 7 yang paling signifikan; 2 sisanya observasi minor di tabel), semua sudah di-fix, di-deploy, dan diverifikasi di produksi:**
1. Path ID non-UUID → HTTP 500 + bocor SQLSTATE mentah → kini 400
2. `trip_type=roundtrip` tanpa kaki pulang bisa dibuat → kini 400
3. Admin create promotion tanpa `trip_types` → 500 → kini default `["oneway","roundtrip"]`
4. **Double charge:** request `/pay` paralel pada booking sama membuat banyak `payment_transactions` → kini 1 transaksi (resume URL sama / 409 in-progress)
5. `qty` di payload diabaikan diam-diam → kini 400 bila `qty` dikirim tidak positif / `!= len(passengers)` (field opsional; mobile tidak mengirimnya)
6. **`refund_key` Midtrans pakai timestamp → retry bisa double refund; respons duplikat tidak disinkronkan** → kini key deterministik `orderID-refunded_amount-amount` + `ErrRefundDuplicate` → DB disinkron sebagai sukses
7. **Refund yatim tak terlihat & tak bisa di-resolve:** tx `refund_required` tidak punya antrian/endpoint admin → kini `GET /admin/payments/refund-queue` + `POST .../retry-refund` dengan nominal `refund_pending_amount` tersimpan (nominal retry = persis percobaan awal, over-refund mustahil)

**Race condition yang diverifikasi aman di produksi:** oversell kursi (200 goroutine DB-level), double-cancel, 8x refund paralel (1 sukses), 10x redeem promo paralel `max_per_user=1` (1 sukses), **10x redeem poin paralel dengan saldo pas 1x (1 sukses, balance akhir 50 — tidak overspend)**, 6x pay paralel (1 `payment_transaction`).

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
| resend OTP signup | **429 rate-limit** (`over_email_send_rate_limit`, cooldown ~57s) — perilaku Supabase bawaan |
| verifyOtp recovery token ngawur `000000` | 403 (ditolak) |
| `POST /auth/v1/recover` email valid | 200, OTP terkirim |
| `POST /auth/v1/recover` email tak dikenal | 200 `{}` — **anti-enumerasi ✅** |
| `PUT /auth/v1/user` token sampah | 403 |
| Login body malformed JSON | 400 |

### OTP Forgot-Password Interaktif (email asli) ✅

| Langkah | Hasil |
|---|---|
| `POST /auth/v1/recover` → email user | 200, email OTP diterima |
| `verifyOtp {type:'recovery', token}` | 200, **session dibuat** |
| `PUT /auth/v1/user {password}` | 200, password ter-update |
| Login `grant_type=password` password baru | 200, session OK (auto-login setelah reset ✅) |
| `grant_type=refresh_token` | 200 |
| **Reuse OTP yang sama** | 403 `otp_expired` — one-time use ✅ |

### OTP Signup Interaktif (email alias, inbox sama) ✅

| Langkah | Hasil |
|---|---|
| `POST /auth/v1/signup` email baru | 200, `confirmation_sent_at` ter-set |
| `verifyOtp {type:'signup', token}` | 200, **session dibuat** |
| Login `grant_type=password` setelah verify | 200 ✅ |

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
Latency reads: **p50 ≈ 90–130ms, p95 ≈ 150–240ms**.

- `GET /bookings/{uuid-zero}` → 404 ✅
- `GET /bookings/' OR '1'='1` → **500 ❌ (sebelum fix)** → root cause: uuid parse error bocor ke client. Fixed → 400 `"id tidak valid"`.

### P4 — Booking: Validasi Input ✅ (setelah fix)

Semua ditolak dengan benar (400): body kosong, sailing_id kosong, tanggal lampau, format tanggal salah, class invalid, passengers kosong, penumpang tanpa nama, trip_type invalid, **roundtrip tanpa return leg**, **oneway dengan return leg**, **qty ≠ jumlah penumpang**.

- `sailing_id` uuid valid tapi tidak ada → 404 (dapat diterima)
- `qty` opsional dengan kontrak ketat: dikirim `<= 0` atau `!= len(passengers)` → **400**; tidak dikirim → 201 (mobile memang tidak mengirim field ini).

### P5 — Booking Lifecycle ✅

| Test | Hasil | Catatan |
|---|---|---|
| Hold valid → 201 | ✅ | ~165ms, code `NYX-XXXXXX` |
| Hold qty=2 (2 pax) → 201 | ✅ | |
| Hold ke-3 penuhi sisa 1 kursi → 201 | ✅ | kapasitas Ekonomi=4 |
| Hold ke-4 melebihi kapasitas | 409 `"kursi untuk kelas ini sudah penuh"` | ✅ soldout benar |
| Hold roundtrip valid → 201 | ✅ | ~210ms |
| User B hold sailing penuh → 409 | ✅ | |
| User B hold class lain (Kabin) → 201 | ✅ | |
| User A baca/cancel booking user B | 404 | ✅ ownership enforced |
| Cancel held → 200, status `cancelled` | ✅ | kursi dikembalikan |
| Double cancel | 409 | ✅ tepat 1 sukses |
| Cancel id ngawur | 404 | ✅ |

### P6 — Payment (Midtrans Snap sandbox) ✅

| Test | Hasil |
|---|---|
| `POST /bookings/{id}/pay` | 200 `mode=redirect` + URL Snap (~426ms) |
| Pay ulang booking sama | 200 idempotent (charge existing dikembalikan) |
| **6x pay paralel booking sama** | **setelah fix: tepat 1 `payment_transaction`** — sisanya resume Snap URL sama (200) atau 409 `"pembayaran sedang diproses"`. Sebelum fix: 6 transaksi = risiko double charge. |

Catatan arsitektur (koreksi review): row-lock booking **tidak** ditahan selama panggilan Midtrans — tx DB di-commit dulu (baris `pending` menjadi penanda in-progress), baru `gw.CreateCharge` dipanggil di luar tx. Pola ini sudah sesuai saran "insert dulu, gateway di luar transaksi". Sisa edge case sempit: bila gateway hang >2 menit, pending basi bisa di-expire dan charge baru dibuat — butuh gateway timeout >2 menit DAN user membayar kedua order; dimonitor via `refund_required`/rekonsiliasi.
| `check-payment` | 200 (rekonsiliasi Snap Status API) |
| `POST /payments/test/settle` | 404 — tidak terekspos di production ✅ |
| Webhook signature salah | 400 ditolak ✅ |

### P7 — Refund & Penyesuaian (paid-state) ✅ + catatan penting

Booking ditandai `paid` langsung di DB + row `payment_transactions` — **simulasi state hasil webhook settle** (Snap sandbox tidak bisa disimulasikan penuh tanpa bayar riil).

| Test | Hasil |
|---|---|
| Quote refund / reschedule / upgrade | 200, nominal selisih benar |
| Quote type invalid | 400 |
| **Refund eksekusi** | adjustment `completed`, booking → `refunded` |
| **8x refund paralel booking sama** | **tepat 1 sukses, 7 ditolak (409/200-sudah-refunded)** — tidak ada double refund ✅ |
| `payment_transactions.refunded_count` | konsisten (1 tx refunded) |

**Mekanisme refund (hasil review kode):**
- Refund **hanya menyentuh transaksi berstatus `paid`** — status itu hanya diset webhook Midtrans bertanda tangan valid (atau intervensi manual DB). Jadi state `paid` palsu tidak bisa muncul lewat jalur API biasa.
- Booking ditandai `refunded` + kursi dilepas + poin di-clawback **dalam satu transaksi DB**, baru kemudian gateway refund dipanggil per transaksi.
- **Kegagalan gateway tidak disembunyikan:** tx yang gagal refund ditandai `refund_required` + adjustment jadi `refund_required` → antrian kerja manual admin, bukan ditandai sukses.
- **Idempotency refund:** `refund_key` ke Midtrans deterministik — `orderID + "-r" + refunded_amount + "-" + amount`. `refunded_amount` hanya bertambah setelah refund sukses dan `amount` membedakan partial refund bernominal sama → retry memakai key sama → provider dedupe. **Respons duplikat dikenali eksplisit** (`ErrRefundDuplicate`, pola ketat `refund_key`+`already/duplicat`): artinya refund sudah tercatat di gateway → DB disinkronkan (`refunded_amount` + status), BUKAN dilempar ke `refund_required` selamanya. Error lain (mis. order belum paid) tetap → `refund_required`.
- **Resolusi antrian refund:** `GET /admin/payments/refund-queue` (admin only, 403 untuk user biasa — terverifikasi) + `POST /admin/payments/{orderID}/retry-refund`. Nominal refund yang gagal disimpan di `payment_transactions.refund_pending_amount` saat pertama gagal → **retry mengeksekusi nominal EKSAK yang sama** → `refund_key` otomatis identik → dedupe provider terjamin, over-refund mustahil walau multi-tx/partial. Kolom dibersihkan otomatis saat status keluar dari `refund_required`.
- **SOP refund manual (wajib untuk admin):** refund lewat dashboard Midtrans **tidak boleh** dilakukan tanpa update status `payment_transactions` di DB setelahnya — key refund dashboard bukan key sistem, jadi `retry-refund` tidak akan mendeteksinya sebagai duplikat dan bisa mengirim refund baru.
- **Celah yang tersisa (belum bisa diverifikasi penuh):** respons error duplikat `refund_key` asli dari Midtrans belum pernah teramati (butuh skenario gateway timeout) — `ErrRefundDuplicate` sudah defensif dengan pola ketat `refund_key`+`already/duplicat`, dan error non-duplikat tetap jatuh ke `refund_required` dengan aman.

### P8 — Check-in/Scan Tiket ✅

| Test | Hasil |
|---|---|
| Scan kode tiket (booking paid) | `ok:true`, check-in leg PERGI berhasil |
| Scan ulang | `reason=already_used` ✅ anti double-checkin |
| Scan leg salah | `reason=invalid_leg` ✅ |
| Scan lowercase | match (case-insensitive) ✅ |
| Scan kode ngawur | `reason=not_found` |
| Scan oleh non-admin | 403 ✅ |

### P9 — Promotions & Points ✅

| Test | Hasil |
|---|---|
| `GET /promotions` | 200, promo aktif tampil |
| Redeem poin (saldo 0) | 402 `"poin tidak cukup"` ✅ |
| Redeem id ngawur | 404 |
| **10x redeem paralel promo `max_per_user=1`** | **tepat 1 sukses** — promo row di-lock `FOR UPDATE`, count+insert terserialisasi ✅ |
| Double-redeem poin | **terverifikasi empiris:** 10x redeem paralel promo points-cost dengan saldo pas 1x → tepat 1 sukses, balance akhir 50. `GetBalanceForUpdate` melakukan `INSERT ... ON CONFLICT` (menangani missing-row) lalu `SELECT ... FOR UPDATE` — terserialisasi. `user_points.user_id` PRIMARY KEY + `balance CHECK >= 0` di level DB. |

### P10 — Concurrency via API ✅

| Test | Hasil |
|---|---|
| **12 hold paralel** sisa kapasitas=2 | **ok=2, rejected=10** — oversell mustahil ✅ |
| Capacity JSONB setelah race | `{Ekonomi:0, Kabin:0}` — tidak negatif ✅ |
| **10 cancel paralel** booking sama | tepat 1 sukses, 9 ditolak ✅ |
| Burst `40x GET /health` paralel | 40/40 → 200, p50=243ms p95=598ms |
| Burst `30x GET /trips/routes` (auth) | 30/30 → 200, p50=299ms p95=1215ms |
| Burst `10x login gagal` paralel | semua 400 konsisten |

### P11 — Admin CRUD ✅ (setelah fix)

| Test | Hasil |
|---|---|
| Create route → update → delete | 201/200/200 ✅ |
| Create sailing → update → delete | 201/200/200 ✅ |
| Delete sailing yang punya booking | 409 ditolak ✅ |
| Create promotion lengkap | 201 ✅ |
| Create promotion tanpa `trip_types` | fixed → 201 default `["oneway","roundtrip"]` |
| `GET /admin/promotions`, `/admin/sailings` | 200 |

### P13 — Real-Money E2E Midtrans Sandbox ✅ (23 Des 2026)

Pembayaran **riil** via Snap sandbox (bukan simulasi DB) dengan kartu test Visa `4811…1114`, dieksekusi end-to-end di browser:

| Langkah | Hasil |
|---|---|
| Hold booking Rp50.000 → `POST /pay` | 200 `mode=redirect` + Snap URL asli |
| Bayar via Snap UI (kartu test, 3DS) | Halaman `#/success` — "Pembayaran berhasil" |
| Webhook `midtrans/notify` settle | booking → `paid`, `payment_transactions.status=paid` + `channel_order_id` terisi |
| Poin loyalty | `user_points.balance=50`, ledger `earn_purchase +50` (Rp50.000 ÷ Rp1.000) |
| E-ticket | booking `paid` bisa di-scan check-in (kode `NYX-XXXXXX`) |
| **Refund riil via API** | adjustment `completed` → **Midtrans refund API benar-benar dipanggil** → tx `status=refunded`, `refunded_amount=50000`, `refund_pending_amount=NULL` (terbersihkan) |
| Clawback poin | ledger `refund_clawback -50`, balance kembali 0 |

**Kesimpulan:** seluruh rantai uang asli (charge → webhook settle → poin → tiket → gateway refund) terverifikasi terhadap Midtrans sandbox live. Satu-satunya yang belum teruji adalah respons error duplikat `refund_key` yang asli dari Midtrans (butuh skenario refund gagal-lalu-retry dengan gateway timeout) — logic `ErrRefundDuplicate` sudah defensif dan ter-cover unit-level.

### P12 — Profile ✅

`PUT /profile` → 200; malformed body → 400.
Observasi: username 1 karakter diterima (tidak ada min-length server-side). Minor.

---

## Bug yang Ditemukan & Status

| # | Bug | Severity | Status |
|---|---|---|---|
| 1 | Path ID non-UUID → HTTP 500 + SQLSTATE `22P02` bocor (5+ endpoint) | **Medium** — info leak + salah status code | ✅ Fixed `a69f63a` → 400 `"id tidak valid"`. **Live — verified produksi.** |
| 2 | `trip_type=roundtrip` tanpa return leg → booking dibuat | **Medium** — data inkonsisten | ✅ Fixed `a69f63a` → 400. **Live — verified produksi.** |
| 3 | Admin `POST /admin/promotions` tanpa `trip_types` → 500 | **Low-Medium** | ✅ Fixed `a69f63a` → default trip types. **Live — verified produksi.** |
| 4 | **Double charge:** `/pay` paralel membuat banyak `payment_transactions` (6 request → 6 transaksi) | **High** — risiko charge ganda ke pelanggan | ✅ Fixed `e447890` — row-lock booking + resume pending charge; verified 6x paralel → 1 transaksi. **Live — verified produksi.** |
| 5 | `qty` diabaikan diam-diam (`qty:3` + 1 pax → 201 `qty=1`) | **Low-Medium** — kontrak API menyesatkan, klien bisa salah kira tiket | ✅ Fixed `e447890`+`26089ac` → `*int`: `<=0`/mismatch 400, absen OK. **Live — verified produksi.** |
| 6 | `refund_key` Midtrans pakai timestamp → retry bisa double refund; respons duplikat tidak disinkronkan ke DB | **High** — risiko refund ganda / refund_required selamanya | ✅ Fixed `26089ac`+lanjutan — key deterministik `orderID-refunded_amount-amount`; error duplikat → `ErrRefundDuplicate` → DB disinkron sebagai sukses. **Live.** |
| 7 | Tx `refund_required` hanya bisa di-*lihat*, tidak bisa di-resolve via API; retry tanpa nominal tersimpan → risiko over-refund | **Medium** | ✅ Fixed — `refund_pending_amount` (migration 017) + `GET refund-queue` + `POST retry-refund` nominal eksak. **Live.** |
| 8 | Username 1 karakter diterima | Info | 📋 Observasi — tidak diubah |
| 9 | `stress_token.txt` JWT admin expired → diganti mint via `generate_link` | — | ✅ tooling handle otomatis |

## Observasi Performa — dengan koreksi

- **DB stress test (200 goroutine, pool 15 koneksi Supabase pooler session mode):** semua invariant `remaining + active = total` terjaga; p50 latency ~13s untuk 200 concurrent.
- **Koreksi atas klaim sebelumnya:** menyalahkan pooler saja terlalu cepat. Latency sebesar itu juga bisa diperparah oleh (a) transaksi yang terlalu lama memegang row-lock/`FOR UPDATE` (mis. `HoldBooking` mengunci sailing + `ExpireStaleHolds` di tx yang sama), (b) tidak adanya statement timeout, (c) lock contention pada JSONB capacity. **Rekomendasi sebelum upgrade pooler:** ~~instrumentasi durasi per-query~~ ✅ sudah live (`slowQueryTracer`, pgx — query >500ms dicatat ke log API); cek `pg_stat_activity` untuk `wait_event` selama beban, dan pertimbangkan `SET LOCAL statement_timeout` di tx kritis. Setelah data tracer terkumpul, keputusan pooler transaction-mode / limit lebih tinggi bisa dinilai dengan data.
- **HTTP reads:** p50 ~90–130ms, p95 ~150–240ms — sehat.
- **Email rate limit Supabase:** resend OTP kena 429 cooldown ~57s — bawaan Supabase.
- **Midtrans call** menambah ~300ms di endpoint pay — normal.

## Cara Reproduce

```bash
# DB-level stress test (butuh DATABASE_URL di apps/api/.env)
cd apps/api && go run ./cmd/stresstest

# HTTP stress test penuh (~2-3 menit)
node stress-test.mjs          # → stress-results.json

# Retest terfokus + race condition (bisa arahkan ke server lokal)
STRESS_API_URL=http://localhost:8080/api/v1 node stress-retest.mjs

# Helper SQL satu kali
cd apps/api && go build -o tmpdb.exe ./cmd/tmpdb
./tmpdb.exe "SELECT ..."      # output JSON
./tmpdb.exe - < query.sql     # via stdin
```

Cleanup: script otomatis menghapus sailing/booking/user test yang dibuat. Data stress tidak tertinggal di DB.

## Sisa Pekerjaan

1. ~~Deploy fix API ke VPS~~ — ✅ selesai via SSH langsung + key `nyx_vps`. Produksi menjalankan binary terbaru; retest 39/39 PASS.
2. ~~OTP signup end-to-end~~ — ✅ selesai: verify signup → session → login semua 200.
3. ~~Payment end-to-end Midtrans sandbox~~ — ✅ selesai: bayar Snap riil (kartu test) → webhook settle → poin → refund riil via gateway, semua terverifikasi (lihat P13).
4. ~~Instrumentasi latency DB~~ — ✅ `slowQueryTracer` (pgx) live; menunggu data traffic untuk evaluasi pooler.
5. Minor: validasi min-length username. (Kontrak `qty` sudah diputuskan: opsional, harus `>0` dan `== len(passengers)` bila dikirim.)
