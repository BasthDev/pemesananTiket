package handler

import (
	"encoding/json"
	"net/http"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/middleware"
	"nyx-project/api/internal/service"
)

type PromotionHandler struct {
	svc         *service.PromotionService
	adminEmails map[string]bool
}

func NewPromotionHandler(svc *service.PromotionService, adminEmails []string) *PromotionHandler {
	admins := make(map[string]bool, len(adminEmails))
	for _, e := range adminEmails {
		admins[e] = true
	}
	return &PromotionHandler{svc: svc, adminEmails: admins}
}

// requireAdmin membatasi endpoint admin ke email yang terdaftar di
// ADMIN_EMAILS — integrasi web admin tinggal pakai Bearer token user tsb.
func (h *PromotionHandler) requireAdmin(w http.ResponseWriter, r *http.Request) (middleware.AuthUser, bool) {
	u, ok := currentUser(w, r)
	if !ok {
		return middleware.AuthUser{}, false
	}
	if !h.adminEmails[u.Email] {
		writeError(w, http.StatusForbidden, "admin only")
		return middleware.AuthUser{}, false
	}
	return u, true
}

func (h *PromotionHandler) ListPromotions(w http.ResponseWriter, r *http.Request) {
	if _, ok := currentUser(w, r); !ok {
		return
	}
	promos, err := h.svc.ListActive(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"promotions": promos})
}

func (h *PromotionHandler) Redeem(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	promoID := r.PathValue("id")
	if promoID == "" {
		writeError(w, http.StatusBadRequest, "missing promo id")
		return
	}
	var in domain.RedeemInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	red, err := h.svc.RedeemPromo(r.Context(), u.ID, promoID, in.Class)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, red)
}

func (h *PromotionHandler) ListMyRedemptions(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	reds, err := h.svc.ListMyRedemptions(r.Context(), u.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"redemptions": reds})
}

// ---------- Admin coupon engine ----------
//
// GET    /api/v1/admin/promotions      → semua promo (termasuk nonaktif)
// POST   /api/v1/admin/promotions      → buat promo (body = PromoInput)
// PUT    /api/v1/admin/promotions/{id} → update promo (body = PromoInput)
// DELETE /api/v1/admin/promotions/{id} → hapus promo

func (h *PromotionHandler) AdminList(w http.ResponseWriter, r *http.Request) {
	if _, ok := h.requireAdmin(w, r); !ok {
		return
	}
	promos, err := h.svc.ListAll(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"promotions": promos})
}

func (h *PromotionHandler) AdminCreate(w http.ResponseWriter, r *http.Request) {
	if _, ok := h.requireAdmin(w, r); !ok {
		return
	}
	var in domain.PromoInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	p, err := h.svc.CreatePromo(r.Context(), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, p)
}

func (h *PromotionHandler) AdminUpdate(w http.ResponseWriter, r *http.Request) {
	if _, ok := h.requireAdmin(w, r); !ok {
		return
	}
	var in domain.PromoInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	in.ID = r.PathValue("id")
	p, err := h.svc.UpdatePromo(r.Context(), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (h *PromotionHandler) AdminDelete(w http.ResponseWriter, r *http.Request) {
	if _, ok := h.requireAdmin(w, r); !ok {
		return
	}
	if err := h.svc.DeletePromo(r.Context(), r.PathValue("id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}
