package handler

import (
	"net/http"

	"nyx-project/api/internal/domain"
	"nyx-project/api/internal/service"
)

// ContentHandler — banners, ports, vessels.
// Public: GET list (active saja). Admin: CRUD penuh via /admin/*.
type ContentHandler struct {
	svc *service.ContentService
}

func NewContentHandler(svc *service.ContentService) *ContentHandler {
	return &ContentHandler{svc: svc}
}

// ---------- Public ----------

func (h *ContentHandler) ListBanners(w http.ResponseWriter, r *http.Request) {
	if _, ok := currentUser(w, r); !ok {
		return
	}
	items, err := h.svc.ListBanners(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"banners": items})
}

func (h *ContentHandler) ListPorts(w http.ResponseWriter, r *http.Request) {
	if _, ok := currentUser(w, r); !ok {
		return
	}
	items, err := h.svc.ListPorts(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ports": items})
}

func (h *ContentHandler) ListVessels(w http.ResponseWriter, r *http.Request) {
	if _, ok := currentUser(w, r); !ok {
		return
	}
	items, err := h.svc.ListVessels(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"vessels": items})
}

// ---------- Admin: Banners ----------

func (h *ContentHandler) AdminListBanners(w http.ResponseWriter, r *http.Request) {
	items, err := h.svc.AdminListBanners(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"banners": items})
}

func (h *ContentHandler) AdminSaveBanner(w http.ResponseWriter, r *http.Request) {
	var in domain.BannerInput
	if !decodeJSON(w, r, &in) {
		return
	}
	b, err := h.svc.SaveBanner(r.Context(), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

func (h *ContentHandler) AdminDeleteBanner(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteBanner(r.Context(), r.PathValue("id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

// ---------- Admin: Ports ----------

func (h *ContentHandler) AdminListPorts(w http.ResponseWriter, r *http.Request) {
	items, err := h.svc.AdminListPorts(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ports": items})
}

func (h *ContentHandler) AdminSavePort(w http.ResponseWriter, r *http.Request) {
	var in domain.PortInput
	if !decodeJSON(w, r, &in) {
		return
	}
	p, err := h.svc.SavePort(r.Context(), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (h *ContentHandler) AdminDeletePort(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeletePort(r.Context(), r.PathValue("id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

// ---------- Admin: Vessels ----------

func (h *ContentHandler) AdminListVessels(w http.ResponseWriter, r *http.Request) {
	items, err := h.svc.AdminListVessels(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"vessels": items})
}

func (h *ContentHandler) AdminSaveVessel(w http.ResponseWriter, r *http.Request) {
	var in domain.VesselInput
	if !decodeJSON(w, r, &in) {
		return
	}
	v, err := h.svc.SaveVessel(r.Context(), &in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func (h *ContentHandler) AdminDeleteVessel(w http.ResponseWriter, r *http.Request) {
	if err := h.svc.DeleteVessel(r.Context(), r.PathValue("id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}
