package middleware

import (
	"encoding/json"
	"net/http"
)

// AdminOnly membatasi endpoint ke user yang emailnya terdaftar di
// ADMIN_EMAILS. Pasang DI DALAM authMW (butuh AuthUser di context).
func AdminOnly(emails []string) func(http.Handler) http.Handler {
	allowed := make(map[string]bool, len(emails))
	for _, e := range emails {
		allowed[e] = true
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u, ok := r.Context().Value(UserContextKey).(AuthUser)
			if !ok || !allowed[u.Email] {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusForbidden)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "admin only"})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
