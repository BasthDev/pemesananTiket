package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/gateway"
	"nyx-project/api/internal/repository"
)

// changeCutoff: refund/reschedule/upgrade hanya boleh sebelum H-6
// dari jadwal keberangkatan (kaki pertama).
const changeCutoff = 6 * time.Hour

var (
	ErrAdjustmentOpen   = errors.New("masih ada perubahan tiket yang belum selesai")
	ErrChangeDeadline   = errors.New("perubahan tiket hanya bisa sebelum H-6 keberangkatan")
	ErrVoucherClassLock = errors.New("kelas tiket promo tidak dapat diubah")
)

type AdjustmentService struct {
	db          *pgxpool.Pool
	bookings    *repository.BookingRepository
	trips       *repository.TripRepository
	promos      *repository.PromotionRepository
	points      *repository.PointsRepository
	payments    *repository.PaymentRepository
	adjustments *repository.AdjustmentRepository
	bookingSvc  *BookingService
	gw          gateway.Gateway
	refunder    gateway.Refunder
	profiles    *repository.ProfileRepository
	notifier    *NotificationService
}

// SetNotifier memasang notification service (opsional — nil = nonaktif).
func (s *AdjustmentService) SetNotifier(n *NotificationService) { s.notifier = n }

// notifyChangeCompleted memberi tahu user perubahan tiket langsung selesai
// (tanpa menunggu pembayaran selisih).
func (s *AdjustmentService) notifyChangeCompleted(userID string, b *domain.Booking, typ domain.AdjustmentType) {
	if s.notifier == nil || b == nil {
		return
	}
	label := "Perubahan Tiket"
	if typ == domain.AdjustmentRefund {
		label = "Refund Tiket"
	}
	s.notifier.SendToUser(userID, label+" Selesai",
		fmt.Sprintf("Perubahan untuk tiket %s telah diproses.", b.Code),
		map[string]string{"type": "adjustment_completed", "booking_id": b.ID})
}

func NewAdjustmentService(
	db *pgxpool.Pool,
	bookings *repository.BookingRepository,
	trips *repository.TripRepository,
	promos *repository.PromotionRepository,
	points *repository.PointsRepository,
	payments *repository.PaymentRepository,
	adjustments *repository.AdjustmentRepository,
	bookingSvc *BookingService,
	gw gateway.Gateway,
	profiles *repository.ProfileRepository,
) *AdjustmentService {
	var refunder gateway.Refunder
	if gw != nil {
		if v, ok := gw.(gateway.Refunder); ok {
			refunder = v
		}
	}
	return &AdjustmentService{
		db: db, bookings: bookings, trips: trips, promos: promos,
		points: points, payments: payments, adjustments: adjustments,
		bookingSvc: bookingSvc, gw: gw, refunder: refunder, profiles: profiles,
	}
}

// customerName me-resolve nama pembayar untuk charge gateway: SELALU profil
// user login, fallback nama penumpang pertama, terakhir "NYX Customer".
// Selaras dengan PaymentService.CreateCharge.
func (s *AdjustmentService) customerName(ctx context.Context, userID string, b *domain.Booking) string {
	custName := "NYX Customer"
	if prof, err := s.profiles.GetByUserID(ctx, userID); err == nil && prof != nil && prof.FullName != "" {
		custName = prof.FullName
	}
	if custName == "NYX Customer" && len(b.Passengers) > 0 && b.Passengers[0].Name != "" {
		custName = b.Passengers[0].Name
	}
	return custName
}

// ---------- helpers ----------

// departureTime menggabungkan tanggal + jam berangkat sailing.
func departureTime(depDate, departTime string) (time.Time, error) {
	d, err := time.Parse("2006-01-02", depDate)
	if err != nil {
		return time.Time{}, err
	}
	hh, mm := 0, 0
	if len(departTime) >= 5 {
		if t, err := time.Parse("15:04", departTime[:5]); err == nil {
			hh, mm = t.Hour(), t.Minute()
		}
	}
	return time.Date(d.Year(), d.Month(), d.Day(), hh, mm, 0, 0, time.UTC), nil
}

// changeWindowOk memastikan sekarang masih sebelum H-6 keberangkatan.
func changeWindowOk(depDate, departTime string, now time.Time) bool {
	dep, err := departureTime(depDate, departTime)
	if err != nil {
		return false
	}
	return now.Before(dep.Add(-changeCutoff))
}

// sailingOperatesOn meniru validasi jadwal di HoldBooking: hari operasional
// + jam berangkat belum lewat bila tanggal = hari ini.
func sailingOperatesOn(sl *domain.Sailing, date time.Time, now time.Time) bool {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if len(sl.DaysOfWeek) > 0 {
		wd := int32(date.Weekday())
		ok := false
		for _, d := range sl.DaysOfWeek {
			if d == wd {
				ok = true
				break
			}
		}
		if !ok {
			return false
		}
	}
	if date.Equal(today) && len(sl.DepartTime) >= 5 {
		if dep, err := time.Parse("15:04", sl.DepartTime[:5]); err == nil {
			return dep.Hour()*60+dep.Minute() > now.Hour()*60+now.Minute()
		}
	}
	return true
}

func legTotal(sl *domain.Sailing, class string, qty int) (int, error) {
	if _, ok := sl.CapacityTotal[class]; !ok {
		if _, okCap := sl.Capacity[class]; !okCap {
			return 0, ErrInvalidClass
		}
	}
	unit := sl.Price
	if cp, ok := sl.ClassPrices[class]; ok && cp > 0 {
		unit = cp
	}
	return unit * qty, nil
}

// voucherDiscount menghitung ulang diskon voucher (snapshot redemption)
// terhadap gross baru — dipakai reschedule (kelas tidak berubah).
func voucherDiscount(gross int, red *domain.PromoRedemption, promo *domain.Promotion) int {
	benefit := red.BenefitType
	if benefit == "" {
		benefit = "free_ticket"
	}
	if benefit == "discount" {
		dt, dv := red.DiscountType, red.DiscountValue
		if dt == nil || dv == nil {
			dt, dv = promo.DiscountType, promo.DiscountValue
		}
		return applyBookingDiscount(gross, dt, dv)
	}
	return 0 // free_ticket → total 0
}

// changeContext menampung data bersama untuk plan & apply perubahan.
type changeContext struct {
	booking    *domain.Booking
	outSail    *domain.Sailing // sailing lama (kaki berangkat)
	retSail    *domain.Sailing // sailing lama (kaki pulang, boleh nil)
	redemption *domain.PromoRedemption
	promo      *domain.Promotion
}

// loadPaidChangeable memvalidasi booking bisa diubah: milik user, status
// 'paid', belum lewat H-6, tidak ada adjustment lain yang open.
// sailing lama di-lock FOR UPDATE bersama sailing baru oleh caller.
func (s *AdjustmentService) loadPaidChangeable(ctx context.Context, tx pgx.Tx, userID, bookingID string) (*domain.Booking, error) {
	b, err := s.bookings.GetByIDForUpdateTx(ctx, tx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	if b.Status != domain.BookingPaid {
		return nil, ErrInvalidState
	}
	open, err := s.adjustments.HasOpen(ctx, tx, bookingID)
	if err != nil {
		return nil, err
	}
	if open {
		return nil, ErrAdjustmentOpen
	}
	return b, nil
}

// lockSailingsSorted mengunci semua sailing terkait (lama + baru) dalam
// urutan id terurut — mencegah deadlock antar perubahan bersamaan.
func (s *AdjustmentService) lockSailingsSorted(ctx context.Context, tx pgx.Tx, ids []string) (map[string]*domain.Sailing, error) {
	uniq := uniqueSortedIDs(ids...)
	out := make(map[string]*domain.Sailing, len(uniq))
	for _, id := range uniq {
		sl, err := s.trips.GetSailingForUpdate(ctx, tx, id)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, ErrNotFound
			}
			return nil, err
		}
		out[id] = sl
	}
	return out, nil
}

func (s *AdjustmentService) loadChangeContext(ctx context.Context, tx pgx.Tx, b *domain.Booking, sailings map[string]*domain.Sailing) (*changeContext, error) {
	cc := &changeContext{booking: b, outSail: sailings[b.SailingID]}
	if b.ReturnSailingID != nil {
		cc.retSail = sailings[*b.ReturnSailingID]
	}
	if b.RedemptionID != nil {
		red, err := s.promos.GetRedemptionForUpdate(ctx, tx, *b.RedemptionID, b.UserID)
		if err != nil {
			return nil, err
		}
		if red != nil {
			cc.redemption = red
			if p, err := s.promos.GetByIDAny(ctx, red.PromoID); err == nil {
				cc.promo = p
			}
		}
	}
	return cc, nil
}

// ---------- quote (preview tanpa side effect) ----------

type QuoteResult struct {
	Type          string `json:"type"`
	NewTotalPrice int    `json:"new_total_price"`
	Difference    int    `json:"difference"` // + bayar, - refund
	RefundAmount  int    `json:"refund_amount,omitempty"`
}

// QuoteRefund menghitung total dana yang akan dikembalikan.
func (s *AdjustmentService) QuoteRefund(ctx context.Context, userID, bookingID string) (*QuoteResult, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	b, err := s.loadPaidChangeable(ctx, tx, userID, bookingID)
	if err != nil {
		return nil, err
	}
	outSail, err := s.trips.GetSailingForUpdate(ctx, tx, b.SailingID)
	if err != nil {
		return nil, err
	}
	if !changeWindowOk(b.DepartureDate, outSail.DepartTime, time.Now()) {
		return nil, ErrChangeDeadline
	}
	paidTxs, err := s.payments.ListPaidByBooking(ctx, tx, b.ID)
	if err != nil {
		return nil, err
	}
	refund := 0
	for _, t := range paidTxs {
		refund += t.GrossAmount - t.RefundedAmount
	}
	return &QuoteResult{Type: "refund", RefundAmount: refund, Difference: -refund}, nil
}

// QuoteReschedule menghitung total & selisih untuk rute baru (kelas sama).
func (s *AdjustmentService) QuoteReschedule(ctx context.Context, userID, bookingID string, in domain.RescheduleInput) (*QuoteResult, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	b, err := s.loadPaidChangeable(ctx, tx, userID, bookingID)
	if err != nil {
		return nil, err
	}
	plan, err := s.planReschedule(ctx, tx, b, in)
	if err != nil {
		return nil, err
	}
	return &QuoteResult{
		Type: "reschedule", NewTotalPrice: plan.newTotal,
		Difference: plan.newTotal - b.TotalPrice,
	}, nil
}

// QuoteClassChange menghitung total & selisih untuk kelas baru.
func (s *AdjustmentService) QuoteClassChange(ctx context.Context, userID, bookingID string, in domain.ClassChangeInput) (*QuoteResult, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	b, err := s.loadPaidChangeable(ctx, tx, userID, bookingID)
	if err != nil {
		return nil, err
	}
	plan, err := s.planClassChange(ctx, tx, b, in.Class)
	if err != nil {
		return nil, err
	}
	return &QuoteResult{
		Type: "upgrade", NewTotalPrice: plan.newTotal,
		Difference: plan.newTotal - b.TotalPrice,
	}, nil
}

// ---------- plan builders (shared quote & execute) ----------

type changePlan struct {
	newSailingID           *string
	newDepartureDate       *string
	newReturnSailingID     *string
	newReturnDepartureDate *string
	newClass               *string
	newUnitPrice           *int
	newTotal               int
}

// planReschedule memvalidasi input & menghitung harga baru. Sailing lama
// + baru di-lock sorted agar konsisten dengan jalur apply.
func (s *AdjustmentService) planReschedule(ctx context.Context, tx pgx.Tx, b *domain.Booking, in domain.RescheduleInput) (*changePlan, error) {
	if in.SailingID == "" || in.DepartureDate == "" {
		return nil, ErrInvalidInput
	}
	depDate, err := time.Parse("2006-01-02", in.DepartureDate)
	if err != nil {
		return nil, ErrInvalidInput
	}
	now := time.Now()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	if depDate.Before(today) {
		return nil, ErrInvalidInput
	}
	if (in.ReturnSailingID == nil) != (in.ReturnDepartureDate == nil) {
		return nil, ErrInvalidInput
	}
	var retDate time.Time
	if in.ReturnDepartureDate != nil {
		if b.TripType != "roundtrip" {
			return nil, ErrInvalidInput
		}
		retDate, err = time.Parse("2006-01-02", *in.ReturnDepartureDate)
		if err != nil || retDate.Before(depDate) {
			return nil, ErrInvalidInput
		}
	} else if b.TripType == "roundtrip" {
		return nil, ErrInvalidInput // roundtrip wajib leg pulang baru
	}

	ids := []string{b.SailingID, in.SailingID}
	if in.ReturnSailingID != nil {
		ids = append(ids, *in.ReturnSailingID)
	}
	if b.ReturnSailingID != nil {
		ids = append(ids, *b.ReturnSailingID)
	}
	sailings, err := s.lockSailingsSorted(ctx, tx, ids)
	if err != nil {
		return nil, err
	}

	oldOut := sailings[b.SailingID]
	if oldOut == nil || !changeWindowOk(b.DepartureDate, oldOut.DepartTime, now) {
		return nil, ErrChangeDeadline
	}
	newOut := sailings[in.SailingID]
	if newOut == nil || !newOut.Active {
		return nil, ErrInvalidState
	}
	if !sailingOperatesOn(newOut, depDate, now) {
		return nil, ErrInvalidInput
	}
	if newOut.RouteID != oldOut.RouteID {
		return nil, ErrInvalidInput // reschedule hanya dalam rute yang sama
	}

	var newRet *domain.Sailing
	if in.ReturnSailingID != nil {
		newRet = sailings[*in.ReturnSailingID]
		if newRet == nil || !newRet.Active {
			return nil, ErrInvalidState
		}
		if !sailingOperatesOn(newRet, retDate, now) {
			return nil, ErrInvalidInput
		}
		oldRet := sailings[*b.ReturnSailingID]
		if oldRet == nil || newRet.RouteID != oldRet.RouteID {
			return nil, ErrInvalidInput
		}
	}

	depTotal, err := legTotal(newOut, b.Class, b.Qty)
	if err != nil {
		return nil, err
	}
	newTotal := depTotal
	if newRet != nil {
		rt, err := legTotal(newRet, b.Class, b.Qty)
		if err != nil {
			return nil, err
		}
		newTotal += rt
	}

	// Terapkan ulang diskon voucher (snapshot) terhadap harga baru.
	if b.RedemptionID != nil {
		cc, err := s.loadChangeContext(ctx, tx, b, sailings)
		if err != nil {
			return nil, err
		}
		if cc.redemption != nil && cc.promo != nil {
			newTotal = voucherDiscount(newTotal, cc.redemption, cc.promo)
		}
	}

	unit := newOut.Price
	if cp, ok := newOut.ClassPrices[b.Class]; ok && cp > 0 {
		unit = cp
	}
	return &changePlan{
		newSailingID:           &in.SailingID,
		newDepartureDate:       &in.DepartureDate,
		newReturnSailingID:     in.ReturnSailingID,
		newReturnDepartureDate: in.ReturnDepartureDate,
		newUnitPrice:           &unit,
		newTotal:               newTotal,
	}, nil
}

func (s *AdjustmentService) planClassChange(ctx context.Context, tx pgx.Tx, b *domain.Booking, newClass string) (*changePlan, error) {
	// Validitas kelas dicek per-sailing oleh legTotal (key capacity).
	if newClass == "" {
		return nil, ErrInvalidClass
	}
	if newClass == b.Class {
		return nil, ErrInvalidInput
	}
	if b.RedemptionID != nil {
		return nil, ErrVoucherClassLock
	}
	ids := []string{b.SailingID}
	if b.ReturnSailingID != nil {
		ids = append(ids, *b.ReturnSailingID)
	}
	sailings, err := s.lockSailingsSorted(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	oldOut := sailings[b.SailingID]
	if oldOut == nil || !changeWindowOk(b.DepartureDate, oldOut.DepartTime, time.Now()) {
		return nil, ErrChangeDeadline
	}

	depTotal, err := legTotal(oldOut, newClass, b.Qty)
	if err != nil {
		return nil, err
	}
	newTotal := depTotal
	if b.ReturnSailingID != nil {
		ret := sailings[*b.ReturnSailingID]
		if ret == nil {
			return nil, ErrNotFound
		}
		rt, err := legTotal(ret, newClass, b.Qty)
		if err != nil {
			return nil, err
		}
		newTotal += rt
	}
	unit := oldOut.Price
	if cp, ok := oldOut.ClassPrices[newClass]; ok && cp > 0 {
		unit = cp
	}
	return &changePlan{
		newClass:     &newClass,
		newUnitPrice: &unit,
		newTotal:     newTotal,
	}, nil
}

// ---------- execute: refund ----------

// AdjustmentResult adalah response perubahan tiket — mirror PayResult
// untuk kasus selisih yang harus dibayar (mode redirect/test).
type AdjustmentResult struct {
	Adjustment  *domain.BookingAdjustment `json:"adjustment"`
	Mode        string                    `json:"mode"` // completed | paid | redirect | test
	Booking     *domain.Booking           `json:"booking,omitempty"`
	RedirectURL string                    `json:"redirect_url,omitempty"`
	QRCode      string                    `json:"qr_code,omitempty"`
	OrderID     string                    `json:"order_id,omitempty"`
	PaymentID   string                    `json:"payment_id,omitempty"`
}

// RequestRefund mengembalikan seluruh dana tiket paid: booking → 'refunded',
// kursi dilepas, voucher kembali 'issued', poin earn di-clawback, lalu tiap
// transaksi paid di-refund via gateway (gagal → refund_required manual).
func (s *AdjustmentService) RequestRefund(ctx context.Context, userID, bookingID string) (*AdjustmentResult, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	b, err := s.loadPaidChangeable(ctx, tx, userID, bookingID)
	if err != nil {
		return nil, err
	}
	ids := []string{b.SailingID}
	if b.ReturnSailingID != nil {
		ids = append(ids, *b.ReturnSailingID)
	}
	sailings, err := s.lockSailingsSorted(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	outSail := sailings[b.SailingID]
	if outSail == nil || !changeWindowOk(b.DepartureDate, outSail.DepartTime, time.Now()) {
		return nil, ErrChangeDeadline
	}

	paidTxs, err := s.payments.ListPaidByBooking(ctx, tx, b.ID)
	if err != nil {
		return nil, err
	}
	refundTotal := 0
	for _, t := range paidTxs {
		refundTotal += t.GrossAmount - t.RefundedAmount
	}

	if err := s.bookings.MarkRefunded(ctx, tx, b.ID, userID); err != nil {
		return nil, err
	}
	// Lepas kursi + voucher + clawback poin — polanya sama dengan cancel.
	released := []repository.ReleasedBooking{{
		ID: b.ID, SailingID: b.SailingID, ReturnSailingID: b.ReturnSailingID,
		Class: b.Class, Qty: b.Qty,
	}}
	if err := s.bookingSvc.restoreReleasedBookings(ctx, tx, released); err != nil {
		return nil, err
	}
	if net, err := s.points.NetDeltaForBooking(ctx, tx, b.ID); err != nil {
		return nil, err
	} else if net > 0 {
		bid := b.ID
		if err := s.points.ApplyDelta(ctx, tx, userID, -net,
			"refund_clawback", &bid, nil, "Clawback poin tiket di-refund"); err != nil {
			return nil, err
		}
	}

	var refundAmt *int
	if refundTotal > 0 {
		refundAmt = &refundTotal
	}
	adj, err := s.adjustments.Create(ctx, tx, &domain.BookingAdjustment{
		BookingID: b.ID, UserID: userID, Type: domain.AdjustmentRefund,
		Status: domain.AdjProcessing, RefundAmount: refundAmt,
	})
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	// Eksekusi refund gateway SETELAH commit — booking sudah final
	// 'refunded'; kegagalan gateway dicatat refund_required untuk admin.
	s.executeRefunds(ctx, adj.ID, paidTxs, bookingID, refundTotal)
	s.notifyChangeCompleted(userID, b, domain.AdjustmentRefund)
	return &AdjustmentResult{Adjustment: adj, Mode: "completed"}, nil
}

// executeRefunds memanggil gateway refund untuk tiap transaksi paid.
// Parsial: tiap tx di-refund sebesar sisa refundable-nya.
func (s *AdjustmentService) executeRefunds(ctx context.Context, adjID string, paidTxs []domain.PaymentTransaction, bookingID string, total int) {
	remaining := total
	anyRequired := false
	for _, t := range paidTxs {
		if remaining <= 0 {
			break
		}
		refundable := t.GrossAmount - t.RefundedAmount
		if refundable <= 0 {
			continue
		}
		amount := refundable
		if amount > remaining {
			amount = remaining
		}
		remaining -= amount

		if s.refunder == nil {
			log.Printf("adjustment refund booking %s tx %s: gateway tidak support refund — REFUND REQUIRED", bookingID, t.OrderID)
			_ = s.payments.MarkRefundRequired(ctx, s.db, t.ID, amount)
			anyRequired = true
			continue
		}
		err := s.refunder.RefundTransaction(ctx, t.OrderID, amount, "refund tiket oleh user", refundKey(t.OrderID, t.RefundedAmount, amount))
		switch {
		case err == nil:
		case errors.Is(err, gateway.ErrRefundDuplicate):
			// Refund ini sudah tercatat di gateway (key sama) → sinkron DB.
			log.Printf("adjustment refund booking %s tx %s: refund_key duplikat — gateway sudah refund", bookingID, t.OrderID)
		default:
			log.Printf("adjustment refund booking %s tx %s: GAGAL (%v) — REFUND REQUIRED", bookingID, t.OrderID, err)
			_ = s.payments.MarkRefundRequired(ctx, s.db, t.ID, amount)
			anyRequired = true
			continue
		}
		_ = s.payments.AddRefundedAmount(ctx, s.db, t.ID, amount)
		// Transaksi lunas di-refund → status 'refunded'.
		if amount >= refundable {
			_ = s.payments.MarkStatus(ctx, s.db, t.ID, "refunded", nil)
		}
	}
	status := domain.AdjCompleted
	if anyRequired {
		status = domain.AdjRefundRequired
	}
	_ = s.adjustments.SetStatus(ctx, s.db, adjID, status, nil)
}

// applyChangePlan menerapkan plan perubahan di dalam tx:
// kembalikan kursi lama → reserve kursi baru → update booking →
// tandai adjustment completed. Dipakai jalur diff<=0 dan settle payment.
func (s *AdjustmentService) applyChangePlan(ctx context.Context, tx pgx.Tx, adj *domain.BookingAdjustment, b *domain.Booking) error {
	// Kumpulkan semua sailing (kondisi saat ini + target) untuk locking
	// yang konsisten, lalu expire hold stale & kembalikan kursi lama.
	ids := []string{b.SailingID}
	if b.ReturnSailingID != nil {
		ids = append(ids, *b.ReturnSailingID)
	}
	if adj.NewSailingID != nil {
		ids = append(ids, *adj.NewSailingID)
	}
	if adj.NewReturnSailingID != nil {
		ids = append(ids, *adj.NewReturnSailingID)
	}
	sailings, err := s.lockSailingsSorted(ctx, tx, ids)
	if err != nil {
		return err
	}
	for _, sid := range uniqueSortedIDs(ids...) {
		expired, err := s.bookings.ExpireStaleHolds(ctx, tx, sid)
		if err != nil {
			return err
		}
		if err := s.bookingSvc.restoreReleasedBookings(ctx, tx, expired); err != nil {
			return err
		}
	}

	// Kembalikan kursi pada kondisi LAMA booking. PENTING: jangan pakai
	// restoreReleasedBookings — helper itu ikut melepas voucher, padahal
	// booking tetap 'paid' dan voucher harus tetap terpakai.
	if err := s.trips.RestoreSeats(ctx, tx, b.SailingID, b.Class, b.Qty); err != nil {
		return err
	}
	if b.ReturnSailingID != nil {
		if err := s.trips.RestoreSeats(ctx, tx, *b.ReturnSailingID, b.Class, b.Qty); err != nil {
			return err
		}
	}

	// Reserve kursi pada kondisi BARU.
	newClass := b.Class
	if adj.NewClass != nil {
		newClass = *adj.NewClass
	}
	reserve := func(sid string) error {
		sl := sailings[sid]
		if sl == nil {
			return ErrNotFound
		}
		ok, err := s.trips.ReserveSeats(ctx, tx, sid, newClass, b.Qty)
		if err != nil {
			return err
		}
		if !ok {
			return ErrSoldOut
		}
		return nil
	}
	outID := b.SailingID
	if adj.NewSailingID != nil {
		outID = *adj.NewSailingID
	}
	if err := reserve(outID); err != nil {
		return err
	}
	retID := b.ReturnSailingID
	if adj.NewReturnSailingID != nil {
		retID = adj.NewReturnSailingID
	}
	if retID != nil {
		if err := reserve(*retID); err != nil {
			return err
		}
	}

	return s.bookings.ApplyAdjustment(ctx, tx, adj)
}

// RequestReschedule memproses POST /bookings/{id}/reschedule.
func (s *AdjustmentService) RequestReschedule(ctx context.Context, userID, bookingID, customerEmail string, in domain.RescheduleInput) (*AdjustmentResult, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	b, err := s.loadPaidChangeable(ctx, tx, userID, bookingID)
	if err != nil {
		return nil, err
	}
	plan, err := s.planReschedule(ctx, tx, b, in)
	if err != nil {
		return nil, err
	}
	return s.finishChange(ctx, tx, b, userID, customerEmail, domain.AdjustmentReschedule, plan, in.ReturnURL)
}

// RequestClassChange memproses POST /bookings/{id}/upgrade (naik/turun kelas).
func (s *AdjustmentService) RequestClassChange(ctx context.Context, userID, bookingID, customerEmail string, in domain.ClassChangeInput) (*AdjustmentResult, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	b, err := s.loadPaidChangeable(ctx, tx, userID, bookingID)
	if err != nil {
		return nil, err
	}
	plan, err := s.planClassChange(ctx, tx, b, in.Class)
	if err != nil {
		return nil, err
	}
	return s.finishChange(ctx, tx, b, userID, customerEmail, domain.AdjustmentUpgrade, plan, in.ReturnURL)
}

// finishChange menutup tx perubahan: diff<=0 → apply langsung;
// diff>0 → adjustment awaiting_payment + charge gateway.
// HARUS dipanggil dengan tx yang sudah berisi lock booking + sailings.
func (s *AdjustmentService) finishChange(ctx context.Context, tx pgx.Tx, b *domain.Booking,
	userID, customerEmail string, typ domain.AdjustmentType, plan *changePlan, returnURL string) (*AdjustmentResult, error) {

	diff := plan.newTotal - b.TotalPrice
	status := domain.AdjCompleted
	if diff > 0 {
		status = domain.AdjAwaitingPayment
	}
	adj, err := s.adjustments.Create(ctx, tx, &domain.BookingAdjustment{
		BookingID:              b.ID,
		UserID:                 userID,
		Type:                   typ,
		Status:                 status,
		NewSailingID:           plan.newSailingID,
		NewDepartureDate:       plan.newDepartureDate,
		NewReturnSailingID:     plan.newReturnSailingID,
		NewReturnDepartureDate: plan.newReturnDepartureDate,
		NewClass:               plan.newClass,
		NewUnitPrice:           plan.newUnitPrice,
		NewTotalPrice:          &plan.newTotal,
		Difference:             diff,
	})
	if err != nil {
		return nil, err
	}

	if diff <= 0 {
		// Terapkan perubahan langsung — kursi lama dilepas, baru di-reserve.
		if err := s.applyChangePlan(ctx, tx, adj, b); err != nil {
			return nil, err
		}
		if err := s.adjustments.SetStatus(ctx, tx, adj.ID, domain.AdjCompleted, nil); err != nil {
			return nil, err
		}
		// Poin: selisih negatif → clawback proporsional (per Rp1000).
		if diff < 0 {
			claw := (-diff) / pointsPerIDR
			if claw > 0 {
				bid := b.ID
				if err := s.points.ApplyDelta(ctx, tx, userID, -claw,
					"adjustment_refund", &bid, nil, "Clawback poin selisih refund"); err != nil {
					return nil, err
				}
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, err
		}
		// Refund selisih ke dana user — di luar tx.
		if diff < 0 {
			s.refundDifference(ctx, userID, b.ID, -diff)
		}
		updated, _ := s.bookings.GetByID(ctx, b.ID, userID)
		s.notifyChangeCompleted(userID, updated, typ)
		return &AdjustmentResult{Adjustment: adj, Mode: "completed", Booking: updated}, nil
	}

	// diff > 0 → butuh pembayaran selisih.
	if s.gw == nil || plan.newTotal <= 0 {
		// Gateway mock / gratis → apply langsung tanpa charge.
		if err := s.applyChangePlan(ctx, tx, adj, b); err != nil {
			return nil, err
		}
		if err := s.adjustments.SetStatus(ctx, tx, adj.ID, domain.AdjCompleted, nil); err != nil {
			return nil, err
		}
		if err := tx.Commit(ctx); err != nil {
			return nil, err
		}
		updated, _ := s.bookings.GetByID(ctx, b.ID, userID)
		s.notifyChangeCompleted(userID, updated, typ)
		return &AdjustmentResult{Adjustment: adj, Mode: "paid", Booking: updated}, nil
	}

	// Buat charge selisih — expiry pending lama dalam tx yang sama.
	if err := s.payments.ExpirePendingByAdjustment(ctx, tx, adj.ID); err != nil {
		return nil, err
	}
	orderID, err := newOrderID()
	if err != nil {
		return nil, err
	}
	custName := s.customerName(ctx, userID, b)
	txRow, err := s.payments.Create(ctx, tx, &domain.PaymentTransaction{
		BookingID:       b.ID,
		UserID:          userID,
		OrderID:         orderID,
		Method:          s.gw.Name(),
		GrossAmount:     diff,
		AdjustmentID:    &adj.ID,
		GatewayResponse: json.RawMessage(`{}`),
	})
	if err != nil {
		return nil, err
	}
	if err := s.adjustments.SetCharge(ctx, tx, adj.ID, txRow.ID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	res, err := s.gw.CreateCharge(ctx, gateway.ChargeRequest{
		OrderID:       orderID,
		Amount:        diff,
		CustomerName:  custName,
		CustomerEmail: customerEmail,
		ItemName:      fmt.Sprintf("Selisih perubahan tiket %s", b.RouteID),
		FinishURL:     returnURL,
	})
	if err != nil {
		_ = s.payments.MarkStatus(ctx, s.db, txRow.ID, "failed", nil)
		_ = s.adjustments.SetStatus(ctx, s.db, adj.ID, domain.AdjFailed, nil)
		return nil, fmt.Errorf("gateway: %w", err)
	}
	_ = s.payments.AttachResult(ctx, s.db, txRow.ID, &res.RedirectURL, res.Raw)

	mode := "redirect"
	if res.QRCode != "" {
		mode = "test"
	}
	return &AdjustmentResult{
		Adjustment:  adj,
		Mode:        mode,
		RedirectURL: res.RedirectURL,
		QRCode:      res.QRCode,
		OrderID:     orderID,
		PaymentID:   txRow.ID,
	}, nil
}

// refundDifference mengembalikan selisih ke transaksi paid terbaru yang
// masih punya sisa refundable — dipakai saat perubahan menghasilkan
// selisih negatif (downgrade/reschedule lebih murah).
func (s *AdjustmentService) refundDifference(ctx context.Context, userID, bookingID string, amount int) {
	paidTxs, err := s.payments.ListPaidByBooking(ctx, s.db, bookingID)
	if err != nil {
		log.Printf("refundDifference booking %s: list tx gagal: %v", bookingID, err)
		return
	}
	remaining := amount
	for i := len(paidTxs) - 1; i >= 0 && remaining > 0; i-- {
		t := paidTxs[i]
		refundable := t.GrossAmount - t.RefundedAmount
		if refundable <= 0 {
			continue
		}
		portion := refundable
		if portion > remaining {
			portion = remaining
		}
		remaining -= portion
		if s.refunder == nil {
			log.Printf("refundDifference booking %s tx %s: REFUND REQUIRED (%d)", bookingID, t.OrderID, portion)
			_ = s.payments.MarkRefundRequired(ctx, s.db, t.ID, portion)
			continue
		}
		err := s.refunder.RefundTransaction(ctx, t.OrderID, portion, "selisih perubahan tiket", refundKey(t.OrderID, t.RefundedAmount, portion))
		switch {
		case err == nil:
		case errors.Is(err, gateway.ErrRefundDuplicate):
			log.Printf("refundDifference booking %s tx %s: refund_key duplikat — gateway sudah refund", bookingID, t.OrderID)
		default:
			log.Printf("refundDifference booking %s tx %s: GAGAL (%v) — REFUND REQUIRED", bookingID, t.OrderID, err)
			_ = s.payments.MarkRefundRequired(ctx, s.db, t.ID, portion)
			continue
		}
		_ = s.payments.AddRefundedAmount(ctx, s.db, t.ID, portion)
		if portion >= refundable {
			_ = s.payments.MarkStatus(ctx, s.db, t.ID, "refunded", nil)
		}
	}
	if remaining > 0 {
		log.Printf("refundDifference booking %s: %d belum ter-refund (tidak ada tx paid)", bookingID, remaining)
	}
}

// ---------- settle charge selisih (dipanggil PaymentService) ----------

// SettleAdjustmentCharge menangani webhook settlement untuk charge
// selisih perubahan tiket. Bila kursi target sudah habis / deadline
// lewat → transaksi tetap 'paid' lalu di-auto-refund, adjustment 'failed'.
func (s *AdjustmentService) SettleAdjustmentCharge(ctx context.Context, txRow *domain.PaymentTransaction, channelID *string) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	adj, err := s.adjustments.GetForUpdate(ctx, tx, *txRow.AdjustmentID, txRow.UserID)
	if err != nil {
		return err
	}
	if adj == nil || adj.Status != domain.AdjAwaitingPayment {
		// Bukan awaiting (mis. sudah selesai/gagal) → tetap catat paid,
		// dana masuk tapi tidak ada perubahan — auto-refund.
		if err := s.payments.MarkStatus(ctx, tx, txRow.ID, "paid", channelID); err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		s.tryRefundTx(ctx, txRow, "adjustment tidak lagi menunggu pembayaran")
		return nil
	}

	b, err := s.bookings.GetByIDForUpdateTx(ctx, tx, adj.BookingID, txRow.UserID)
	if err != nil {
		return err
	}
	if b == nil || b.Status != domain.BookingPaid {
		if err := s.payments.MarkStatus(ctx, tx, txRow.ID, "paid", channelID); err != nil {
			return err
		}
		if err := s.adjustments.SetStatus(ctx, tx, adj.ID, domain.AdjFailed, nil); err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		s.tryRefundTx(ctx, txRow, "booking tidak lagi paid")
		return nil
	}

	// Deadline tetap ditegakkan terhadap jadwal BARU.
	newDepDate := b.DepartureDate
	newDepartTime := ""
	checkID := b.SailingID
	if adj.NewSailingID != nil {
		checkID = *adj.NewSailingID
	}
	if sl, err := s.trips.GetSailing(ctx, checkID); err == nil && sl != nil {
		newDepartTime = sl.DepartTime
	}
	if adj.NewDepartureDate != nil {
		newDepDate = *adj.NewDepartureDate
	}
	if !changeWindowOk(newDepDate, newDepartTime, time.Now()) {
		if err := s.payments.MarkStatus(ctx, tx, txRow.ID, "paid", channelID); err != nil {
			return err
		}
		if err := s.adjustments.SetStatus(ctx, tx, adj.ID, domain.AdjFailed, nil); err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		s.tryRefundTx(ctx, txRow, "batas waktu perubahan sudah lewat")
		return nil
	}

	if err := s.applyChangePlan(ctx, tx, adj, b); err != nil {
		// Kursi habis / state berubah → refund charge, adjustment gagal.
		if errors.Is(err, ErrSoldOut) || errors.Is(err, ErrInvalidState) || errors.Is(err, ErrInvalidClass) || errors.Is(err, ErrNotFound) {
			if merr := s.payments.MarkStatus(ctx, tx, txRow.ID, "paid", channelID); merr != nil {
				return merr
			}
			if serr := s.adjustments.SetStatus(ctx, tx, adj.ID, domain.AdjFailed, nil); serr != nil {
				return serr
			}
			if cerr := tx.Commit(ctx); cerr != nil {
				return cerr
			}
			s.tryRefundTx(ctx, txRow, "perubahan tidak dapat dipenuhi")
			return nil
		}
		return err
	}

	// Poin untuk selisih positif yang dibayar.
	if adj.Difference > 0 {
		earned := adj.Difference / pointsPerIDR
		if earned > 0 {
			bid := b.ID
			if err := s.points.ApplyDelta(ctx, tx, txRow.UserID, earned,
				"earn_purchase", &bid, nil,
				fmt.Sprintf("Poin dari selisih perubahan tiket %s", b.RouteID)); err != nil {
				return err
			}
		}
	}

	if err := s.payments.MarkStatus(ctx, tx, txRow.ID, "paid", channelID); err != nil {
		return err
	}
	if err := s.adjustments.SetStatus(ctx, tx, adj.ID, domain.AdjCompleted, nil); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.notifyChangeCompleted(txRow.UserID, b, adj.Type)
	return nil
}

// tryRefundTx auto-refund satu transaksi paid (pola sama dengan
// PaymentService.tryRefund) — tidak me-return error.
func (s *AdjustmentService) tryRefundTx(ctx context.Context, txRow *domain.PaymentTransaction, reason string) {
	if s.refunder == nil {
		log.Printf("payment %s booking %s: refund REQUIRED (%s)", txRow.OrderID, txRow.BookingID, reason)
		_ = s.payments.MarkRefundRequired(ctx, s.db, txRow.ID, txRow.GrossAmount)
		return
	}
	err := s.refunder.RefundTransaction(ctx, txRow.OrderID, txRow.GrossAmount, reason, refundKey(txRow.OrderID, txRow.RefundedAmount, txRow.GrossAmount))
	switch {
	case err == nil:
	case errors.Is(err, gateway.ErrRefundDuplicate):
		log.Printf("payment %s booking %s: refund_key duplikat — gateway sudah refund, sinkron DB", txRow.OrderID, txRow.BookingID)
	default:
		log.Printf("payment %s booking %s: auto-refund GAGAL (%v) — REFUND REQUIRED", txRow.OrderID, txRow.BookingID, err)
		_ = s.payments.MarkRefundRequired(ctx, s.db, txRow.ID, txRow.GrossAmount)
		return
	}
	_ = s.payments.AddRefundedAmount(ctx, s.db, txRow.ID, txRow.GrossAmount)
	_ = s.payments.MarkStatus(ctx, s.db, txRow.ID, "refunded", nil)
}

// ---------- read endpoints ----------

func (s *AdjustmentService) ListByBooking(ctx context.Context, userID, bookingID string) ([]domain.BookingAdjustment, error) {
	// Pastikan booking milik user.
	b, err := s.bookings.GetByID(ctx, bookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	return s.adjustments.ListByBooking(ctx, bookingID, userID)
}

// FailCharge menandai adjustment awaiting_payment sebagai failed saat
// charge selisihnya expire/ditolak gateway — membebaskan booking agar
// user bisa mengajukan perubahan lain. Idempotent & tidak pernah error.
func (s *AdjustmentService) FailCharge(ctx context.Context, adjustmentID string) {
	if err := s.adjustments.FailIfAwaitingPayment(ctx, s.db, adjustmentID); err != nil {
		log.Printf("adjustment %s: gagal mark failed: %v", adjustmentID, err)
	}
}

// CancelAdjustment membatalkan adjustment yang masih awaiting_payment:
// charge pending di-expire agar tidak bisa dibayar, status → cancelled,
// dan booking bebas untuk pengajuan perubahan baru. Bila user ternyata
// sudah membayar tepat sebelum cancel, settle tetap jalan dan dana
// di-auto-refund oleh SettleAdjustmentCharge.
func (s *AdjustmentService) CancelAdjustment(ctx context.Context, userID, adjustmentID string) (*domain.BookingAdjustment, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	adj, err := s.adjustments.GetForUpdate(ctx, tx, adjustmentID, userID)
	if err != nil {
		return nil, err
	}
	if adj == nil {
		return nil, ErrNotFound
	}
	if adj.Status != domain.AdjAwaitingPayment {
		return nil, ErrInvalidState
	}
	if err := s.payments.ExpirePendingByAdjustment(ctx, tx, adj.ID); err != nil {
		return nil, err
	}
	note := "dibatalkan oleh pengguna"
	if err := s.adjustments.SetStatus(ctx, tx, adj.ID, domain.AdjCancelled, &note); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	adj.Status = domain.AdjCancelled
	return adj, nil
}

// PayAdjustment melanjutkan pembayaran selisih untuk adjustment yang
// awaiting_payment (resume charge pending atau buat baru).
func (s *AdjustmentService) PayAdjustment(ctx context.Context, userID, adjustmentID, returnURL string) (*AdjustmentResult, error) {
	adj, err := s.adjustments.GetByID(ctx, adjustmentID, userID)
	if err != nil {
		return nil, err
	}
	if adj == nil {
		return nil, ErrNotFound
	}
	if adj.Status == domain.AdjCompleted {
		b, _ := s.bookings.GetByID(ctx, adj.BookingID, userID)
		return &AdjustmentResult{Adjustment: adj, Mode: "paid", Booking: b}, nil
	}
	if adj.Status != domain.AdjAwaitingPayment {
		return nil, ErrInvalidState
	}
	if s.gw == nil {
		return nil, ErrInvalidState
	}

	// Resume charge pending yang sudah ada.
	if existing, err := s.payments.GetLatestPendingByAdjustment(ctx, adj.ID); err == nil &&
		existing != nil && existing.PaymentURL != nil && *existing.PaymentURL != "" {
		return &AdjustmentResult{
			Adjustment: adj, Mode: "redirect",
			RedirectURL: *existing.PaymentURL, OrderID: existing.OrderID,
			PaymentID: existing.ID,
		}, nil
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	// Lock adjustment + booking untuk mencegah double charge.
	locked, err := s.adjustments.GetForUpdate(ctx, tx, adj.ID, userID)
	if err != nil {
		return nil, err
	}
	if locked == nil || locked.Status != domain.AdjAwaitingPayment {
		return nil, ErrInvalidState
	}
	b, err := s.bookings.GetByIDForUpdateTx(ctx, tx, adj.BookingID, userID)
	if err != nil {
		return nil, err
	}
	if b == nil {
		return nil, ErrNotFound
	}
	if err := s.payments.ExpirePendingByAdjustment(ctx, tx, adj.ID); err != nil {
		return nil, err
	}
	orderID, err := newOrderID()
	if err != nil {
		return nil, err
	}
	custName := s.customerName(ctx, userID, b)
	txRow, err := s.payments.Create(ctx, tx, &domain.PaymentTransaction{
		BookingID:       b.ID,
		UserID:          userID,
		OrderID:         orderID,
		Method:          s.gw.Name(),
		GrossAmount:     adj.Difference,
		AdjustmentID:    &adj.ID,
		GatewayResponse: json.RawMessage(`{}`),
	})
	if err != nil {
		return nil, err
	}
	if err := s.adjustments.SetCharge(ctx, tx, adj.ID, txRow.ID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	res, err := s.gw.CreateCharge(ctx, gateway.ChargeRequest{
		OrderID: orderID, Amount: adj.Difference,
		CustomerName: custName, ItemName: fmt.Sprintf("Selisih perubahan tiket %s", b.RouteID),
		FinishURL: returnURL,
	})
	if err != nil {
		_ = s.payments.MarkStatus(ctx, s.db, txRow.ID, "failed", nil)
		return nil, fmt.Errorf("gateway: %w", err)
	}
	_ = s.payments.AttachResult(ctx, s.db, txRow.ID, &res.RedirectURL, res.Raw)
	mode := "redirect"
	if res.QRCode != "" {
		mode = "test"
	}
	return &AdjustmentResult{
		Adjustment: adj, Mode: mode, RedirectURL: res.RedirectURL,
		QRCode: res.QRCode, OrderID: orderID, PaymentID: txRow.ID,
	}, nil
}
