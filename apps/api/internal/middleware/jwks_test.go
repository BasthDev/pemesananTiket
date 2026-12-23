package middleware

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

// resetJWKS mengembalikan state cache ke kosong — test berada di package
// yang sama sehingga boleh menyentuh variabel internal.
func resetJWKS() {
	jwksMu.Lock()
	jwksKeys = map[string]*ecdsa.PublicKey{}
	jwksExp = time.Time{}
	jwksFetched = time.Time{}
	jwksMu.Unlock()
}

// ageJWKSFetched memundurkan timestamp fetch melewati window negative
// cache — mensimulasikan "sudah lama tidak fetch".
func ageJWKSFetched() {
	jwksMu.Lock()
	jwksFetched = time.Now().Add(-jwksRefetchMinInterval - time.Second)
	jwksMu.Unlock()
}

func pad32(b []byte) []byte {
	out := make([]byte, 32)
	copy(out[32-len(b):], b)
	return out
}

// jwksServer membuat httptest server yang menyajikan satu key EC P-256
// dan menghitung jumlah request masuk.
func jwksServer(t *testing.T, kid string) (*httptest.Server, *ecdsa.PublicKey, *atomic.Int64) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	var hits atomic.Int64
	doc, _ := json.Marshal(map[string]any{
		"keys": []map[string]string{{
			"kty": "EC", "crv": "P-256", "kid": kid,
			"x": base64.RawURLEncoding.EncodeToString(pad32(key.X.Bytes())),
			"y": base64.RawURLEncoding.EncodeToString(pad32(key.Y.Bytes())),
		}},
	})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(doc)
	}))
	t.Cleanup(srv.Close)
	return srv, &key.PublicKey, &hits
}

func TestGetECKeyCachesAndNegativeCaches(t *testing.T) {
	resetJWKS()
	srv, pub, hits := jwksServer(t, "kid-1")

	// kid dikenal → fetch sekali, return key.
	k, err := getECKey(srv.URL, "kid-1")
	if err != nil {
		t.Fatalf("getECKey kid-1: %v", err)
	}
	if k.X.Cmp(pub.X) != 0 || k.Y.Cmp(pub.Y) != 0 {
		t.Fatal("key yang dikembalikan bukan key JWKS")
	}
	if hits.Load() != 1 {
		t.Fatalf("fetch JWKS harus 1x, dapat %d", hits.Load())
	}

	// kid yang sama lagi → cache, tanpa fetch baru.
	if _, err := getECKey(srv.URL, "kid-1"); err != nil {
		t.Fatalf("getECKey cached: %v", err)
	}
	if hits.Load() != 1 {
		t.Fatalf("cache hit tidak boleh fetch, hits=%d", hits.Load())
	}

	// JWKS baru saja di-fetch (<60dtk) → kid asing ditolak LANGSUNG tanpa
	// fetch (negative cache).
	if _, err := getECKey(srv.URL, "kid-hantu"); err == nil {
		t.Fatal("kid asing harus error")
	}
	if hits.Load() != 1 {
		t.Fatalf("negative cache gagal — JWKS di-fetch untuk kid asing, hits=%d", hits.Load())
	}

	// Setelah window negative cache, kid asing boleh memicu fetch ulang
	// (rotasi key legit tertangani) — tapi hanya sekali.
	ageJWKSFetched()
	if _, err := getECKey(srv.URL, "kid-hantu"); err == nil {
		t.Fatal("kid asing harus error")
	}
	if hits.Load() != 2 {
		t.Fatalf("setelah window harus fetch ulang sekali, hits=%d", hits.Load())
	}
	for i := 0; i < 5; i++ {
		if _, err := getECKey(srv.URL, "kid-hantu"); err == nil {
			t.Fatal("kid asing harus error")
		}
	}
	if hits.Load() != 2 {
		t.Fatalf("negative cache pasca-fetch gagal, hits=%d", hits.Load())
	}
}

func TestGetECKeyRecoversNewKid(t *testing.T) {
	resetJWKS()
	srv, _, hits := jwksServer(t, "kid-baru")

	// Simulasikan cache berisi kid lama hasil fetch <60dtk lalu.
	jwksMu.Lock()
	jwksKeys["kid-lama"] = &ecdsa.PublicKey{Curve: elliptic.P256(), X: big.NewInt(1), Y: big.NewInt(1)}
	jwksExp = time.Now().Add(10 * time.Minute)
	jwksFetched = time.Now()
	jwksMu.Unlock()

	// kid baru (rotasi) saat negative window aktif → ditolak tanpa fetch.
	if _, err := getECKey(srv.URL, "kid-baru"); err == nil {
		t.Fatal("kid baru dalam window harus ditolak")
	}
	if hits.Load() != 0 {
		t.Fatalf("negative cache harus menahan fetch, hits=%d", hits.Load())
	}

	// Setelah window, rotasi legit tetap tertangani — fetch ulang dan
	// kid baru ditemukan.
	ageJWKSFetched()
	k, err := getECKey(srv.URL, "kid-baru")
	if err != nil {
		t.Fatalf("kid baru setelah window harus ditemukan: %v", err)
	}
	if k == nil {
		t.Fatal("key nil")
	}
	if hits.Load() != 1 {
		t.Fatalf("rotasi harus memicu fetch ulang, hits=%d", hits.Load())
	}
}
