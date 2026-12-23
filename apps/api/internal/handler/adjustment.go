package handler

import (
	"encoding/json"
	"net/http"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/service"
)

type AdjustmentHandler struct {
	svc *service.AdjustmentService
}

func NewAdjustmentHandler(svc *service.AdjustmentService) *AdjustmentHandler {
	return &AdjustmentHandler{svc: svc}
}

// Quote body: {"type":"refund"|"reschedule"|"upgrade", ...fields target}.
type quoteRequest struct {
	Type                string  `json:"type"`
	SailingID           string  `json:"sailing_id"`
	DepartureDate       string  `json:"departure_date"`
	ReturnSailingID     *string `json:"return_sailing_id"`
	ReturnDepartureDate *string `json:"return_departure_date"`
	Class               string  `json:"class"`
}

func (h *AdjustmentHandler) Quote(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	var in quoteRequest
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	bookingID := r.PathValue("id")
	var res *service.QuoteResult
	var err error
	switch in.Type {
	case "refund":
		res, err = h.svc.QuoteRefund(r.Context(), u.ID, bookingID)
	case "reschedule":
		res, err = h.svc.QuoteReschedule(r.Context(), u.ID, bookingID, domain.RescheduleInput{
			SailingID: in.SailingID, DepartureDate: in.DepartureDate,
			ReturnSailingID: in.ReturnSailingID, ReturnDepartureDate: in.ReturnDepartureDate,
		})
	case "upgrade":
		res, err = h.svc.QuoteClassChange(r.Context(), u.ID, bookingID, domain.ClassChangeInput{Class: in.Class})
	default:
		writeError(w, http.StatusBadRequest, "type harus refund|reschedule|upgrade")
		return
	}
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *AdjustmentHandler) Refund(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	res, err := h.svc.RequestRefund(r.Context(), u.ID, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *AdjustmentHandler) Reschedule(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	var in domain.RescheduleInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	res, err := h.svc.RequestReschedule(r.Context(), u.ID, r.PathValue("id"), u.Email, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *AdjustmentHandler) Upgrade(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	var in domain.ClassChangeInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json body")
		return
	}
	res, err := h.svc.RequestClassChange(r.Context(), u.ID, r.PathValue("id"), u.Email, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *AdjustmentHandler) ListAdjustments(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	adjs, err := h.svc.ListByBooking(r.Context(), u.ID, r.PathValue("id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"adjustments": adjs})
}

// Cancel membatalkan adjustment awaiting_payment — charge pending
// di-expire dan booking dibebaskan untuk perubahan baru.
func (h *AdjustmentHandler) Cancel(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	adj, err := h.svc.CancelAdjustment(r.Context(), u.ID, r.PathValue("aid"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"adjustment": adj})
}

// Pay melanjutkan pembayaran selisih untuk adjustment awaiting_payment.
func (h *AdjustmentHandler) Pay(w http.ResponseWriter, r *http.Request) {
	u, ok := currentUser(w, r)
	if !ok {
		return
	}
	var in struct {
		ReturnURL string `json:"return_url"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeError(w, http.StatusBadRequest, "invalid json body")
			return
		}
	}
	res, err := h.svc.PayAdjustment(r.Context(), u.ID, r.PathValue("aid"), in.ReturnURL)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}
