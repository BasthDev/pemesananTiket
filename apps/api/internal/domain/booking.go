package domain

import (
	"encoding/json"
	"time"
)

type BookingStatus string

const (
	BookingHeld      BookingStatus = "held"
	BookingPaid      BookingStatus = "paid"
	BookingCancelled BookingStatus = "cancelled"
	BookingExpired   BookingStatus = "expired"
	BookingRefunded  BookingStatus = "refunded"
)

type Passenger struct {
	Title       string `json:"title"`
	Name        string `json:"name"`
	Nationality string `json:"nationality"`
	Passport    string `json:"passport,omitempty"`
}

type Booking struct {
	ID                  string        `json:"id"`
	Code                string        `json:"code"`
	UserID              string        `json:"user_id"`
	SailingID           string        `json:"sailing_id"`
	RouteID             string        `json:"route_id"`
	TripType            string        `json:"trip_type"`
	Class               string        `json:"class"`
	Passengers          []Passenger   `json:"passengers"`
	Qty                 int           `json:"qty"`
	DepartureDate       string        `json:"departure_date"`
	ReturnSailingID     *string       `json:"return_sailing_id"`
	ReturnDepartureDate *string       `json:"return_departure_date"`
	UnitPrice           int           `json:"unit_price"`
	TotalPrice          int           `json:"total_price"`
	PointsUsed          int           `json:"points_used"`
	RedemptionID        *string       `json:"redemption_id"`
	Status              BookingStatus `json:"status"`
	PaymentExpiresAt    time.Time     `json:"payment_expires_at"`
	PaidAt              *time.Time    `json:"paid_at"`
	OutboundScannedAt   *time.Time    `json:"outbound_scanned_at"`
	ReturnScannedAt     *time.Time    `json:"return_scanned_at"`
	// Ringkasan perubahan tiket (diisi service, bukan kolom DB) — untuk
	// badge "pernah diubah" di app & laporan admin.
	ChangeCount    int        `json:"change_count"`
	LastChangeType string     `json:"last_change_type,omitempty"`
	LastChangeAt   *time.Time `json:"last_change_at,omitempty"`
	CreatedAt           time.Time     `json:"created_at"`
	UpdatedAt           time.Time     `json:"updated_at"`
}

type HoldBookingInput struct {
	SailingID     string      `json:"sailing_id"`
	DepartureDate string      `json:"departure_date"` // YYYY-MM-DD
	TripType      string      `json:"trip_type"`      // oneway | roundtrip
	Class         string      `json:"class"`
	Passengers    []Passenger `json:"passengers"`
	// Qty opsional: bila dikirim harus integer > 0 dan sama dengan
	// len(passengers). Server selalu menurunkan qty dari passengers.
	Qty           *int        `json:"qty"`
	RedemptionID  *string     `json:"redemption_id"`
	// Return leg (roundtrip only). Both must be set together.
	ReturnSailingID     *string `json:"return_sailing_id"`
	ReturnDepartureDate *string `json:"return_departure_date"`
}

// PaymentTransaction mencatat satu attempt pembayaran via gateway.
// order_id = id transaksi ini (uuid), unik per attempt — aman untuk retry.
type PaymentTransaction struct {
	ID              string          `json:"id"`
	BookingID       string          `json:"booking_id"`
	UserID          string          `json:"user_id"`
	OrderID         string          `json:"order_id"`
	Method          string          `json:"method"`
	ChannelOrderID  *string         `json:"channel_order_id"`
	GrossAmount     int             `json:"gross_amount"`
	FeeAmount       int             `json:"fee_amount"`
	Status          string          `json:"status"` // pending|paid|failed|expired|refunded|refund_required
	PaymentURL      *string         `json:"payment_url"`
	AdjustmentID    *string         `json:"adjustment_id,omitempty"` // charge selisih adjustment
	RefundedAmount  int             `json:"refunded_amount"`
	// RefundPendingAmount: nominal yang sedang diupayakan saat status
	// 'refund_required' — retry wajib memakai nominal ini (bukan sisa
	// refundable) supaya refund_key identik dengan percobaan awal.
	RefundPendingAmount *int          `json:"refund_pending_amount,omitempty"`
	GatewayResponse json.RawMessage `json:"gateway_response"`
	PaidAt          *time.Time      `json:"paid_at"`
	CreatedAt       time.Time       `json:"created_at"`
	UpdatedAt       time.Time       `json:"updated_at"`
}

func ParsePassengers(raw json.RawMessage) ([]Passenger, error) {
	out := []Passenger{}
	if len(raw) == 0 {
		return out, nil
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return out, nil
}
