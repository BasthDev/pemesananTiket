package handler

import (
	"encoding/json"
	"net/http"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/service"
)

type PromotionHandler struct {
	svc *service.PromotionService
}

func NewPromotionHandler(svc *service.PromotionService) *PromotionHandler {
	return &PromotionHandler{svc: svc}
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
