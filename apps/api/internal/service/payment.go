package service

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strconv"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/gateway"
	"nyx-project/api/internal/repository"
)

// PayResult adalah response endpoint POST /bookings/{id}/pay.
// Mode "paid" = langsung lunas (tiket gratis / gateway mock).
// Mode "redirect" = client harus membuka RedirectURL (halaman pembayaran gateway).
type PayResult struct {
	Mode        string          `json:"mode"` // "paid" | "redirect" | "test"
	Booking     *domain.Booking `json:"booking,omitempty"`
	RedirectURL string          `json:"redirect_url,omitempty"`
	QRCode      string          `json:"qr_code,omitempty"`  // payload QRIS (mode test)
	OrderID     string          `json:"order_id,omitempty"` // order id gateway (untuk test settle)
	PaymentID   string          `json:"payment_id,omitempty"`
	ExpiresAt   *time.Time      `json:"expires_at,omitempty"`
}

type PaymentService struct {
	db           *pgxpool.Pool
	bookings     *repository.BookingRepository
	payments     *repository.PaymentRepository
	profiles     *repository.ProfileRepository
	bookingSvc   *BookingService
	adjustSvc    *AdjustmentService           // settle charge selisih adjustment
	gw           gateway.Gateway              // nil = mode mock/legacy (langsung paid)
	verifier     gateway.NotificationVerifier // nil = webhook nonaktif
	statusAPI    gateway.StatusVerifier       // verifikasi via Get Status API (Core)
	snapVerifier gateway.SnapVerifier         // verifikasi via Snap Status API
	refunder     gateway.Refunder             // nil = refund manual only
	notifier     *NotificationService         // nil = notif nonaktif

	checkMu   sync.Mutex
	lastCheck map[string]time.Time // throttle check-payment per booking
}

// checkPaymentMinInterval — app mem-poll check-payment tiap 5dtk per user;
// throttle ini mencegah banjir call ke Snap Status API Midtrans.
const checkPaymentMinInterval = 8 * time.Second

// SetNotifier memasang notification service (opsional).
func (s *PaymentService) SetNotifier(n *NotificationService) { s.notifier = n }

func NewPaymentService(
	db *pgxpool.Pool,
	bookings *repository.BookingRepository,
	payments *repository.PaymentRepository,
	profiles *repository.ProfileRepository,
	bookingSvc *BookingService,
	adjustSvc *AdjustmentService,
	gw gateway.Gateway,
) *PaymentService {
	var verifier gateway.NotificationVerifier
	var statusAPI gateway.StatusVerifier
	var snapVerifier gateway.SnapVerifier
	var refunder gateway.Refunder
	if gw != nil {
		if v, ok := gw.(gateway.NotificationVerifier); ok {
			verifier = v
		}
		if v, ok := gw.(gateway.StatusVerifier); ok {
			statusAPI = v
		}
		if v, ok := gw.(gateway.SnapVerifier); ok {
			snapVerifier = v
		}
		if v, ok := gw.(gateway.Refunder); ok {
			refunder = v
		}
	}
	return &PaymentService{
		db: db, bookings: bookings, payments: payments, profiles: profiles,
		bookingSvc: bookingSvc, adjustSvc: adjustSvc, gw: gw, verifier: verifier, statusAPI: statusAPI,
		snapVerifier: snapVerifier, refunder: refunder, lastCheck: map[string]time.Time{},
	}
}

func newOrderID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}

// CreateCharge memulai pembayaran untuk booking yang sedang 'held'.
// PENTING: gross amount SELALU dari booking.total_price (dihitung server
// saat hold), tidak pernah dari input client.
func (s *PaymentService) CreateCharge(ctx context.Context, userID, customerEmail, bookingID, returnURL string) (*PayResult, error) {
	b, err := s.bookings.GetByID(ctx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	if b.Status != domain.BookingHeld || b.PaymentExpiresAt.Before(time.Now()) {
		return nil, ErrInvalidState
	}

	// Tiket gratis (dilunasi poin) atau gateway mock → langsung paid.
	if b.TotalPrice <= 0 || s.gw == nil {
		paid, err := s.bookingSvc.PayBooking(ctx, userID, bookingID)
		if err != nil {
			return nil, err
		}
		s.notifyPaid(userID, paid)
		return &PayResult{Mode: "paid", Booking: paid}, nil
	}

	// Resume: kalau masih ada charge pending yang sudah punya Snap URL,
	// kembalikan URL yang sama — user cukup buka ulang halaman Snap,
	// tidak membuat order_id baru. Berlaku juga setelah app restart
	// karena state-nya di server, bukan di client.
	if existing, err := s.payments.GetLatestPendingByBooking(ctx, b.ID); err == nil &&
		existing != nil && existing.PaymentURL != nil && *existing.PaymentURL != "" {
		return &PayResult{
			Mode:        "redirect",
			RedirectURL: *existing.PaymentURL,
			OrderID:     existing.OrderID,
			PaymentID:   existing.ID,
			ExpiresAt:   &b.PaymentExpiresAt,
		}, nil
	}

	orderID, err := newOrderID()
	if err != nil {
		return nil, err
	}
	// Data customer di gateway SELALU dari profil user yang login —
	// bukan nama penumpang yang diketik di form pesanan.
	custName := "NYX Customer"
	custPhone := ""
	if prof, perr := s.profiles.GetByUserID(ctx, userID); perr == nil && prof != nil {
		if prof.FullName != "" {
			custName = prof.FullName
		}
		custPhone = prof.Phone
	}
	if custName == "NYX Customer" && len(b.Passengers) > 0 && b.Passengers[0].Name != "" {
		custName = b.Passengers[0].Name
	}

	// Expire transaksi pending lama + insert yang baru dalam satu transaksi
	// dengan row-lock booking — mencegah double-pay membuat 2 tagihan aktif
	// (user bayar dua VA untuk tiket yang sama).
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var lockedID string
	if err := tx.QueryRow(ctx,
		`SELECT id FROM public.bookings WHERE id = $1 FOR UPDATE`, b.ID,
	).Scan(&lockedID); err != nil {
		return nil, err
	}
	// Re-check pending DI DALAM row-lock: request paralel yang lolos
	// fast-path di atas terserialisasi di sini. Pending dengan Snap URL
	// → resume URL yang sama; pending tanpa URL yang masih fresh → charge
	// sedang dibuat gateway → tolak supaya tidak ada double charge.
	pend, perr := s.payments.GetLatestPendingByBookingTx(ctx, tx, b.ID)
	if perr != nil {
		return nil, perr
	}
	if pend != nil {
		if pend.PaymentURL != nil && *pend.PaymentURL != "" {
			return &PayResult{
				Mode:        "redirect",
				RedirectURL: *pend.PaymentURL,
				OrderID:     pend.OrderID,
				PaymentID:   pend.ID,
				ExpiresAt:   &b.PaymentExpiresAt,
			}, nil
		}
		if time.Since(pend.CreatedAt) < 2*time.Minute {
			return nil, ErrPaymentInProgress
		}
	}
	if err := s.payments.ExpirePendingByBooking(ctx, tx, b.ID); err != nil {
		return nil, err
	}

	txRow, err := s.payments.Create(ctx, tx, &domain.PaymentTransaction{
		BookingID:       b.ID,
		UserID:          userID,
		OrderID:         orderID,
		Method:          s.gw.Name(),
		GrossAmount:     b.TotalPrice, // server-side price, never client input
		GatewayResponse: json.RawMessage(`{}`),
	})
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	res, err := s.gw.CreateCharge(ctx, gateway.ChargeRequest{
		OrderID:       orderID,
		Amount:        b.TotalPrice,
		CustomerName:  custName,
		CustomerEmail: customerEmail,
		CustomerPhone: custPhone,
		ItemName:      fmt.Sprintf("Tiket Ferry %s", b.RouteID),
		FinishURL:     returnURL,
	})
	if err != nil {
		_ = s.payments.MarkStatus(ctx, s.db, txRow.ID, "failed", nil)
		return nil, fmt.Errorf("gateway: %w", err)
	}

	if err := s.payments.AttachResult(ctx, s.db, txRow.ID, &res.RedirectURL, res.Raw); err != nil {
		return nil, err
	}

	mode := "redirect"
	if res.QRCode != "" {
		mode = "test" // test gateway: QR ditampilkan, settle via endpoint dev
	}
	return &PayResult{
		Mode:        mode,
		RedirectURL: res.RedirectURL,
		QRCode:      res.QRCode,
		OrderID:     orderID,
		PaymentID:   txRow.ID,
		ExpiresAt:   &b.PaymentExpiresAt,
	}, nil
}

// GetTransactionForUser mengambil transaksi milik user tertentu (untuk
// endpoint test settle — mencegah user men-settle order_id orang lain).
func (s *PaymentService) GetTransactionForUser(ctx context.Context, userID, orderID string) (*domain.PaymentTransaction, error) {
	tx, err := s.payments.GetByOrderID(ctx, orderID)
	if err != nil || tx == nil {
		return tx, err
	}
	if tx.UserID != userID {
		return nil, nil
	}
	return tx, nil
}

// ListRefundQueue mengembalikan antrian transaksi yang refund gateway-nya
// gagal (status 'refund_required') untuk ditangani manual admin —
// mencegah refund yatim (kursi sudah dilepas, uang belum kembali).
func (s *PaymentService) ListRefundQueue(ctx context.Context) ([]repository.RefundQueueItem, error) {
	return s.payments.ListRefundQueue(ctx, "refund_required", 200)
}

// RetryRefund memproses ulang satu transaksi 'refund_required' atas
// perintah admin. Amount = refund_pending_amount yang dicatat saat
// percobaan awal gagal → nominal EKSAC sama, refund_key otomatis
// identik → provider dedupe, mustahil over-refund. Fallback ke sisa
// refundable hanya untuk data lama (sebelum kolom ada).
func (s *PaymentService) RetryRefund(ctx context.Context, orderID string) (*domain.PaymentTransaction, error) {
	txRow, err := s.payments.GetByOrderID(ctx, orderID)
	if err != nil {
		return nil, err
	}
	if txRow == nil {
		return nil, ErrNotFound
	}
	if txRow.Status != "refund_required" {
		return nil, ErrInvalidState
	}
	remaining := txRow.GrossAmount - txRow.RefundedAmount
	amount := remaining
	if txRow.RefundPendingAmount != nil && *txRow.RefundPendingAmount > 0 &&
		*txRow.RefundPendingAmount <= remaining {
		amount = *txRow.RefundPendingAmount
	}
	if amount <= 0 {
		_ = s.payments.MarkStatus(ctx, s.db, txRow.ID, "refunded", nil)
		return txRow, nil
	}
	if s.refunder == nil {
		return nil, ErrInvalidState
	}
	err = s.refunder.RefundTransaction(ctx, txRow.OrderID, amount,
		"retry refund manual admin", refundKey(txRow.OrderID, txRow.RefundedAmount, amount))
	if err != nil && !errors.Is(err, gateway.ErrRefundDuplicate) {
		return nil, fmt.Errorf("gateway refund: %w", err)
	}
	_ = s.payments.AddRefundedAmount(ctx, s.db, txRow.ID, amount)
	newStatus := "paid"
	if txRow.RefundedAmount+amount >= txRow.GrossAmount {
		newStatus = "refunded"
	}
	_ = s.payments.MarkStatus(ctx, s.db, txRow.ID, newStatus, nil)
	txRow.RefundedAmount += amount
	txRow.Status = newStatus
	return txRow, nil
}

// SimulateSettle mensimulasikan settlement untuk transaksi test gateway.
// HANYA untuk development (PAYMENT_PROVIDER=test) — melewati logic settle
// yang sama dengan webhook asli: PayBooking + poin + idempotency.
func (s *PaymentService) SimulateSettle(ctx context.Context, orderID string) error {
	txRow, err := s.payments.GetByOrderID(ctx, orderID)
	if err != nil {
		return err
	}
	if txRow == nil {
		return ErrNotFound
	}
	if txRow.Status == "paid" || txRow.Status == "refunded" {
		return nil // sudah settle — idempotent
	}
	return s.settle(ctx, txRow, nil)
}

// HandleNotification memproses webhook payment gateway.
// Idempotent: notifikasi duplikat tidak dobel-mark paid / dobel poin.
func (s *PaymentService) HandleNotification(ctx context.Context, n *gateway.Notification) error {
	if s.verifier == nil && s.statusAPI == nil {
		return errors.New("webhook tidak didukung provider aktif")
	}
	txRow, err := s.payments.GetByOrderID(ctx, n.OrderID)
	if err != nil {
		return err
	}
	if txRow == nil {
		return ErrNotFound
	}

	verified := false
	if s.verifier != nil && s.verifier.VerifySignature(n) {
		verified = true
	}
	if !verified && s.statusAPI != nil {
		// Fallback 1: Get Status API Core — metode resmi alternatif
		// Midtrans. CATATAN: selalu 404 untuk transaksi Snap, jadi
		// error di sini bukan akhir — lanjut ke cek Snap di bawah.
		ok, err := s.statusAPI.VerifyNotification(ctx, n)
		if err != nil {
			log.Printf("payment notify %s: core status check error: %v", n.OrderID, err)
		} else {
			verified = ok
		}
	}
	if !verified && s.snapVerifier != nil && txRow.PaymentURL != nil {
		// Fallback 2: Snap Status API — SATU-SATUNYA cara verifikasi
		// transaksi yang dibuat via Snap (Core API selalu 404 untuknya).
		ok, err := s.snapVerifier.VerifySnapStatus(ctx, *txRow.PaymentURL, n)
		if err != nil {
			log.Printf("payment notify %s: snap status check error: %v", n.OrderID, err)
		} else {
			verified = ok
		}
	}
	if !verified {
		return errors.New("signature webhook tidak valid")
	}

	if txRow.Status == "paid" {
		return nil // sudah diproses — abaikan duplikat
	}

	// Anti-tamper: gross_amount WAJIB valid dan cocok dengan tagihan server.
	// Notifikasi tanpa nominal (kosong/tidak parseable) ditolak — jangan
	// pernah settle berdasarkan status saja.
	gross, err := strconv.ParseFloat(n.GrossAmount, 64)
	if err != nil || int(gross) != txRow.GrossAmount {
		return errors.New("gross_amount tidak valid atau tidak cocok")
	}

	var channelID *string
	if n.TransactionID != "" {
		channelID = &n.TransactionID
	}

	switch n.TransactionStatus {
	case "settlement":
		return s.settle(ctx, txRow, channelID)
	case "capture":
		if n.FraudStatus == "accept" {
			return s.settle(ctx, txRow, channelID)
		}
		return s.payments.MarkStatus(ctx, s.db, txRow.ID, "pending", channelID)
	case "pending":
		return s.payments.MarkStatus(ctx, s.db, txRow.ID, "pending", channelID)
	case "deny", "cancel":
		if txRow.AdjustmentID != nil && s.adjustSvc != nil {
			s.adjustSvc.FailCharge(ctx, *txRow.AdjustmentID)
		}
		return s.payments.MarkStatus(ctx, s.db, txRow.ID, "failed", channelID)
	case "expire":
		if txRow.AdjustmentID != nil && s.adjustSvc != nil {
			s.adjustSvc.FailCharge(ctx, *txRow.AdjustmentID)
		}
		return s.payments.MarkStatus(ctx, s.db, txRow.ID, "expired", channelID)
	case "refund":
		return s.payments.MarkStatus(ctx, s.db, txRow.ID, "refunded", channelID)
	default:
		return nil // status tidak dikenal — abaikan agar gateway tidak retry-loop
	}
}

// settle menandai booking paid (idempotent) + transaksi paid.
// Charge dengan adjustment_id → settle perubahan tiket (reschedule/
// upgrade), bukan booking biasa.
func (s *PaymentService) settle(ctx context.Context, txRow *domain.PaymentTransaction, channelID *string) error {
	if txRow.AdjustmentID != nil && s.adjustSvc != nil {
		return s.adjustSvc.SettleAdjustmentCharge(ctx, txRow, channelID)
	}
	paid, err := s.bookingSvc.PayBooking(ctx, txRow.UserID, txRow.BookingID)
	if err != nil {
		if errors.Is(err, ErrInvalidState) {
			b, gerr := s.bookings.GetByID(ctx, txRow.BookingID, txRow.UserID)
			if gerr != nil {
				return gerr
			}
			if b != nil {
				switch b.Status {
				case domain.BookingPaid:
					return s.payments.MarkStatus(ctx, s.db, txRow.ID, "paid", channelID)
				case domain.BookingExpired:
					// Uang masuk setelah tiket kedaluwarsa — coba revive.
					if revived, rerr := s.bookingSvc.SettleLatePaid(ctx, txRow.UserID, txRow.BookingID); rerr == nil {
						s.notifyPaid(txRow.UserID, revived)
						return s.payments.MarkStatus(ctx, s.db, txRow.ID, "paid", channelID)
					} else if errors.Is(rerr, ErrSoldOut) || errors.Is(rerr, ErrInvalidClass) {
						if err := s.payments.MarkStatus(ctx, s.db, txRow.ID, "paid", channelID); err != nil {
							return err
						}
						s.tryRefund(ctx, txRow, "kursi tidak tersedia — tiket expired")
						return nil
					} else {
						return rerr
					}
				default:
					// cancelled/dll — uang masuk tapi tiket batal: auto-refund.
					if err := s.payments.MarkStatus(ctx, s.db, txRow.ID, "paid", channelID); err != nil {
						return err
					}
					s.tryRefund(ctx, txRow, fmt.Sprintf("booking %s", b.Status))
					return nil
				}
			}
		}
		return err
	}
	s.notifyPaid(txRow.UserID, paid)
	return s.payments.MarkStatus(ctx, s.db, txRow.ID, "paid", channelID)
}

// notifyPaid mengirim push "tiket lunas" — no-op jika notifier nil/nonaktif.
func (s *PaymentService) notifyPaid(userID string, b *domain.Booking) {
	if s.notifier == nil || b == nil {
		return
	}
	s.notifier.SendToUser(userID, "Tiket Berhasil Dibayar",
		fmt.Sprintf("Tiket %s (%s) telah lunas. Selamat perjalanan!", b.Code, b.Class),
		map[string]string{"type": "booking_paid", "booking_id": b.ID})
}

// notifyRefund memberi tahu user soal hasil refund. refunded=true → dana
// sudah dikembalikan; false → refund diproses manual oleh admin.
func (s *PaymentService) notifyRefund(txRow *domain.PaymentTransaction, refunded bool) {
	if s.notifier == nil {
		return
	}
	code := txRow.BookingID
	if b, err := s.bookings.GetByID(context.Background(), txRow.BookingID, txRow.UserID); err == nil && b != nil {
		code = b.Code
	}
	if refunded {
		s.notifier.SendToUser(txRow.UserID, "Refund Diproses",
			fmt.Sprintf("Refund untuk tiket %s sedang diproses. Dana kembali dalam 1-3 hari kerja.", code),
			map[string]string{"type": "refund", "booking_id": txRow.BookingID})
	} else {
		s.notifier.SendToUser(txRow.UserID, "Refund Diproses Manual",
			fmt.Sprintf("Refund tiket %s diproses manual oleh admin dan akan segera dikembalikan.", code),
			map[string]string{"type": "refund_manual", "booking_id": txRow.BookingID})
	}
}

// refundKey deterministik per logical refund: refunded_amount hanya
// bertambah setelah refund sukses dan amount membedakan partial refund
// bernominal sama. Retry atas refund yang sama memakai key sama —
// provider dedupe (ErrRefundDuplicate → disinkronkan sebagai sukses).
func refundKey(orderID string, refundedAmount, amount int) string {
	return fmt.Sprintf("%s-r%d-%d", orderID, refundedAmount, amount)
}

// tryRefund mengembalikan dana ke sumber pembayaran via gateway.
// Sukses → status 'refunded'. Gagal/tidak support (mis. VA tertentu) →
// status 'refund_required' + log untuk ditangani manual admin.
// Tidak pernah me-return error — webhook harus tetap 200 agar gateway
// tidak retry-loop; status transaksi sudah 'paid' sebelum dipanggil.
func (s *PaymentService) tryRefund(ctx context.Context, txRow *domain.PaymentTransaction, reason string) {
	if s.refunder == nil {
		log.Printf("payment %s booking %s: refund REQUIRED (gateway tidak support refund API)", txRow.OrderID, txRow.BookingID)
		_ = s.payments.MarkRefundRequired(ctx, s.db, txRow.ID, txRow.GrossAmount)
		s.notifyRefund(txRow, false)
		return
	}
	err := s.refunder.RefundTransaction(ctx, txRow.OrderID, txRow.GrossAmount, reason, refundKey(txRow.OrderID, txRow.RefundedAmount, txRow.GrossAmount))
	switch {
	case err == nil:
	case errors.Is(err, gateway.ErrRefundDuplicate):
		// Key sama = refund ini sudah tercatat di gateway sebelumnya
		// (mis. response putus sebelum DB ter-update) → sinkron, bukan gagal.
		log.Printf("payment %s booking %s: refund_key duplikat — gateway sudah refund, sinkron DB", txRow.OrderID, txRow.BookingID)
	default:
		log.Printf("payment %s booking %s: auto-refund GAGAL (%v) — REFUND REQUIRED manual", txRow.OrderID, txRow.BookingID, err)
		_ = s.payments.MarkRefundRequired(ctx, s.db, txRow.ID, txRow.GrossAmount)
		s.notifyRefund(txRow, false)
		return
	}
	s.notifyRefund(txRow, true)
	log.Printf("payment %s booking %s: auto-refund SUKSES (%s)", txRow.OrderID, txRow.BookingID, reason)
	_ = s.payments.AddRefundedAmount(ctx, s.db, txRow.ID, txRow.GrossAmount)
	_ = s.payments.MarkStatus(ctx, s.db, txRow.ID, "refunded", nil)
}

// CheckBookingPayment melakukan rekonsiliasi manual: mengecek status Snap
// transaksi pending terbaru milik booking dan men-settle-nya bila sudah
// dibayar di gateway. Jaring pengaman bila webhook belum sampai/gagal
// diverifikasi — dipanggil app saat user kembali dari halaman pembayaran.
// Selalu mengembalikan state booking terbaru; tidak error untuk kasus
// "belum dibayar" (itu kondisi normal).
func (s *PaymentService) CheckBookingPayment(ctx context.Context, userID, bookingID string) (*domain.Booking, error) {
	b, err := s.bookings.GetByID(ctx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	// Hanya booking held yang masih bisa disettle.
	if b.Status != domain.BookingHeld {
		return b, nil
	}
	if s.snapVerifier == nil {
		return b, nil
	}
	txRow, err := s.payments.GetLatestPendingByBooking(ctx, bookingID)
	if err != nil || txRow == nil || txRow.PaymentURL == nil {
		return b, err
	}
	// Throttle: app poll tiap 5dtk — jangan pukul Snap Status API lebih
	// sering dari interval minimum per booking.
	s.checkMu.Lock()
	if last, ok := s.lastCheck[bookingID]; ok && time.Since(last) < checkPaymentMinInterval {
		s.checkMu.Unlock()
		return b, nil
	}
	s.lastCheck[bookingID] = time.Now()
	// Housekeeping kecil: map tidak boleh tumbuh tanpa batas.
	if len(s.lastCheck) > 1000 {
		for k, t := range s.lastCheck {
			if time.Since(t) > 10*time.Minute {
				delete(s.lastCheck, k)
			}
		}
	}
	s.checkMu.Unlock()
	st, err := s.snapVerifier.GetSnapStatus(ctx, *txRow.PaymentURL)
	if err != nil {
		// Gateway tidak terjangkau / token expired — abaikan, kembalikan
		// state apa adanya; webhook tetap jalur utama.
		log.Printf("check-payment booking %s tx %s: snap status error: %v", bookingID, txRow.OrderID, err)
		return b, nil
	}
	settled := st.TransactionStatus == "settlement" ||
		(st.TransactionStatus == "capture" && st.FraudStatus == "accept")
	if !settled {
		return b, nil
	}
	// Settled di gateway → lempar ke pipeline webhook biasa (idempotent,
	// termasuk gross_amount check & branch adjustment charge).
	if err := s.HandleNotification(ctx, st); err != nil {
		log.Printf("check-payment booking %s tx %s: settle gagal: %v", bookingID, txRow.OrderID, err)
	}
	return s.bookings.GetByID(ctx, bookingID, userID)
}
