package gateway

import (
	"bytes"
	"context"
	"crypto/sha512"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// ErrRefundDuplicate dikembalikan bila Midtrans menolak refund karena
// refund_key sudah pernah dipakai — artinya refund yang sama SUDAH
// tercatat di gateway. Caller wajib memperlakukannya sebagai sukses
// (sinkronkan DB), bukan kegagalan.
var ErrRefundDuplicate = errors.New("midtrans: refund_key sudah dipakai (refund duplikat)")

// Pola body error Midtrans untuk refund_key duplikat. SENGAJA ketat:
// harus menyebut refund_key DAN indikasi duplikat — error lain seperti
// "transaction not found" (order belum paid) TIDAK boleh dianggap
// duplikat karena artinya refund memang belum terjadi.
var refundDupRe = regexp.MustCompile(`(?i)refund[ _]?key.{0,60}(already|duplicat|used|exist)|(already|duplicat|used|exist).{0,60}refund[ _]?key`)

// Midtrans mengimplementasikan Gateway via Midtrans Snap API.
// Docs: https://docs.midtrans.com/reference
// Sandbox base URL: https://app.sandbox.midtrans.com/snap/v1/transactions
type Midtrans struct {
	serverKey string
	isProd    bool
	client    *http.Client
}

func NewMidtrans(serverKey string, isProd bool) *Midtrans {
	return &Midtrans{
		serverKey: serverKey,
		isProd:    isProd,
		client:    &http.Client{Timeout: 15 * time.Second},
	}
}

func (m *Midtrans) Name() string { return "midtrans" }

func (m *Midtrans) snapURL() string {
	if m.isProd {
		return "https://app.midtrans.com/snap/v1/transactions"
	}
	return "https://app.sandbox.midtrans.com/snap/v1/transactions"
}

func (m *Midtrans) authHeader() string {
	return "Basic " + base64.StdEncoding.EncodeToString([]byte(m.serverKey+":"))
}

type snapRequest struct {
	TransactionDetails snapTransaction `json:"transaction_details"`
	CustomerDetails    snapCustomer    `json:"customer_details"`
	ItemDetails        []snapItem      `json:"item_details"`
	Callbacks          *snapCallbacks  `json:"callbacks,omitempty"`
}

type snapTransaction struct {
	OrderID     string `json:"order_id"`
	GrossAmount int    `json:"gross_amount"`
}

type snapCustomer struct {
	FirstName string `json:"first_name"`
	Email     string `json:"email"`
	Phone     string `json:"phone,omitempty"`
}

type snapItem struct {
	ID       string `json:"id"`
	Price    int    `json:"price"`
	Quantity int    `json:"quantity"`
	Name     string `json:"name"`
}

type snapCallbacks struct {
	Finish string `json:"finish,omitempty"`
}

type snapResponse struct {
	Token       string `json:"token"`
	RedirectURL string `json:"redirect_url"`
}

func (m *Midtrans) CreateCharge(ctx context.Context, req ChargeRequest) (*ChargeResult, error) {
	name := req.CustomerName
	if name == "" {
		name = "NYX Customer"
	}
	email := req.CustomerEmail
	if email == "" {
		email = "customer@nyx.app"
	}
	finish := req.FinishURL
	if finish == "" {
		finish = "mobile://payment"
	}
	itemName := req.ItemName
	if itemName == "" {
		itemName = "Tiket Ferry NYX"
	}

	body, err := json.Marshal(snapRequest{
		TransactionDetails: snapTransaction{OrderID: req.OrderID, GrossAmount: req.Amount},
		CustomerDetails:    snapCustomer{FirstName: name, Email: email, Phone: req.CustomerPhone},
		ItemDetails: []snapItem{{
			ID: "booking", Price: req.Amount, Quantity: 1, Name: itemName,
		}},
		Callbacks: &snapCallbacks{Finish: finish},
	})
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, m.snapURL(), bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "application/json")
	httpReq.Header.Set("Authorization", m.authHeader())

	resp, err := m.client.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("midtrans request: %w", err)
	}
	defer resp.Body.Close()

	var raw bytes.Buffer
	if _, err := raw.ReadFrom(resp.Body); err != nil {
		return nil, err
	}
	if resp.StatusCode/100 != 2 {
		return nil, fmt.Errorf("midtrans error %d: %s", resp.StatusCode, raw.String())
	}

	var snap snapResponse
	if err := json.Unmarshal(raw.Bytes(), &snap); err != nil {
		return nil, fmt.Errorf("midtrans decode: %w", err)
	}
	if snap.RedirectURL == "" {
		return nil, fmt.Errorf("midtrans: redirect_url kosong")
	}
	return &ChargeResult{
		OrderID:     req.OrderID,
		RedirectURL: snap.RedirectURL,
		Raw:         raw.Bytes(),
	}, nil
}

// ParseNotification membaca body form webhook Midtrans menjadi Notification generik.
func ParseNotification(form url.Values) (*Notification, error) {
	n := &Notification{
		OrderID:           form.Get("order_id"),
		StatusCode:        form.Get("status_code"),
		GrossAmount:       form.Get("gross_amount"),
		SignatureKey:      form.Get("signature_key"),
		TransactionStatus: form.Get("transaction_status"),
		FraudStatus:       form.Get("fraud_status"),
		PaymentType:       form.Get("payment_type"),
		TransactionID:     form.Get("transaction_id"),
	}
	if n.OrderID == "" || n.TransactionStatus == "" {
		return nil, fmt.Errorf("midtrans notification: field wajib kosong")
	}
	return n, nil
}

// ParseNotificationJSON membaca body JSON webhook Midtrans
// (Content-Type: application/json) menjadi Notification generik.
func ParseNotificationJSON(body []byte) (*Notification, error) {
	var raw struct {
		OrderID           string `json:"order_id"`
		StatusCode        string `json:"status_code"`
		GrossAmount       string `json:"gross_amount"`
		SignatureKey      string `json:"signature_key"`
		TransactionStatus string `json:"transaction_status"`
		FraudStatus       string `json:"fraud_status"`
		PaymentType       string `json:"payment_type"`
		TransactionID     string `json:"transaction_id"`
	}
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, fmt.Errorf("midtrans notification json: %w", err)
	}
	n := &Notification{
		OrderID:           raw.OrderID,
		StatusCode:        raw.StatusCode,
		GrossAmount:       raw.GrossAmount,
		SignatureKey:      raw.SignatureKey,
		TransactionStatus: raw.TransactionStatus,
		FraudStatus:       raw.FraudStatus,
		PaymentType:       raw.PaymentType,
		TransactionID:     raw.TransactionID,
	}
	if n.OrderID == "" || n.TransactionStatus == "" {
		return nil, fmt.Errorf("midtrans notification: field wajib kosong")
	}
	return n, nil
}

func (m *Midtrans) statusURL(orderID string) string {
	base := "https://api.sandbox.midtrans.com/v2/"
	if m.isProd {
		base = "https://api.midtrans.com/v2/"
	}
	return base + orderID + "/status"
}

// snapBaseURL membedakan environment Snap (app.{sandbox.}midtrans.com)
// dari Core API (api.{sandbox.}midtrans.com).
func (m *Midtrans) snapBaseURL() string {
	if m.isProd {
		return "https://app.midtrans.com"
	}
	return "https://app.sandbox.midtrans.com"
}

// SnapTokenFromURL mengekstrak token Snap dari redirect_url yang disimpan
// (format: {snapBase}/snap/v{1,2,4}/redirection/{token} atau .../transactions/{token}).
func SnapTokenFromURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	segs := strings.Split(strings.Trim(u.Path, "/"), "/")
	for i, s := range segs {
		if (s == "redirection" || s == "transactions") && i+1 < len(segs) {
			return segs[i+1]
		}
	}
	if len(segs) >= 2 {
		return segs[len(segs)-1]
	}
	return ""
}

// GetSnapStatus memanggil Snap Status API untuk redirect_url Snap yang
// tersimpan. Token diekstrak dari URL.
// PENTING: transaksi yang dibuat via Snap TIDAK bisa di-query lewat Core
// API /v2/{order_id}/status (selalu 404) — wajib lewat endpoint Snap ini.
func (m *Midtrans) GetSnapStatus(ctx context.Context, paymentURL string) (*Notification, error) {
	token := SnapTokenFromURL(paymentURL)
	if token == "" {
		return nil, fmt.Errorf("snap token kosong")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		m.snapBaseURL()+"/snap/v1/transactions/"+token+"/status", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", m.authHeader())

	resp, err := m.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("midtrans snap status: %w", err)
	}
	defer resp.Body.Close()
	// Snap Status API mengembalikan status non-200 untuk kondisi legit:
	//   201 = "Payment has not been made" (transaksi masih pending)
	//   407 = token Snap kedaluwarsa (user tidak jadi bayar)
	// Keduanya artinya "belum dibayar" — laporkan sebagai pending, bukan
	// error, supaya caller tidak men-spam log dan memperlakukan sebagai
	// kondisi normal.
	if resp.StatusCode == http.StatusCreated || resp.StatusCode == 407 {
		return &Notification{TransactionStatus: "pending"}, nil
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("midtrans snap status %d", resp.StatusCode)
	}
	var st struct {
		Token             string `json:"token"`
		StatusCode        string `json:"status_code"`
		TransactionID     string `json:"transaction_id"`
		GrossAmount       string `json:"gross_amount"`
		OrderID           string `json:"order_id"`
		PaymentType       string `json:"payment_type"`
		TransactionStatus string `json:"transaction_status"`
		FraudStatus       string `json:"fraud_status"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&st); err != nil {
		return nil, err
	}
	return &Notification{
		OrderID:           st.OrderID,
		StatusCode:        st.StatusCode,
		GrossAmount:       st.GrossAmount,
		TransactionStatus: st.TransactionStatus,
		FraudStatus:       st.FraudStatus,
		PaymentType:       st.PaymentType,
		TransactionID:     st.TransactionID,
	}, nil
}

// grossAmountEqual membandingkan dua nominal gross_amount sebagai float
// eksak — int() truncation dihindari ("15000.99" ≠ 15000). Salah satu
// sisi kosong/tidak parseable → false.
func grossAmountEqual(a, b string) bool {
	fa, err1 := strconv.ParseFloat(a, 64)
	fb, err2 := strconv.ParseFloat(b, 64)
	return err1 == nil && err2 == nil && fa == fb
}

// VerifySnapStatus memverifikasi notifikasi webhook dengan mencocokkan
// field-nya ke hasil Snap Status API (server-to-server, lebih kuat dari
// signature semata). paymentURL adalah redirect_url Snap yang tersimpan.
func (m *Midtrans) VerifySnapStatus(ctx context.Context, paymentURL string, n *Notification) (bool, error) {
	st, err := m.GetSnapStatus(ctx, paymentURL)
	if err != nil {
		return false, err
	}
	if st.OrderID != n.OrderID {
		return false, nil
	}
	if st.StatusCode != n.StatusCode || st.TransactionStatus != n.TransactionStatus {
		return false, nil
	}
	// Gross amount wajib ada di kedua sisi dan SAMA PERSIS nominalnya.
	if !grossAmountEqual(n.GrossAmount, st.GrossAmount) {
		return false, nil
	}
	return true, nil
}

// VerifyNotification memverifikasi notifikasi dengan memanggil Get Status API
// dan membandingkan field penting dengan payload notifikasi. Ini metode
// verifikasi alternatif resmi Midtrans — dipakai bila signature_key tidak
// cocok (mis. signature secret sandbox berbeda dari server key).
func (m *Midtrans) VerifyNotification(ctx context.Context, n *Notification) (bool, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, m.statusURL(n.OrderID), nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", m.authHeader())

	resp, err := m.client.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return false, fmt.Errorf("midtrans status api %d", resp.StatusCode)
	}

	var st struct {
		OrderID           string `json:"order_id"`
		StatusCode        string `json:"status_code"`
		GrossAmount       string `json:"gross_amount"`
		TransactionStatus string `json:"transaction_status"`
		PaymentType       string `json:"payment_type"`
		TransactionID     string `json:"transaction_id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&st); err != nil {
		return false, err
	}
	if st.OrderID != n.OrderID {
		return false, nil
	}
	// Status code & gross amount harus cocok — mencegah notifikasi palsu
	// atau replay lintas transaksi. Nominal kosong/tidak valid = tolak.
	if st.StatusCode != n.StatusCode || st.TransactionStatus != n.TransactionStatus {
		return false, nil
	}
	if !grossAmountEqual(n.GrossAmount, st.GrossAmount) {
		return false, nil
	}
	return true, nil
}

// refundURL membentuk endpoint Refund API Midtrans:
// POST https://api.{sandbox.}midtrans.com/v2/{order_id}/refund
func (m *Midtrans) refundURL(orderID string) string {
	base := "https://api.sandbox.midtrans.com/v2/"
	if m.isProd {
		base = "https://api.midtrans.com/v2/"
	}
	return base + orderID + "/refund"
}

// RefundTransaction memanggil Midtrans Refund API untuk mengembalikan
// dana ke sumber pembayaran semula (e-wallet, VA, kartu).
// refundKey harus deterministik per logical refund — dipakai ulang saat
// retry supaya Midtrans menolak duplikat, bukan refund dua kali.
func (m *Midtrans) RefundTransaction(ctx context.Context, orderID string, amount int, reason, refundKey string) error {
	if reason == "" {
		reason = "Refund NYX"
	}
	if len(reason) > 255 {
		reason = reason[:255]
	}
	if refundKey == "" {
		refundKey = fmt.Sprintf("%s-refund-%d", orderID, time.Now().Unix())
	}
	if len(refundKey) > 50 {
		refundKey = refundKey[:50]
	}
	body, err := json.Marshal(map[string]any{
		"refund_key": refundKey,
		"amount":     strconv.Itoa(amount),
		"reason":     reason,
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.refundURL(orderID), bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", m.authHeader())

	resp, err := m.client.Do(req)
	if err != nil {
		return fmt.Errorf("midtrans refund request: %w", err)
	}
	defer resp.Body.Close()

	var raw bytes.Buffer
	if _, err := raw.ReadFrom(resp.Body); err != nil {
		return err
	}
	if resp.StatusCode/100 != 2 {
		body := raw.String()
		// Refund sebelumnya sudah tercatat di gateway (key sama) → ini
		// bukan kegagalan; caller menandai DB sesuai status gateway.
		if refundDupRe.MatchString(body) {
			return fmt.Errorf("%w: %s", ErrRefundDuplicate, truncate(body, 200))
		}
		return fmt.Errorf("midtrans refund error %d: %s", resp.StatusCode, body)
	}
	return nil
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// VerifySignature memvalidasi signature_key webhook:
// sha512(order_id + status_code + gross_amount + serverKey) hex.
func (m *Midtrans) VerifySignature(n *Notification) bool {
	sum := sha512.Sum512([]byte(n.OrderID + n.StatusCode + n.GrossAmount + m.serverKey))
	return hex.EncodeToString(sum[:]) == strings.ToLower(n.SignatureKey)
}
