package service

import (
	"context"
	"errors"
	"log"
	"sync"

	"nyx-project/api/internal/gateway"
	"nyx-project/api/internal/repository"
)

// NotificationService — push notification via FCM.
// Jika FCM tidak terkonfigurasi (env kosong) semua operasi no-op,
// sehingga fitur bisa di-skip total saat release tanpa Firebase.
type NotificationService struct {
	tokens *repository.DeviceTokenRepository
	fcm    *gateway.FCM
}

func NewNotificationService(tokens *repository.DeviceTokenRepository, fcm *gateway.FCM) *NotificationService {
	return &NotificationService{tokens: tokens, fcm: fcm}
}

func (s *NotificationService) Enabled() bool { return s.fcm.Enabled() }

func (s *NotificationService) RegisterDevice(ctx context.Context, userID, token, platform string) error {
	if token == "" {
		return nil
	}
	return s.tokens.Upsert(ctx, userID, token, platform)
}

func (s *NotificationService) UnregisterDevice(ctx context.Context, userID, token string) error {
	if token == "" {
		return nil
	}
	return s.tokens.DeleteByToken(ctx, userID, token)
}

// SendToUser mengirim push ke semua device user. Async — tidak memblokir
// flow utama; error hanya di-log.
func (s *NotificationService) SendToUser(userID, title, body string, data map[string]string) {
	if !s.Enabled() {
		return
	}
	go func() {
		ctx := context.Background()
		tokens, err := s.tokens.TokensByUser(ctx, userID)
		if err != nil || len(tokens) == 0 {
			return
		}
		var wg sync.WaitGroup
		for _, t := range tokens {
			wg.Add(1)
			go func(tok string) {
				defer wg.Done()
				err := s.fcm.Send(ctx, tok, title, body, data)
				switch {
				case err == nil:
				case errors.Is(err, gateway.ErrTokenInvalid):
					// Token mati (app uninstall/token refresh) — bersihkan
					// dari DB agar tidak terus dikirimi.
					if derr := s.tokens.DeleteByTokenValue(ctx, tok); derr != nil {
						log.Printf("[notif] gagal hapus token invalid: %v", derr)
					}
				default:
					log.Printf("[notif] fcm send gagal user=%s: %v", userID, err)
				}
			}(t)
		}
		wg.Wait()
	}()
}
