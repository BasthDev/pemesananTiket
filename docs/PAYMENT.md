# Payment Gateway (Midtrans Snap + Test Mode)

Dokumentasi lengkap sistem pembayaran NYX: arsitektur, alur end-to-end, webhook, late-payment settle, anti double-pay, auto-refund, test mode, dan deployment.

## Arsitektur

```
Mobile (Expo)
   │  POST /api/v1/bookings/{id}/pay
   ▼
Go API ──► PaymentService.CreateCharge
   │         ├─ booking.total_price (SELALU server-side)
   │         ├─ reuse charge pending (resume Snap URL)
   │         └─ payment_transactions row (order_id UUID)
   ▼
Gateway interface ──► Midtrans Snap (production/sandbox)
                   └─► TestGateway (PAYMENT_PROVIDER=test, dev only)
   │
   ▼  webhook POST /api/v1/payments/midtrans/notify
PaymentService.HandleNotification → settle → bookings.paid + points_ledger
```

**Module terpisah**: `apps/api/internal/gateway/` berisi interface `Gateway` + implementasi provider. Provider baru (Xendit dll) cukup implement `Gateway` lalu di-wire di `router.go`.

## File terkait

| File | Peran |
| :--- | :--- |
| `internal/gateway/gateway.go` | Interface `Gateway`, `ChargeRequest/Result`, `Notification`, `NotificationVerifier`, `StatusVerifier`, `Refunder` |
| `internal/gateway/midtrans.go` | Snap client (sandbox/prod), parser notifikasi JSON+form, signature verify, Get Status API verify, Refund API |
| `internal/gateway/qris.go` | Builder payload QRIS EMVCo + CRC16 (untuk test gateway) |
| `internal/gateway/testpay.go` | `TestGateway` — QRIS dummy + settle simulasi (dev only) |
| `internal/service/payment.go` | `CreateCharge`, `HandleNotification`, `settle`, `tryRefund`, `SimulateSettle` |
| `internal/handler/payment.go` | `Pay`, `Notify` (webhook), `TestSettle` (dev only) |
| `internal/repository/payment.go` | CRUD `payment_transactions` |
| `migrations/009_payment_transactions.sql` | Tabel transaksi pembayaran |
| `migrations/010_payment_refund_required.sql` | Status `refund_required` |
| `apps/mobile/src/app/payment/[id].tsx` | Halaman pembayaran + WebView Snap + QR test |
| `apps/mobile/src/services/booking.service.ts` | `pay()`, `testSettle()`, `prewarmPayment()` |

## Keamanan harga

`gross_amount` **selalu** dari `bookings.total_price` yang dihitung server saat hold (`unit_price × qty − promo/poin`). Request `/pay` tidak menerima field harga sama sekali — client tidak bisa manipulasi tagihan.

## Alur pembayaran (production)

1. User tap **Lanjutkan Pembayaran** → `prewarmPayment(id)` fire-and-forget `POST /pay` di background → Snap transaction dibuat lebih awal.
2. Halaman `payment/[id]` menampilkan ringkasan + tombol **Bayar**.
3. Tap **Bayar** → `POST /pay` → backend cek charge pending:
   - **Ada** → return Snap `redirect_url` yang sama (resume, termasuk setelah app restart — state di server).
   - **Belum ada** → expire pending lama (row-lock booking, anti race) → buat `payment_transactions` + panggil Snap → return `redirect_url`.
4. Mobile buka Snap di **WebView in-app** (`react-native-webview`), `return_url` = `Linking.createURL('/payment/done')`.
5. Webhook Midtrans → verifikasi → `settle` → booking `paid` + poin.
6. Mobile poll `GET /bookings/{id}` (2s, maks 120s) + refresh ringan tiap 5s selama layar fokus → paid → popup sukses → detail e-tiket. Booking yang sudah `paid` saat layar dibuka langsung auto-navigate.

## Webhook `POST /api/v1/payments/midtrans/notify`

- **Tanpa auth** — keamanan via verifikasi.
- Content-Type `application/json` **dan** `form-urlencoded` didukung.
- Verifikasi berlapis: (1) signature `sha512(order_id+status_code+gross_amount+server_key)`; (2) fallback **Get Status API** `GET /v2/{order_id}/status` + bandingkan order_id/status_code/transaction_status/gross_amount (dipakai karena signature secret sandbox bisa beda dari server key).
- `gross_amount` notifikasi harus cocok dengan tagihan server.
- Idempotent: transaksi `paid` → skip; duplikat aman.
- Body notifikasi yang gagal diverifikasi di-log untuk debugging.

## Status transaksi (`payment_transactions.status`)

`pending` → `paid` | `failed` | `expired` | `refunded` | `refund_required`

## Late-payment settle

Hold booking = **30 menit**, tapi VA Snap bisa 24 jam. Webhook `settlement` yang datang terlambat ditangani bertingkat di `settle()`:

1. Booking `held` → `PayBooking` normal.
2. Booking `paid` → idempotent skip.
3. Booking `expired` → **`SettleLatePaid`**: row-lock booking + sailing → sweep hold stale → re-reserve kursi atomik → `expired → paid` + poin. Tiket hidup lagi.
4. Kursi habis / booking `cancelled` → transaksi tetap `paid` (uang masuk) → **`tryRefund`**:
   - Panggil Midtrans Refund API (`POST /v2/{order_id}/refund`) → sukses: status `refunded`.
   - Gagal/channel tidak support → status `refund_required` + log `REFUND REQUIRED` → refund manual.
   - Webhook tetap return 200 agar Midtrans tidak retry-loop.

Cek refund manual: `journalctl -u nyx-api | grep "REFUND REQUIRED"` atau `SELECT * FROM payment_transactions WHERE status='refund_required'`.

## Anti double-pay

`CreateCharge` me-reuse charge `pending` yang masih punya `payment_url` — tap Bayar berkali-kali atau reopen setelah restart tidak membuat order_id baru. Charge baru hanya dibuat jika tidak ada pending (atau pending sudah `expired`/`failed`).

## Test mode (`PAYMENT_PROVIDER=test`)

Khusus development — **jangan di production**.

- `TestGateway.CreateCharge` → payload **QRIS EMVCo asli** (format TLV + CRC16 valid, amount dari server) → mobile tampilkan QR (`react-native-qrcode-svg`) dengan badge "MODE TEST".
- Setelah 1.8 detik app auto-panggil `POST /api/v1/payments/test/settle` `{order_id}` → `SimulateSettle` → **logic settle production yang sama** (PayBooking + poin + kursi + idempotent).
- Endpoint test settle: auth-required, cek `order_id` milik user login, **hanya diregistrasi saat test mode**.
- Env opsional: `TEST_QRIS_MERCHANT_ID`, `TEST_QRIS_MERCHANT_NAME` — kalau diisi merchant QRIS asli, payload bisa dipakai bayar riil.

### Toggle mode di VPS

```bash
# Mode test (QRIS dummy + auto settle)
sed -i 's/^PAYMENT_PROVIDER=.*/PAYMENT_PROVIDER=test/' /opt/nyx-api/.env

# Kembali ke Midtrans
sed -i 's/^PAYMENT_PROVIDER=test/PAYMENT_PROVIDER=midtrans/' /opt/nyx-api/.env
# atau hapus baris PAYMENT_PROVIDER — default midtrans jika MIDTRANS_SERVER_KEY terisi

systemctl restart nyx-api
```

## Environment variables (`apps/api/.env`)

```env
DATABASE_URL=postgresql://...              # Supabase Postgres
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_JWT_SECRET=...
SUPABASE_SERVICE_ROLE_KEY=...

# Payment
PAYMENT_PROVIDER=midtrans        # midtrans | test | (kosong→midtrans jika key ada)
MIDTRANS_SERVER_KEY=SB-Mid-server-...   # sandbox; production tanpa awalan SB-
MIDTRANS_IS_PRODUCTION=false
TEST_QRIS_MERCHANT_ID=           # opsional, untuk test mode
TEST_QRIS_MERCHANT_NAME=         # opsional, untuk test mode
```

## Konfigurasi Midtrans Dashboard

- **Payment Notification URL**: `https://api.basthstudio.my.id/api/v1/payments/midtrans/notify`
- **Transaction expiry**: diset 30 menit (selaras dengan hold server)
- Keys: sandbox `SB-Mid-server-...` dari dashboard.sandbox.midtrans.com

## Testing sandbox Midtrans

- **QRIS**: scan QR → https://simulator.sandbox.midtrans.com/qris (paste URL gambar QR)
- **VA**: https://simulator.sandbox.midtrans.com/ → pilih bank → input VA
- **Kartu**: `4811 1111 1111 1111`, expiry bebas, CVV `123`, OTP `112233`
- **GoPay/OVO/dll**: simulator e-wallet masing-masing
- Cek transaksi: dashboard.sandbox.midtrans.com → Transactions

## Deploy

```bash
cd apps/api
GOOS=linux GOARCH=amd64 go build -o nyx-api-linux ./cmd/server
scp nyx-api-linux root@95.135.92.47:/opt/nyx-api/nyx-api.new
ssh root@95.135.92.47 "chmod +x /opt/nyx-api/nyx-api.new && mv /opt/nyx-api/nyx-api.new /opt/nyx-api/nyx-api && systemctl restart nyx-api"
```

Migrasi SQL baru dijalankan manual via Supabase SQL Editor atau `psql "$DATABASE_URL" -f file.sql`.
