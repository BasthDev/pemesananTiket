package gateway

import (
	"crypto/sha512"
	"encoding/hex"
	"net/url"
	"testing"
)

func TestVerifySignature(t *testing.T) {
	m := NewMidtrans("test-server-key", false)
	n := &Notification{OrderID: "ord-1", StatusCode: "200", GrossAmount: "15000.00"}
	sum := sha512.Sum512([]byte(n.OrderID + n.StatusCode + n.GrossAmount + "test-server-key"))
	n.SignatureKey = hex.EncodeToString(sum[:])
	if !m.VerifySignature(n) {
		t.Fatal("signature valid ditolak")
	}
	n.SignatureKey = "deadbeef"
	if m.VerifySignature(n) {
		t.Fatal("signature salah diterima")
	}
}

func TestParseNotification(t *testing.T) {
	form := url.Values{
		"order_id":           {"ord-1"},
		"status_code":        {"200"},
		"gross_amount":       {"15000.00"},
		"signature_key":      {"abc"},
		"transaction_status": {"settlement"},
		"payment_type":       {"qris"},
		"transaction_id":     {"tx-1"},
	}
	n, err := ParseNotification(form)
	if err != nil {
		t.Fatalf("parse gagal: %v", err)
	}
	if n.OrderID != "ord-1" || n.TransactionStatus != "settlement" || n.GrossAmount != "15000.00" {
		t.Fatalf("field salah: %+v", n)
	}

	// Field wajib kosong → error
	if _, err := ParseNotification(url.Values{"order_id": {"x"}}); err == nil {
		t.Fatal("notifikasi tanpa transaction_status harus ditolak")
	}
}

func TestParseNotificationJSON(t *testing.T) {
	body := []byte(`{"order_id":"ord-2","status_code":"201","gross_amount":"50000","transaction_status":"pending","signature_key":"s"}`)
	n, err := ParseNotificationJSON(body)
	if err != nil {
		t.Fatalf("parse json gagal: %v", err)
	}
	if n.OrderID != "ord-2" || n.TransactionStatus != "pending" {
		t.Fatalf("field salah: %+v", n)
	}
	if _, err := ParseNotificationJSON([]byte(`{invalid`)); err == nil {
		t.Fatal("json rusak harus error")
	}
}

func TestSnapTokenFromURL(t *testing.T) {
	cases := map[string]string{
		"https://app.sandbox.midtrans.com/snap/v4/redirection/abc-123": "abc-123",
		"https://app.midtrans.com/snap/v1/redirection/tok-9":           "tok-9",
		"https://app.sandbox.midtrans.com/snap/v2/transactions/tok-x":  "tok-x",
		"bukan-url": "",
	}
	for in, want := range cases {
		if got := SnapTokenFromURL(in); got != want {
			t.Errorf("SnapTokenFromURL(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestGrossAmountEqual(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"15000.00", "15000.00", true},
		{"15000", "15000.00", true},
		{"15000.99", "15000.00", false}, // desimal tidak boleh terpotong
		{"15000.00", "", false},
		{"", "15000.00", false},
		{"abc", "15000.00", false},
		{"", "", false},
	}
	for _, c := range cases {
		if got := grossAmountEqual(c.a, c.b); got != c.want {
			t.Errorf("grossAmountEqual(%q,%q)=%v want %v", c.a, c.b, got, c.want)
		}
	}
}

func TestRefundDupPattern(t *testing.T) {
	dup := []string{
		`{"error_messages":["refund_key already used"]}`,
		`{"status_message":"Duplicate refund_key"}`,
	}
	for _, s := range dup {
		if !refundDupRe.MatchString(s) {
			t.Errorf("pattern duplikat tidak match: %s", s)
		}
	}
	// Error lain TIDAK boleh dianggap duplikat — refund memang belum terjadi.
	notDup := []string{
		`{"error_messages":["transaction not found"]}`,
		`{"error_messages":["amount is not refundable"]}`,
	}
	for _, s := range notDup {
		if refundDupRe.MatchString(s) {
			t.Errorf("non-duplikat salah match: %s", s)
		}
	}
}
