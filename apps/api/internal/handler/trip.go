package handler

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5/pgconn"
	"nyx-project/api/internal/domain"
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
		errors.Is(err, service.ErrPromoSoldOut),
		errors.Is(err, service.ErrPromoUserLimit),
		errors.Is(err, service.ErrChangeDeadline),
		errors.Is(err, service.ErrVoucherClassLock):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, service.ErrInvalidState),
		errors.Is(err, service.ErrAdjustmentOpen),
		errors.Is(err, service.ErrPaymentInProgress):
		writeError(w, http.StatusConflict, err.Error())
	default:
		// Path param non-UUID (misroute / injection attempt) — postgres
		// melempar 22P02; jangan bocorkan SQLSTATE ke client.
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "22P02" {
			writeError(w, http.StatusBadRequest, "id tidak valid")
			return
		}
		writeError(w, http.StatusInternalServerError, err.Error())
	}
}

// Classes — GET /api/v1/trips/classes — daftar kelas yang tersedia.
func (h *TripHandler) Classes(w http.ResponseWriter, r *http.Request) {
	classes, err := h.svc.Classes(r.Context())
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"classes": classes})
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

// ---------- Admin inventory endpoints (diproteksi middleware.AdminOnly) ----------

func (h *TripHandler) AdminListRoutes(w http.ResponseWriter, r *http.Request) {
	routes, err := h.svc.AdminListRoutes(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"routes": routes})
}

func (h *TripHandler) AdminListSailings(w http.ResponseWriter, r *http.Request) {
	sailings, err := h.svc.AdminListSailings(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sailings": sailings})
}

func decodeJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return false
	}
	return true
}

func (h *TripHandler) AdminCreateRoute(w http.ResponseWriter, r *http.Request) {
	var in domain.RouteInput
	if !decodeJSON(w, r, &in) {
		return
	}
	rt, err := h.svc.CreateRoute(r.Context(), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, rt)
}

func (h *TripHandler) AdminUpdateRoute(w http.ResponseWriter, r *http.Request) {
	var in domain.RouteInput
	if !decodeJSON(w, r, &in) {
		return
	}
	rt, err := h.svc.UpdateRoute(r.Context(), r.PathValue("id"), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, rt)
}

func (h *TripHandler) AdminDeleteRoute(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteRoute(r.Context(), r.PathValue("id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

func (h *TripHandler) AdminCreateSailing(w http.ResponseWriter, r *http.Request) {
	var in domain.SailingInput
	if !decodeJSON(w, r, &in) {
		return
	}
	s, err := h.svc.CreateSailing(r.Context(), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, s)
}

func (h *TripHandler) AdminUpdateSailing(w http.ResponseWriter, r *http.Request) {
	var in domain.SailingInput
	if !decodeJSON(w, r, &in) {
		return
	}
	s, err := h.svc.UpdateSailing(r.Context(), r.PathValue("id"), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, s)
}

func (h *TripHandler) AdminDeleteSailing(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteSailing(r.Context(), r.PathValue("id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}
