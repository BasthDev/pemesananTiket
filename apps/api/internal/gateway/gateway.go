// Package gateway abstracts payment providers (Midtrans, Xendit, mock).
// Implementasi baru cukup memenuhi interface Gateway lalu di-wire di router.
package gateway

import "context"

// ChargeRequest adalah input minimal untuk membuat tagihan pembayaran.
// Amount selalu dalam IDR dan HARUS berasal dari data server (booking.total_price),
// jangan pernah dari payload client.
type ChargeRequest struct {
	OrderID       string
	Amount        int
	CustomerName  string
	CustomerEmail string
	CustomerPhone string
	ItemName      string
	// FinishURL adalah URL yang dituju user setelah selesai bayar di halaman
	// gateway (mis. deep link balik ke app). Kosong → default provider.
	FinishURL string
}

// ChargeResult dikembalikan setelah gateway menerima charge.
type ChargeResult struct {
	OrderID     string
	RedirectURL string // URL halaman pembayaran (Snap, VA, checkout)
	QRCode      string // payload QR mentah (mis. QRIS EMVCo) untuk test gateway
	Raw         []byte // response mentah gateway, disimpan untuk audit
}

// Gateway adalah kontrak yang harus dipenuhi provider pembayaran.
type Gateway interface {
	// Name mengembalikan identifier provider, mis. "midtrans".
	Name() string
	// CreateCharge membuat transaksi/tagihan di provider.
	CreateCharge(ctx context.Context, req ChargeRequest) (*ChargeResult, error)
}

// Notification adalah payload webhook generik dari provider pembayaran.
type Notification struct {
	OrderID           string
	StatusCode        string
	GrossAmount       string
	SignatureKey      string
	TransactionStatus string
	FraudStatus       string
	PaymentType       string
	TransactionID     string
}

// NotificationVerifier memvalidasi signature notifikasi webhook.
// Diimplementasikan provider yang mendukung webhook (mis. *Midtrans).
type NotificationVerifier interface {
	VerifySignature(n *Notification) bool
}

// StatusVerifier memverifikasi autentisitas notifikasi dengan memanggil
// Get Status API provider — metode verifikasi alternatif resmi Midtrans
// (dipakai bila signature secret tidak cocok / tidak tersedia).
type StatusVerifier interface {
	VerifyNotification(ctx context.Context, n *Notification) (bool, error)
}

// SnapVerifier memverifikasi notifikasi dengan mencocokkan field ke Snap
// Status API (untuk transaksi yang dibuat via Snap — tidak bisa di-query
// lewat Core API /v2/{order_id}/status). paymentURL adalah redirect_url
// Snap yang tersimpan pada transaksi.
type SnapVerifier interface {
	VerifySnapStatus(ctx context.Context, paymentURL string, n *Notification) (bool, error)
	// GetSnapStatus mengekspos status transaksi Snap mentah — dipakai
	// endpoint cek-status manual (reconciliation saat webhook gagal).
	GetSnapStatus(ctx context.Context, paymentURL string) (*Notification, error)
}

// Refunder memproses refund ke sumber dana pembayaran.
// Diimplementasikan provider yang support refund via API (mis. *Midtrans).
// Channel tertentu (VA bank_transfer) mungkin tidak support — caller wajib
// punya fallback manual.
type Refunder interface {
	// RefundTransaction mengembalikan Amount (IDR) untuk OrderID.
	// reason dicatat di dashboard provider untuk audit.
	// refundKey WAJIB deterministik per logical refund (mis.
	// orderID+refunded_amount): retry memakai key yang sama agar provider
	// bisa dedupe dan tidak terjadi double refund.
	RefundTransaction(ctx context.Context, orderID string, amount int, reason, refundKey string) error
}
