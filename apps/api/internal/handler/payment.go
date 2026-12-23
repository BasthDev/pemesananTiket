package handler

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"

	"nyx-project/api/internal/gateway"
	"nyx-project/api/internal/service"
)

type PaymentHandler struct {
	svc *service.PaymentService
}

func NewPaymentHandler(svc *service.PaymentService) *PaymentHandler {
	return &PaymentHandler{svc: svc}
}

// Pay memulai pembayaran booking.
// Response mode "paid" → booking langsung lunas (gratis/mock).
// Response mode "redirect" → client buka RedirectURL (halaman Snap Midtrans),
// lalu polling GET /bookings/{id} sampai status 'paid' (di-settle webhook).
func (h *PaymentHandler) Pay(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	// Body opsional: {"return_url": "..."} — URL deep-link balik ke app
	// setelah user selesai di halaman pembayaran gateway.
	var returnURL string
	if r.Body != nil && r.ContentLength != 0 {
		var in struct {
			ReturnURL string `json:"return_url"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err == nil {
			if len(in.ReturnURL) <= 500 {
				returnURL = in.ReturnURL
			}
		}
	}
	res, err := h.svc.CreateCharge(r.Context(), u.ID, u.Email, r.PathValue("id"), returnURL)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// CheckPayment merekonsiliasi status pembayaran booking dengan gateway
// (Snap Status API) — dipakai app sebagai jaring pengaman bila webhook
// belum sampai atau gagal diverifikasi. Mengembalikan Booking terbaru.
func (h *PaymentHandler) CheckPayment(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	b, err := h.svc.CheckBookingPayment(r.Context(), u.ID, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

// TestSettle mensimulasikan settlement transaksi test gateway (dev only).
// Route ini HANYA diregistrasi saat PAYMENT_PROVIDER=test.
func (h *PaymentHandler) TestSettle(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	var in struct {
		OrderID string `json:"order_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.OrderID == "" {
		writeError(w, http.StatusBadRequest, "order_id wajib diisi")
		return
	}
	// Pastikan transaksi milik user yang sedang login.
	tx, err := h.svc.GetTransactionForUser(r.Context(), u.ID, in.OrderID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	if tx == nil {
		writeError(w, http.StatusNotFound, "transaksi tidak ditemukan")
		return
	}
	if err := h.svc.SimulateSettle(r.Context(), in.OrderID); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "settled"})
}

// Notify adalah webhook payment gateway — TANPA auth (provider yang memanggil).
// Keamanan dijamin verifikasi signature di service layer.
func (h *PaymentHandler) Notify(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid body")
		return
	}

	var n *gateway.Notification
	// Midtrans bisa kirim notifikasi sebagai JSON atau form-urlencoded
	// tergantung konfigurasi/payment channel — dukung keduanya.
	if strings.Contains(r.Header.Get("Content-Type"), "application/json") {
		n, err = gateway.ParseNotificationJSON(body)
	} else {
		form, perr := url.ParseQuery(string(body))
		if perr != nil {
			err = perr
		} else {
			n, err = gateway.ParseNotification(form)
		}
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := h.svc.HandleNotification(r.Context(), n); err != nil {
		// Log body untuk debugging signature/format notifikasi gateway.
		log.Printf("midtrans notify FAILED order=%s status=%s err=%v body=%s",
			n.OrderID, n.TransactionStatus, err, string(body))
		// 404 untuk order_id tak dikenal → gateway berhenti retry.
		if errors.Is(err, service.ErrNotFound) {
			writeError(w, http.StatusNotFound, err.Error())
			return
		}
		// Error lain (signature salah dsb) → 400 agar provider tidak retry-loop
		// dengan payload yang sama.
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`{"status":"ok"}`))
}

// AdminRefundQueue — GET /api/v1/admin/payments/refund-queue
// Antrian transaksi berstatus 'refund_required': pembayaran sudah masuk
// tapi refund gateway gagal → admin proses manual via dashboard Midtrans,
// lalu tandai manual (update status) di DB.
func (h *PaymentHandler) AdminRefundQueue(w http.ResponseWriter, r *http.Request) {
	items, err := h.svc.ListRefundQueue(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "gagal memuat antrian refund")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

// AdminRetryRefund — POST /api/v1/admin/payments/{orderID}/retry-refund
// Memicu ulang refund gateway untuk tx 'refund_required'. Admin WAJIB
// cek dashboard Midtrans dulu: refund_key deterministik membuat retry
// aman dari double refund, tapi amount = sisa refundable penuh tx.
func (h *PaymentHandler) AdminRetryRefund(w http.ResponseWriter, r *http.Request) {
	orderID := r.PathValue("orderID")
	if orderID == "" {
		writeError(w, http.StatusBadRequest, "order_id wajib diisi")
		return
	}
	tx, err := h.svc.RetryRefund(r.Context(), orderID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, tx)
}
