package service

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"nyx-project/api/internal/domain"
)

// Kode booking: "NYX-" + 6 karakter dari alfabet tanpa karakter ambigu
// (tanpa 0/O, 1/I/L) → ~887 juta kombinasi, mudah dibaca petugas.
const bookingCodeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

// checkinGrace: tiket masih bisa discan sampai jam keberangkatan + toleransi
// delay kapal (delay grup/asik bisa 1-2 jam). 2 jam menutup kasus delay
// tipikal tanpa membuka window terlalu lama.
const checkinGrace = 2 * time.Hour

func newBookingCode() (string, error) {
	buf := make([]byte, 6)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	var sb strings.Builder
	sb.WriteString("NYX-")
	for _, b := range buf {
		sb.WriteByte(bookingCodeAlphabet[int(b)%len(bookingCodeAlphabet)])
	}
	return sb.String(), nil
}

// ScanLeg adalah kaki perjalanan yang discan: "outbound" | "return".
type ScanResult struct {
	OK          bool               `json:"ok"`
	Reason      string             `json:"reason"` // ok|preview|already_used|expired|not_yet_valid|not_paid|not_found|invalid_leg
	Message     string             `json:"message"`
	Leg         string             `json:"leg,omitempty"`
	Code        string             `json:"code,omitempty"`
	RouteFrom   string             `json:"route_from,omitempty"`
	RouteTo     string             `json:"route_to,omitempty"`
	Carrier     string             `json:"carrier,omitempty"`
	Class       string             `json:"class,omitempty"`
	Qty         int                `json:"qty,omitempty"`
	Departure   string             `json:"departure,omitempty"` // "YYYY-MM-DD HH:MM"
	Arrive      string             `json:"arrive,omitempty"`
	ExpiresAt   *time.Time         `json:"expires_at,omitempty"`
	ValidFrom   *time.Time         `json:"valid_from,omitempty"`
	ScannedAt   *time.Time         `json:"scanned_at,omitempty"`
	Preview     bool               `json:"preview,omitempty"`
	Passengers  []domain.Passenger `json:"passengers,omitempty"`
	BookingID   string             `json:"booking_id,omitempty"`
	TripType    string             `json:"trip_type,omitempty"`
	BookingCode string             `json:"booking_code,omitempty"`
}

// ScanTicket memproses payload QR e-tiket. Format yang didukung:
//   - "NYX-XXXXXX"            → oneway / leg outbound
//   - "NYX-XXXXXX-OUT"        → leg outbound eksplisit
//   - "NYX-XXXXXX-RET"        → leg return
//   - "<uuid>" / "<uuid>:outbound|:return" → kompatibel tiket lama
//
// dryRun=true menjalankan semua validasi tapi TIDAK men-stamp scanned_at —
// dipakai admin untuk preview data tiket sebelum menekan "Aktifkan".
func (s *BookingService) ScanTicket(ctx context.Context, raw string, dryRun bool) (*ScanResult, error) {
	code, leg, err := parseTicketPayload(raw)
	if err != nil {
		return nil, err
	}

	var b *domain.Booking
	if strings.Contains(code, "-") && len(code) > 20 {
		// UUID fallback (tiket lama memakai booking.id sebagai QR)
		b, err = s.bookings.GetByIDAny(ctx, code)
	} else {
		b, err = s.bookings.GetByCode(ctx, code)
	}
	if errors.Is(err, pgx.ErrNoRows) || (err != nil && strings.Contains(err.Error(), "no rows")) {
		return &ScanResult{OK: false, Reason: "not_found", Message: "Tiket tidak ditemukan — periksa kembali QR"}, nil
	}
	if err != nil {
		return nil, err
	}

	res := &ScanResult{BookingID: b.ID, Code: b.Code, TripType: b.TripType, BookingCode: b.Code}

	if b.Status != domain.BookingPaid {
		res.Reason = "not_paid"
		res.Message = fmt.Sprintf("Tiket tidak aktif (status: %s)", b.Status)
		return res, nil
	}

	// Tentukan leg yang discan.
	sailingID, depDateStr := b.SailingID, b.DepartureDate
	if leg == "" || leg == "outbound" {
		leg = "outbound"
	} else if leg == "return" {
		if b.ReturnSailingID == nil || b.ReturnDepartureDate == nil {
			res.Reason = "invalid_leg"
			res.Message = "Tiket ini tidak punya leg pulang (oneway)"
			return res, nil
		}
		sailingID, depDateStr = *b.ReturnSailingID, *b.ReturnDepartureDate
	}
	res.Leg = leg

	// Sudah discan?
	scannedAt := b.OutboundScannedAt
	if leg == "return" {
		scannedAt = b.ReturnScannedAt
	}
	if scannedAt != nil {
		res.Reason = "already_used"
		res.Message = "Tiket leg ini SUDAH dipakai"
		res.ScannedAt = scannedAt
		return res, populateLeg(res, s, ctx, b, leg, sailingID, depDateStr)
	}

	// Window validasi leg: mulai tanggal keberangkatan (00:00 WIB) sampai
	// jam berangkat + grace. Outbound pakai tanggal pergi, return pakai
	// tanggal pulang — tiket besok tidak bisa diaktifkan hari ini.
	validFrom, expiry, err := s.legWindow(ctx, sailingID, depDateStr)
	if err != nil {
		return nil, err
	}
	res.ExpiresAt = &expiry
	res.ValidFrom = &validFrom
	now := time.Now()
	if now.Before(validFrom) {
		res.Reason = "not_yet_valid"
		res.Message = fmt.Sprintf("Tiket belum berlaku — aktifasi dibuka %s", validFrom.Format("2 Jan 2006 15:04"))
		return res, populateLeg(res, s, ctx, b, leg, sailingID, depDateStr)
	}
	if now.After(expiry) {
		res.Reason = "expired"
		res.Message = "Tiket leg ini SUDAH kadaluarsa (lewat jadwal keberangkatan)"
		return res, populateLeg(res, s, ctx, b, leg, sailingID, depDateStr)
	}

	// Preview (dry run): semua cek sudah lolos — kembalikan data tanpa
	// men-stamp. Admin menekan "Aktifkan" → panggil lagi tanpa dry_run.
	if dryRun {
		res.OK = true
		res.Reason = "preview"
		res.Preview = true
		res.Message = "Data tiket valid — konfirmasi untuk mengaktifkan"
		return res, populateLeg(res, s, ctx, b, leg, sailingID, depDateStr)
	}

	// Stamp atomik — kalau kalah race, anggap sudah dipakai.
	ok, err := s.bookings.MarkLegScanned(ctx, b.ID, leg)
	if err != nil {
		return nil, err
	}
	if !ok {
		res.Reason = "already_used"
		res.Message = "Tiket leg ini SUDAH dipakai"
		return res, populateLeg(res, s, ctx, b, leg, sailingID, depDateStr)
	}

	res.OK = true
	res.Reason = "ok"
	res.Message = fmt.Sprintf("Check-in BERHASIL — leg %s", legID(leg))
	return res, populateLeg(res, s, ctx, b, leg, sailingID, depDateStr)
}

func legID(leg string) string {
	if leg == "return" {
		return "PULANG"
	}
	return "PERGI"
}

// legWindow menghitung window validasi scan sebuah leg:
//   validFrom = tanggal keberangkatan 00:00 WIB (tanggal pergi utk outbound,
//   tanggal pulang utk return)
//   expiry    = jam berangkat + checkinGrace
func (s *BookingService) legWindow(ctx context.Context, sailingID, depDateStr string) (time.Time, time.Time, error) {
	sailing, err := s.trips.GetSailing(ctx, sailingID)
	if err != nil {
		return time.Time{}, time.Time{}, err
	}
	depDate, err := time.Parse("2006-01-02", depDateStr)
	if err != nil {
		return time.Time{}, time.Time{}, err
	}
	if len(sailing.DepartTime) < 5 {
		return time.Time{}, time.Time{}, ErrInvalidInput
	}
	tm, err := time.Parse("15:04", sailing.DepartTime[:5])
	if err != nil {
		return time.Time{}, time.Time{}, err
	}
	loc := jakartaLoc()
	start := time.Date(depDate.Year(), depDate.Month(), depDate.Day(), 0, 0, 0, 0, loc)
	dep := time.Date(depDate.Year(), depDate.Month(), depDate.Day(),
		tm.Hour(), tm.Minute(), 0, 0, loc)
	return start, dep.Add(checkinGrace), nil
}

// populateLeg mengisi detail rute/jadwal/penumpang untuk layar petugas.
func populateLeg(res *ScanResult, s *BookingService, ctx context.Context,
	b *domain.Booking, leg, sailingID, depDateStr string) error {

	sailing, err := s.trips.GetSailing(ctx, sailingID)
	if err != nil {
		return err
	}
	route, err := s.trips.GetRoute(ctx, sailing.RouteID)
	if err != nil {
		return err
	}
	res.Class = b.Class
	res.Qty = b.Qty
	res.Carrier = sailing.Carrier
	res.Departure = depDateStr + " " + sailing.DepartTime
	res.Arrive = sailing.ArriveTime
	res.Passengers = b.Passengers

	if leg == "return" {
		// Arah terbalik untuk leg pulang.
		res.RouteFrom, res.RouteTo = route.ToName, route.FromName
	} else {
		res.RouteFrom, res.RouteTo = route.FromName, route.ToName
	}
	return nil
}

// jakartaLoc mengembalikan zona waktu WIB untuk perhitungan expiry.
func jakartaLoc() *time.Location {
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		return time.FixedZone("WIB", 7*3600)
	}
	return loc
}

// parseTicketPayload memecah payload QR menjadi (code, leg).
func parseTicketPayload(raw string) (string, string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", "", ErrInvalidInput
	}
	upper := strings.ToUpper(raw)

	// Format lama: "<uuid>:outbound" / "<uuid>:return"
	if i := strings.LastIndex(upper, ":"); i > 0 {
		suffix := upper[i+1:]
		if suffix == "OUTBOUND" || suffix == "OUT" {
			return strings.TrimSpace(raw[:i]), "outbound", nil
		}
		if suffix == "RETURN" || suffix == "RET" {
			return strings.TrimSpace(raw[:i]), "return", nil
		}
	}

	// Format baru: NYX-XXXXXX[-OUT|-RET]
	if strings.HasPrefix(upper, "NYX-") {
		rest := upper[4:]
		// Leg suffix di akhir setelah dash terakhir
		if i := strings.LastIndex(rest, "-"); i > 0 {
			suf := rest[i+1:]
			if suf == "OUT" || suf == "RET" {
				leg := "outbound"
				if suf == "RET" {
					leg = "return"
				}
				return "NYX-" + rest[:i], leg, nil
			}
		}
		return upper, "", nil
	}

	// UUID polos (tanpa prefix) → anggap leg outbound.
	return upper, "", nil
}
