package handler

import (
	"errors"
	"net/http"

	"nyx-project/api/internal/middleware"
	"nyx-project/api/internal/service"
)

type TripHandler struct {
	svc *service.TripService
}

func NewTripHandler(svc *service.TripService) *TripHandler {
	return &TripHandler{svc: svc}
}

func currentUser(w http.ResponseWriter, r *http.Request) (middleware.AuthUser, bool) {
	u, ok := r.Context().Value(middleware.UserContextKey).(middleware.AuthUser)
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return middleware.AuthUser{}, false
	}
	return u, true
}

func writeServiceError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, service.ErrNotFound):
		writeError(w, http.StatusNotFound, err.Error())
	case errors.Is(err, service.ErrSoldOut):
		writeError(w, http.StatusConflict, err.Error())
	case errors.Is(err, service.ErrInsufficientPoints):
		writeError(w, http.StatusPaymentRequired, err.Error())
	case errors.Is(err, service.ErrInvalidClass),
		errors.Is(err, service.ErrInvalidInput),
		errors.Is(err, service.ErrRedemptionInvalid),
		errors.Is(err, service.ErrPromoSoldOut):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, service.ErrInvalidState):
		writeError(w, http.StatusConflict, err.Error())
	default:
		writeError(w, http.StatusInternalServerError, err.Error())
	}
}

func (h *TripHandler) ListRoutes(w http.ResponseWriter, r *http.Request) {
	if _, ok := currentUser(w, r); !ok {
		return
	}
	routes, err := h.svc.ListRoutes(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"routes": routes})
}
