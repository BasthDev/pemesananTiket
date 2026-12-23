package handler

import (
	"log"
	"net/http"

	"nyx-project/api/internal/repository"
	"nyx-project/api/internal/service"
)

// AdminHandler — endpoint operasional admin non-CRUD (housekeeping dll).
type AdminHandler struct {
	bookingSvc *service.BookingService
	promos     *repository.PromotionRepository
}

func NewAdminHandler(bookingSvc *service.BookingService, promos *repository.PromotionRepository) *AdminHandler {
	return &AdminHandler{bookingSvc: bookingSvc, promos: promos}
}

// Sweep — POST /api/v1/admin/sweep
// Housekeeping manual: expire hold kedaluwarsa (restore kursi + lepas
// voucher) dan tandai redemption expired. Aman dipanggil kapan saja —
// booking sweeper internal sudah jalan tiap 30 detik, endpoint ini untuk
// redemption + trigger manual oleh admin/web.
func (h *AdminHandler) Sweep(w http.ResponseWriter, r *http.Request) {
	expiredBookings, err := h.bookingSvc.SweepExpiredHolds(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	expiredRedemptions, err := h.promos.ExpireStaleRedemptions(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if expiredBookings > 0 || expiredRedemptions > 0 {
		log.Printf("[admin/sweep] expired %d bookings, %d redemptions", expiredBookings, expiredRedemptions)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"expired_bookings":    expiredBookings,
		"expired_redemptions": expiredRedemptions,
	})
}
