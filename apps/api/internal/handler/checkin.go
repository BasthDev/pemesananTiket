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
	QR     string `json:"qr"`
	DryRun bool   `json:"dry_run"`
}

// Scan — POST /api/v1/checkin/scan (admin only).
// Menerima payload QR e-tiket mentah, mengembalikan status + data penumpang
// untuk leg yang sesuai (outbound hanya penjemputan pergi, return hanya pulang).
// dry_run=true → preview saja (validasi penuh, tanpa menandai tiket terpakai);
// panggil ulang tanpa dry_run untuk benar-benar mengaktifkan.
func (h *CheckinHandler) Scan(w http.ResponseWriter, r *http.Request) {
	var in scanRequest
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.QR == "" {
		writeError(w, http.StatusBadRequest, "field qr wajib diisi")
		return
	}
	res, err := h.svc.ScanTicket(r.Context(), in.QR, in.DryRun)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}
