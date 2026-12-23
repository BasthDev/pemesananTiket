package handler

import (
	"encoding/json"
	"net/http"

	"nyx-project/api/internal/service"
)

type CheckinHandler struct {
	svc *service.BookingService
}

func NewCheckinHandler(svc *service.BookingService) *CheckinHandler {
	return &CheckinHandler{svc: svc}
}

type scanRequest struct {
	QR string `json:"qr"`
}

// Scan — POST /api/v1/checkin/scan (admin only).
// Menerima payload QR e-tiket mentah, mengembalikan status + data penumpang
// untuk leg yang sesuai (outbound hanya penjemputan pergi, return hanya pulang).
func (h *CheckinHandler) Scan(w http.ResponseWriter, r *http.Request) {
	var in scanRequest
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.QR == "" {
		writeError(w, http.StatusBadRequest, "field qr wajib diisi")
		return
	}
	res, err := h.svc.ScanTicket(r.Context(), in.QR)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}
