package middleware

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

type contextKey string

const UserContextKey contextKey = "supabaseUser"

type AuthUser struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Role  string `json:"role"`
}

var (
	jwksMu    sync.RWMutex
	jwksKeys  = map[string]*ecdsa.PublicKey{}
	jwksExp   time.Time
	jwksFetch sync.Mutex // singleflight — rotasi key tidak men-stampede endpoint JWKS
)

func writeAuthError(w http.ResponseWriter, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusUnauthorized)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

func getECKey(sbURL, kid string) (*ecdsa.PublicKey, error) {
	jwksMu.RLock()
	k, ok := jwksKeys[kid]
	valid := time.Now().Before(jwksExp)
	jwksMu.RUnlock()
	if ok && valid {
		return k, nil
	}

	// Singleflight: hanya satu goroutine yang fetch JWKS; yang lain menunggu
	// lalu membaca cache hasil fetch tersebut.
	jwksFetch.Lock()
	defer jwksFetch.Unlock()

	// Setelah menunggu, cek ulang — goroutine lain mungkin sudah refresh.
	jwksMu.RLock()
	k, ok = jwksKeys[kid]
	valid = time.Now().Before(jwksExp)
	jwksMu.RUnlock()
	if ok && valid {
		return k, nil
	}

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Get(strings.TrimRight(sbURL, "/") + "/auth/v1/.well-known/jwks.json")
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	var doc struct {
		Keys []struct {
			Kid string `json:"kid"`
			Kty string `json:"kty"`
			Crv string `json:"crv"`
			X   string `json:"x"`
			Y   string `json:"y"`
		} `json:"keys"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&doc); err != nil {
		return nil, err
	}

	jwksMu.Lock()
	defer jwksMu.Unlock()
	jwksKeys = map[string]*ecdsa.PublicKey{}
	for _, j := range doc.Keys {
		if j.Kty == "EC" && j.Crv == "P-256" {
			xb, err1 := base64.RawURLEncoding.DecodeString(j.X)
			yb, err2 := base64.RawURLEncoding.DecodeString(j.Y)
			if err1 == nil && err2 == nil {
				jwksKeys[j.Kid] = &ecdsa.PublicKey{
					Curve: elliptic.P256(),
					X:     new(big.Int).SetBytes(xb),
					Y:     new(big.Int).SetBytes(yb),
				}
			}
		}
	}
	jwksExp = time.Now().Add(10 * time.Minute)

	k, ok = jwksKeys[kid]
	if !ok {
		return nil, errors.New("kid not found in jwks")
	}
	return k, nil
}

func SupabaseJWT(secret, sbURL string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := r.Header.Get("Authorization")
			if !strings.HasPrefix(h, "Bearer ") {
				writeAuthError(w, "missing bearer token")
				return
			}

			rawToken := strings.TrimPrefix(h, "Bearer ")
			tok, err := jwt.Parse(rawToken, func(t *jwt.Token) (any, error) {
				if _, ok := t.Method.(*jwt.SigningMethodECDSA); ok {
					kid, _ := t.Header["kid"].(string)
					return getECKey(sbURL, kid)
				}
				if _, ok := t.Method.(*jwt.SigningMethodHMAC); ok {
					return []byte(secret), nil
				}
				return nil, jwt.ErrSignatureInvalid
			})
			if err != nil || !tok.Valid {
				writeAuthError(w, "invalid token")
				return
			}

			c, ok := tok.Claims.(jwt.MapClaims)
			if !ok {
				writeAuthError(w, "invalid claims")
				return
			}

			sub, _ := c["sub"].(string)
			email, _ := c["email"].(string)
			role, _ := c["role"].(string)
			if sub == "" {
				writeAuthError(w, "missing subject claim")
				return
			}

			ctx := context.WithValue(r.Context(), UserContextKey, AuthUser{
				ID:    sub,
				Email: email,
				Role:  role,
			})
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}
