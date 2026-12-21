package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type StorageService struct {
	supabaseURL string
	serviceKey  string
	bucket      string
	httpClient  *http.Client
}

func NewStorageService(supabaseURL, serviceKey, bucket string) *StorageService {
	return &StorageService{
		supabaseURL: strings.TrimRight(supabaseURL, "/"),
		serviceKey:  serviceKey,
		bucket:      bucket,
		httpClient:  &http.Client{Timeout: 30 * time.Second},
	}
}

func extensionForContentType(contentType string) string {
	switch contentType {
	case "image/png":
		return "png"
	case "image/webp":
		return "webp"
	default:
		return "jpg"
	}
}

func (s *StorageService) UploadAvatar(ctx context.Context, userID, contentType string, data []byte) (string, error) {
	if s.supabaseURL == "" || s.serviceKey == "" {
		return "", errors.New("supabase storage credentials are not configured on server")
	}

	ext := extensionForContentType(contentType)
	objectPath := fmt.Sprintf("%s/avatar.%s", userID, ext)
	uploadURL := fmt.Sprintf("%s/storage/v1/object/%s/%s", s.supabaseURL, s.bucket, objectPath)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, uploadURL, bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+s.serviceKey)
	req.Header.Set("apikey", s.serviceKey)
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("x-upsert", "true")

	resp, err := s.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("storage upload failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return "", fmt.Errorf("storage upload returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	publicURL := fmt.Sprintf(
		"%s/storage/v1/object/public/%s/%s?t=%d",
		s.supabaseURL,
		s.bucket,
		objectPath,
		time.Now().Unix(),
	)
	return publicURL, nil
}
