package handler

import (
	"encoding/json"
	"net/http"

	"nyx-project/api/internal/middleware"
	"nyx-project/api/internal/service"
)

type NotificationHandler struct {
	svc *service.NotificationService
}

func NewNotificationHandler(svc *service.NotificationService) *NotificationHandler {
	return &NotificationHandler{svc: svc}
}

type deviceTokenInput struct {
	Token    string `json:"token"`
	Platform string `json:"platform"`
}

func authUser(w http.ResponseWriter, r *http.Request) (middleware.AuthUser, bool) {
	u, ok := r.Context().Value(middleware.UserContextKey).(middleware.AuthUser)
	if !ok || u.ID == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"error":"unauthorized"}`))
		return middleware.AuthUser{}, false
	}
	return u, true
}

// RegisterDevice — POST /api/v1/notifications/devices
// Daftarkan FCM token device user yang sedang login.
func (h *NotificationHandler) RegisterDevice(w http.ResponseWriter, r *http.Request) {
	u, ok := authUser(w, r)
	if !ok {
		return
	}
	var in deviceTokenInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Token == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"token wajib diisi"}`))
		return
	}
	if in.Platform == "" {
		in.Platform = "android"
	}
	if err := h.svc.RegisterDevice(r.Context(), u.ID, in.Token, in.Platform); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"error":"gagal mendaftarkan device"}`))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(`{"status":"ok","enabled":` + boolJSON(h.svc.Enabled()) + `}`))
}

// UnregisterDevice — DELETE /api/v1/notifications/devices
// Hapus token device (logout / token revoked).
func (h *NotificationHandler) UnregisterDevice(w http.ResponseWriter, r *http.Request) {
	u, ok := authUser(w, r)
	if !ok {
		return
	}
	var in deviceTokenInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Token == "" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"token wajib diisi"}`))
		return
	}
	if err := h.svc.UnregisterDevice(r.Context(), u.ID, in.Token); err != nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"error":"gagal menghapus device"}`))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write([]byte(`{"status":"ok"}`))
}

func boolJSON(b bool) string {
	if b {
		return "true"
	}
	return "false"
}
