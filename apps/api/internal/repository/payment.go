package repository

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
)

type PaymentRepository struct {
	db *pgxpool.Pool
}

func NewPaymentRepository(db *pgxpool.Pool) *PaymentRepository {
	return &PaymentRepository{db: db}
}

const payTxCols = `id, booking_id, user_id, order_id, method, channel_order_id,
	gross_amount, fee_amount, status, payment_url, gateway_response,
	adjustment_id, refunded_amount, refund_pending_amount, paid_at, created_at, updated_at`

func scanPayTx(row pgx.Row) (*domain.PaymentTransaction, error) {
	var t domain.PaymentTransaction
	err := row.Scan(&t.ID, &t.BookingID, &t.UserID, &t.OrderID, &t.Method,
		&t.ChannelOrderID, &t.GrossAmount, &t.FeeAmount, &t.Status,
		&t.PaymentURL, &t.GatewayResponse, &t.AdjustmentID, &t.RefundedAmount,
		&t.RefundPendingAmount, &t.PaidAt, &t.CreatedAt, &t.UpdatedAt)
	return &t, err
}

// Create insert payment transaction baru (attempt charge). order_id harus unik.
func (r *PaymentRepository) Create(ctx context.Context, q DBTX, t *domain.PaymentTransaction) (*domain.PaymentTransaction, error) {
	return scanPayTx(q.QueryRow(ctx, `
		INSERT INTO public.payment_transactions
			(booking_id, user_id, order_id, method, gross_amount, fee_amount, status, gateway_response, adjustment_id)
		VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,$8)
		RETURNING `+payTxCols,
		t.BookingID, t.UserID, t.OrderID, t.Method, t.GrossAmount, t.FeeAmount,
		t.GatewayResponse, t.AdjustmentID))
}

// GetLatestPendingByBooking mengambil transaksi 'pending' terbaru milik
// booking. Dipakai untuk resume charge yang sudah dibuat — Snap URL yang
// sama dibuka ulang tanpa membuat order_id baru (idempotent dari sisi user).
func (r *PaymentRepository) GetLatestPendingByBooking(ctx context.Context, bookingID string) (*domain.PaymentTransaction, error) {
	return r.GetLatestPendingByBookingTx(ctx, r.db, bookingID)
}

// GetLatestPendingByBookingTx sama seperti di atas tapi bisa dipakai di
// dalam transaksi (row-lock booking menjamin check+insert atomik).
func (r *PaymentRepository) GetLatestPendingByBookingTx(ctx context.Context, q DBTX, bookingID string) (*domain.PaymentTransaction, error) {
	t, err := scanPayTx(q.QueryRow(ctx, `
		SELECT `+payTxCols+` FROM public.payment_transactions
		WHERE booking_id = $1 AND status = 'pending'
		ORDER BY created_at DESC LIMIT 1
	`, bookingID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return t, nil
}

// ListPaidByBooking mengambil semua transaksi 'paid' milik booking —
// dipakai refund untuk mengembalikan seluruh dana yang masuk.
func (r *PaymentRepository) ListPaidByBooking(ctx context.Context, q DBTX, bookingID string) ([]domain.PaymentTransaction, error) {
	rows, err := q.Query(ctx, `
		SELECT `+payTxCols+` FROM public.payment_transactions
		WHERE booking_id = $1 AND status = 'paid'
		ORDER BY created_at ASC
	`, bookingID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []domain.PaymentTransaction{}
	for rows.Next() {
		var t domain.PaymentTransaction
		if err := rows.Scan(&t.ID, &t.BookingID, &t.UserID, &t.OrderID, &t.Method,
			&t.ChannelOrderID, &t.GrossAmount, &t.FeeAmount, &t.Status,
			&t.PaymentURL, &t.GatewayResponse, &t.AdjustmentID, &t.RefundedAmount,
			&t.RefundPendingAmount, &t.PaidAt, &t.CreatedAt, &t.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// AddRefundedAmount menambah akumulasi refund pada transaksi (partial refund).
func (r *PaymentRepository) AddRefundedAmount(ctx context.Context, q DBTX, id string, amount int) error {
	_, err := q.Exec(ctx, `
		UPDATE public.payment_transactions
		SET refunded_amount = refunded_amount + $2, updated_at = NOW()
		WHERE id = $1
	`, id, amount)
	return err
}

// ExpirePendingByAdjustment menandai transaksi 'pending' milik adjustment
// sebagai 'expired' — dipakai saat membuat charge selisih baru.
func (r *PaymentRepository) ExpirePendingByAdjustment(ctx context.Context, q DBTX, adjustmentID string) error {
	_, err := q.Exec(ctx, `
		UPDATE public.payment_transactions
		SET status = 'expired', updated_at = NOW()
		WHERE adjustment_id = $1 AND status = 'pending'
	`, adjustmentID)
	return err
}

// GetLatestPendingByAdjustment mengambil charge pending terbaru milik
// adjustment — untuk resume pembayaran selisih.
func (r *PaymentRepository) GetLatestPendingByAdjustment(ctx context.Context, adjustmentID string) (*domain.PaymentTransaction, error) {
	t, err := scanPayTx(r.db.QueryRow(ctx, `
		SELECT `+payTxCols+` FROM public.payment_transactions
		WHERE adjustment_id = $1 AND status = 'pending'
		ORDER BY created_at DESC LIMIT 1
	`, adjustmentID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return t, nil
}

// GetByOrderID dipakai webhook untuk lookup transaksi dari order_id gateway.
func (r *PaymentRepository) GetByOrderID(ctx context.Context, orderID string) (*domain.PaymentTransaction, error) {
	t, err := scanPayTx(r.db.QueryRow(ctx, `
		SELECT `+payTxCols+` FROM public.payment_transactions WHERE order_id = $1
	`, orderID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return t, nil
}

// AttachResult menyimpan redirect URL + response gateway setelah charge dibuat.
func (r *PaymentRepository) AttachResult(ctx context.Context, q DBTX, id string, paymentURL *string, raw []byte) error {
	_, err := q.Exec(ctx, `
		UPDATE public.payment_transactions
		SET payment_url = $2, gateway_response = $3, updated_at = NOW()
		WHERE id = $1
	`, id, paymentURL, raw)
	return err
}

// ExpirePendingByBooking menandai semua transaksi 'pending' milik booking
// sebagai 'expired'. Dipanggil sebelum membuat charge baru supaya maksimal
// ada SATU tagihan aktif per booking — mencegah user membayar dua VA
// untuk tiket yang sama.
func (r *PaymentRepository) ExpirePendingByBooking(ctx context.Context, q DBTX, bookingID string) error {
	_, err := q.Exec(ctx, `
		UPDATE public.payment_transactions
		SET status = 'expired', updated_at = NOW()
		WHERE booking_id = $1 AND status = 'pending'
	`, bookingID)
	return err
}

// RefundQueueItem adalah transaksi yang butuh tindakan admin (mis.
// status 'refund_required') lengkap dengan kode booking untuk konteks.
type RefundQueueItem struct {
	Tx          domain.PaymentTransaction
	BookingCode string
}

// ListRefundQueue mengambil transaksi dengan status tertentu (default
// 'refund_required') untuk antrian kerja admin, terurut terlama dulu.
func (r *PaymentRepository) ListRefundQueue(ctx context.Context, status string, limit int) ([]RefundQueueItem, error) {
	if status == "" {
		status = "refund_required"
	}
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	rows, err := r.db.Query(ctx, `
		SELECT t.id, t.booking_id, t.user_id, t.order_id, t.method, t.channel_order_id,
			t.gross_amount, t.fee_amount, t.status, t.payment_url, t.gateway_response,
			t.adjustment_id, t.refunded_amount, t.refund_pending_amount, t.paid_at, t.created_at, t.updated_at,
			COALESCE(b.code, '')
		FROM public.payment_transactions t
		LEFT JOIN public.bookings b ON b.id = t.booking_id
		WHERE t.status = $1
		ORDER BY t.updated_at ASC
		LIMIT $2
	`, status, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []RefundQueueItem{}
	for rows.Next() {
		var it RefundQueueItem
		t := &it.Tx
		if err := rows.Scan(&t.ID, &t.BookingID, &t.UserID, &t.OrderID, &t.Method,
			&t.ChannelOrderID, &t.GrossAmount, &t.FeeAmount, &t.Status,
			&t.PaymentURL, &t.GatewayResponse, &t.AdjustmentID, &t.RefundedAmount,
			&t.RefundPendingAmount, &t.PaidAt, &t.CreatedAt, &t.UpdatedAt, &it.BookingCode); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// MarkRefundRequired menandai transaksi butuh refund manual DAN menyimpan
// nominal yang sedang diupayakan — retry wajib memakai nominal ini agar
// refund_key identik dengan percobaan awal (dedupe provider terjamin).
func (r *PaymentRepository) MarkRefundRequired(ctx context.Context, q DBTX, id string, amount int) error {
	_, err := q.Exec(ctx, `
		UPDATE public.payment_transactions
		SET status = 'refund_required', refund_pending_amount = $2, updated_at = NOW()
		WHERE id = $1
	`, id, amount)
	return err
}

// MarkStatus transisi status transaksi (paid/failed/expired/refunded).
// refund_pending_amount dibersihkan saat status keluar dari
// 'refund_required' — intent refund sudah terselesaikan.
func (r *PaymentRepository) MarkStatus(ctx context.Context, q DBTX, id, status string, channelOrderID *string) error {
	_, err := q.Exec(ctx, `
		UPDATE public.payment_transactions
		SET status = $2,
		    channel_order_id = COALESCE($3, channel_order_id),
		    paid_at = CASE WHEN $2 = 'paid' THEN NOW() ELSE paid_at END,
		    refund_pending_amount = CASE WHEN $2 = 'refund_required' THEN refund_pending_amount ELSE NULL END,
		    updated_at = NOW()
		WHERE id = $1
	`, id, status, channelOrderID)
	return err
}
