package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// FCM — Firebase Cloud Messaging HTTP v1 API.
// Auth: OAuth2 service account (JWT bearer → access token, di-cache).
// Jika kredensial kosong → Enabled()=false dan semua kirim di-skip.
type FCM struct {
	projectID   string
	clientEmail string
	privateKey  string

	mu        sync.Mutex
	token     string
	tokenExp  time.Time
	http      *http.Client
}

func NewFCM(projectID, clientEmail, privateKey string) *FCM {
	return &FCM{
		projectID:   strings.TrimSpace(projectID),
		clientEmail: strings.TrimSpace(clientEmail),
		privateKey:  privateKey,
		http:        &http.Client{Timeout: 10 * time.Second},
	}
}

func (f *FCM) Enabled() bool {
	return f.projectID != "" && f.clientEmail != "" && f.privateKey != ""
}

func (f *FCM) Name() string { return "fcm" }

// ErrTokenInvalid — token device sudah tidak valid di FCM (uninstalled/
// refresh). Caller harus menghapus token dari DB agar tidak retry selamanya.
var ErrTokenInvalid = errors.New("fcm: device token tidak valid")

type fcmTokenResp struct {
	AccessToken string `json:"access_token"`
	ExpiresIn   int    `json:"expires_in"`
}

// accessToken mengambil/meng-cache OAuth2 access token service account.
func (f *FCM) accessToken(ctx context.Context) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.token != "" && time.Now().Before(f.tokenExp.Add(-60*time.Second)) {
		return f.token, nil
	}

	key, err := jwt.ParseRSAPrivateKeyFromPEM([]byte(f.privateKey))
	if err != nil {
		return "", fmt.Errorf("fcm private key: %w", err)
	}
	now := time.Now()
	claims := jwt.MapClaims{
		"iss":   f.clientEmail,
		"scope": "https://www.googleapis.com/auth/firebase.messaging",
		"aud":   "https://oauth2.googleapis.com/token",
		"iat":   now.Unix(),
		"exp":   now.Add(time.Hour).Unix(),
	}
	signed, err := jwt.NewWithClaims(jwt.SigningMethodRS256, claims).SignedString(key)
	if err != nil {
		return "", err
	}

	form := url.Values{
		"grant_type": {"urn:ietf:params:oauth:grant-type:jwt-bearer"},
		"assertion":  {signed},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		"https://oauth2.googleapis.com/token",
		strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := f.http.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("fcm oauth %d: %s", res.StatusCode, string(body))
	}
	var tr fcmTokenResp
	if err := json.Unmarshal(body, &tr); err != nil || tr.AccessToken == "" {
		return "", errors.New("fcm oauth: token kosong")
	}
	f.token = tr.AccessToken
	f.tokenExp = now.Add(time.Duration(tr.ExpiresIn) * time.Second)
	return f.token, nil
}

// Send mengirim notifikasi ke satu device token FCM.
// data opsional (map string→string) untuk deep-link saat notif diklik.
func (f *FCM) Send(ctx context.Context, deviceToken, title, body string, data map[string]string) error {
	if !f.Enabled() {
		return nil // fitur nonaktif — skip diam-diam
	}
	at, err := f.accessToken(ctx)
	if err != nil {
		return err
	}
	msg := map[string]any{
		"message": map[string]any{
			"token": deviceToken,
			"notification": map[string]string{
				"title": title,
				"body":  body,
			},
		},
	}
	if len(data) > 0 {
		msg["message"].(map[string]any)["data"] = data
	}
	payload, _ := json.Marshal(msg)
	url := fmt.Sprintf("https://fcm.googleapis.com/v1/projects/%s/messages:send", f.projectID)

	// Retry 1x untuk error transient (network/5xx). Token invalid
	// (404/UNREGISTERED) tidak di-retry — langsung lapor ke caller.
	var res *http.Response
	var respBody []byte
	for attempt := 0; attempt < 2; attempt++ {
		if attempt > 0 {
			time.Sleep(500 * time.Millisecond)
		}
		var req *http.Request
		req, err = http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(payload))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+at)
		res, err = f.http.Do(req)
		if err != nil {
			continue // network error → retry
		}
		respBody, _ = io.ReadAll(io.LimitReader(res.Body, 1<<20))
		res.Body.Close()
		if res.StatusCode < 500 {
			break // 4xx final (termasuk token invalid), 2xx sukses
		}
		// 5xx → retry sekali
	}
	if err != nil {
		return err
	}
	if res.StatusCode == http.StatusOK {
		return nil
	}
	if res.StatusCode == http.StatusNotFound ||
		strings.Contains(string(respBody), "UNREGISTERED") ||
		strings.Contains(string(respBody), "INVALID_ARGUMENT") && strings.Contains(string(respBody), "token") {
		return ErrTokenInvalid
	}
	return fmt.Errorf("fcm send %d: %s", res.StatusCode, string(respBody))
}
