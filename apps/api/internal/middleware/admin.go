package middleware

import (
	"context"
	"crypto/subtle"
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

// AdminAPIKeyOr membungkus endpoint admin dengan dua jalur auth:
// request dengan header "X-Admin-Key" yang cocok salah satu key di map
// (constant-time compare) langsung ke handler — untuk integrasi sistem
// eksternal yang auth-nya di luar Supabase. Nilai map = identitas
// operator, di-inject sebagai AuthUser supaya audit "siapa scan apa"
// bisa ditelusuri. Request tanpa key cocok diteruskan ke fallback
// (biasanya rantai authMW + AdminOnly seperti biasa).
func AdminAPIKeyOr(keys map[string]string, handler, fallback http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got := r.Header.Get("X-Admin-Key")
		if got != "" {
			for k, operator := range keys {
				if subtle.ConstantTimeCompare([]byte(got), []byte(k)) == 1 {
					ctx := context.WithValue(r.Context(), UserContextKey, AuthUser{
						ID:    operator,
						Email: operator + "@external",
						Role:  "admin",
					})
					handler.ServeHTTP(w, r.WithContext(ctx))
					return
				}
			}
		}
		fallback.ServeHTTP(w, r)
	})
}
