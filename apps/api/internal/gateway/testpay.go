package gateway

import (
	"context"
	"encoding/json"
)

// TestGateway adalah provider pembayaran khusus DEVELOPMENT.
// CreateCharge menghasilkan payload QRIS format EMVCo asli (dengan amount
// dari server) — ditampilkan sebagai QR di app. Settlement TIDAK lewat
// gateway sungguhan; client memanggil endpoint dev
// POST /api/v1/payments/test/settle untuk mensimulasikan pembayaran,
// yang tetap melewati logic settle production (poin, kursi, idempotency).
//
// Aktif hanya jika PAYMENT_PROVIDER=test. Jangan pernah dipakai di
// production — tidak ada uang yang benar-benar diproses.
type TestGateway struct {
	merchantID   string
	merchantName string
}

func NewTestGateway(merchantID, merchantName string) *TestGateway {
	if merchantID == "" {
		merchantID = "ID1024000000001" // placeholder — bukan merchant riil
	}
	if merchantName == "" {
		merchantName = "NYX Ferry Test"
	}
	return &TestGateway{merchantID: merchantID, merchantName: merchantName}
}

func (t *TestGateway) Name() string { return "testpay" }

func (t *TestGateway) CreateCharge(ctx context.Context, req ChargeRequest) (*ChargeResult, error) {
	payload := BuildQRISPayload(t.merchantID, t.merchantName, req.Amount)
	raw, _ := json.Marshal(map[string]any{
		"test":         true,
		"provider":     "testpay",
		"qris_payload": payload,
		"amount":       req.Amount,
		"note":         "development only — settle via /api/v1/payments/test/settle",
	})
	return &ChargeResult{
		OrderID: req.OrderID,
		QRCode:  payload,
		Raw:     raw,
	}, nil
}

// Compile-time check: TestGateway memenuhi Gateway.
var _ Gateway = (*TestGateway)(nil)
