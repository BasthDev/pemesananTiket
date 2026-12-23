package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const testSecret = "test-jwt-secret-123"
const testSBURL = "https://example.supabase.co"

func okHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
}

func makeHS256(t *testing.T, secret string, claims jwt.MapClaims) string {
	t.Helper()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	s, err := tok.SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return s
}

func validClaims() jwt.MapClaims {
	return jwt.MapClaims{
		"sub":   "user-1",
		"email": "u@x.com",
		"iss":   testSBURL + "/auth/v1",
		"aud":   jwt.ClaimStrings{"authenticated"},
		"exp":   time.Now().Add(time.Hour).Unix(),
	}
}

func doReq(t *testing.T, mw http.Handler, token string) int {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api", nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	mw.ServeHTTP(rec, req)
	return rec.Code
}

func TestJWTMissingToken(t *testing.T) {
	mw := SupabaseJWT(testSecret, testSBURL)(okHandler())
	if code := doReq(t, mw, ""); code != http.StatusUnauthorized {
		t.Fatalf("tanpa token harus 401, dapat %d", code)
	}
}

func TestJWTHS256Valid(t *testing.T) {
	mw := SupabaseJWT(testSecret, testSBURL)(okHandler())
	tok := makeHS256(t, testSecret, validClaims())
	if code := doReq(t, mw, tok); code != http.StatusOK {
		t.Fatalf("token HS256 valid harus 200, dapat %d", code)
	}
}

func TestJWTHS256EmptySecretRejected(t *testing.T) {
	// Secret kosong → token HS256 (signed dengan kunci kosong) harus ditolak.
	mw := SupabaseJWT("", testSBURL)(okHandler())
	tok := makeHS256(t, "", validClaims())
	if code := doReq(t, mw, tok); code != http.StatusUnauthorized {
		t.Fatalf("secret kosong + HS256 harus 401, dapat %d", code)
	}
}

func TestJWTWrongSecret(t *testing.T) {
	mw := SupabaseJWT(testSecret, testSBURL)(okHandler())
	tok := makeHS256(t, "kunci-lain", validClaims())
	if code := doReq(t, mw, tok); code != http.StatusUnauthorized {
		t.Fatalf("signature salah harus 401, dapat %d", code)
	}
}

func TestJWTWrongIssuer(t *testing.T) {
	mw := SupabaseJWT(testSecret, testSBURL)(okHandler())
	claims := validClaims()
	claims["iss"] = "https://project-lain.supabase.co/auth/v1"
	tok := makeHS256(t, testSecret, claims)
	if code := doReq(t, mw, tok); code != http.StatusUnauthorized {
		t.Fatalf("issuer salah harus 401, dapat %d", code)
	}
}

func TestJWTWrongAudience(t *testing.T) {
	mw := SupabaseJWT(testSecret, testSBURL)(okHandler())
	claims := validClaims()
	claims["aud"] = jwt.ClaimStrings{"service_role"}
	tok := makeHS256(t, testSecret, claims)
	if code := doReq(t, mw, tok); code != http.StatusUnauthorized {
		t.Fatalf("audience service_role harus 401, dapat %d", code)
	}
}

func TestJWTAlgNoneRejected(t *testing.T) {
	// alg "none" tidak boleh pernah diterima.
	mw := SupabaseJWT(testSecret, testSBURL)(okHandler())
	tok := jwt.NewWithClaims(jwt.SigningMethodNone, validClaims())
	s, err := tok.SignedString(jwt.UnsafeAllowNoneSignatureType)
	if err != nil {
		t.Fatalf("sign none: %v", err)
	}
	if code := doReq(t, mw, s); code != http.StatusUnauthorized {
		t.Fatalf("alg none harus 401, dapat %d", code)
	}
}

func TestJWTExpired(t *testing.T) {
	mw := SupabaseJWT(testSecret, testSBURL)(okHandler())
	claims := validClaims()
	claims["exp"] = time.Now().Add(-time.Hour).Unix()
	tok := makeHS256(t, testSecret, claims)
	if code := doReq(t, mw, tok); code != http.StatusUnauthorized {
		t.Fatalf("token expired harus 401, dapat %d", code)
	}
}
