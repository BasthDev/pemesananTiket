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
	paid_at, created_at, updated_at`

func scanPayTx(row pgx.Row) (*domain.PaymentTransaction, error) {
	var t domain.PaymentTransaction
	err := row.Scan(&t.ID, &t.BookingID, &t.UserID, &t.OrderID, &t.Method,
		&t.ChannelOrderID, &t.GrossAmount, &t.FeeAmount, &t.Status,
		&t.PaymentURL, &t.GatewayResponse, &t.PaidAt, &t.CreatedAt, &t.UpdatedAt)
	return &t, err
}

// Create insert payment transaction baru (attempt charge). order_id harus unik.
func (r *PaymentRepository) Create(ctx context.Context, q DBTX, t *domain.PaymentTransaction) (*domain.PaymentTransaction, error) {
	return scanPayTx(q.QueryRow(ctx, `
		INSERT INTO public.payment_transactions
			(booking_id, user_id, order_id, method, gross_amount, fee_amount, status, gateway_response)
		VALUES ($1,$2,$3,$4,$5,$6,'pending',$7)
		RETURNING `+payTxCols,
		t.BookingID, t.UserID, t.OrderID, t.Method, t.GrossAmount, t.FeeAmount,
		t.GatewayResponse))
}

// GetLatestPendingByBooking mengambil transaksi 'pending' terbaru milik
// booking. Dipakai untuk resume charge yang sudah dibuat — Snap URL yang
// sama dibuka ulang tanpa membuat order_id baru (idempotent dari sisi user).
func (r *PaymentRepository) GetLatestPendingByBooking(ctx context.Context, bookingID string) (*domain.PaymentTransaction, error) {
	t, err := scanPayTx(r.db.QueryRow(ctx, `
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

// MarkStatus transisi status transaksi (paid/failed/expired/refunded).
func (r *PaymentRepository) MarkStatus(ctx context.Context, q DBTX, id, status string, channelOrderID *string) error {
	_, err := q.Exec(ctx, `
		UPDATE public.payment_transactions
		SET status = $2,
		    channel_order_id = COALESCE($3, channel_order_id),
		    paid_at = CASE WHEN $2 = 'paid' THEN NOW() ELSE paid_at END,
		    updated_at = NOW()
		WHERE id = $1
	`, id, status, channelOrderID)
	return err
}
