package domain

import "time"

// AdjustmentType adalah jenis perubahan pada tiket berstatus 'paid'.
type AdjustmentType string

const (
	AdjustmentRefund     AdjustmentType = "refund"
	AdjustmentReschedule AdjustmentType = "reschedule"
	AdjustmentUpgrade    AdjustmentType = "upgrade" // ganti kelas (naik/turun)
)

// AdjustmentStatus lifecycle satu permintaan perubahan.
type AdjustmentStatus string

const (
	AdjPending         AdjustmentStatus = "pending"
	AdjAwaitingPayment AdjustmentStatus = "awaiting_payment"
	AdjProcessing      AdjustmentStatus = "processing"
	AdjCompleted       AdjustmentStatus = "completed"
	AdjFailed          AdjustmentStatus = "failed"
	AdjRefundRequired  AdjustmentStatus = "refund_required"
	AdjCancelled       AdjustmentStatus = "cancelled" // user batal sebelum bayar selisih
)

// BookingAdjustment mencatat satu permintaan refund/reschedule/upgrade.
// new_* diisi untuk reschedule/upgrade; difference = new_total - total lama
// (positif → user bayar selisih, negatif → user menerima refund selisih).
type BookingAdjustment struct {
	ID                     string           `json:"id"`
	BookingID              string           `json:"booking_id"`
	UserID                 string           `json:"user_id"`
	Type                   AdjustmentType   `json:"type"`
	Status                 AdjustmentStatus `json:"status"`
	RefundAmount           *int             `json:"refund_amount"`
	NewSailingID           *string          `json:"new_sailing_id"`
	NewDepartureDate       *string          `json:"new_departure_date"`
	NewReturnSailingID     *string          `json:"new_return_sailing_id"`
	NewReturnDepartureDate *string          `json:"new_return_departure_date"`
	NewClass               *string          `json:"new_class"`
	NewUnitPrice           *int             `json:"new_unit_price"`
	NewTotalPrice          *int             `json:"new_total_price"`
	Difference             int              `json:"difference"`
	ChargePaymentID        *string          `json:"charge_payment_id"`
	Note                   *string          `json:"note"`
	CreatedAt              time.Time        `json:"created_at"`
	CompletedAt            *time.Time       `json:"completed_at"`
}

// RescheduleInput adalah payload POST /bookings/{id}/reschedule.
// Untuk roundtrip, kedua leg baru wajib diisi.
type RescheduleInput struct {
	SailingID           string  `json:"sailing_id"`
	DepartureDate       string  `json:"departure_date"` // YYYY-MM-DD
	ReturnSailingID     *string `json:"return_sailing_id"`
	ReturnDepartureDate *string `json:"return_departure_date"`
	ReturnURL           string  `json:"return_url"`
}

// ClassChangeInput adalah payload POST /bookings/{id}/upgrade.
type ClassChangeInput struct {
	Class     string `json:"class"`
	ReturnURL string `json:"return_url"`
}
