package service

import (
	"testing"
	"time"

	"nyx-project/api/internal/domain"
)

func TestPromoCampaignOpen(t *testing.T) {
	now := time.Now()
	future := now.Add(24 * time.Hour)
	past := now.Add(-24 * time.Hour)

	if promoCampaignOpen(nil, now) {
		t.Fatal("nil promo harus false")
	}
	if promoCampaignOpen(&domain.Promotion{Active: false}, now) {
		t.Fatal("promo nonaktif harus false")
	}
	if promoCampaignOpen(&domain.Promotion{Active: true, ValidFrom: &future}, now) {
		t.Fatal("promo belum mulai harus false")
	}
	if promoCampaignOpen(&domain.Promotion{Active: true, ValidUntil: &past}, now) {
		t.Fatal("promo kedaluwarsa harus false")
	}
	if !promoCampaignOpen(&domain.Promotion{Active: true}, now) {
		t.Fatal("promo aktif tanpa window harus true")
	}
}

func TestValidRouteID(t *testing.T) {
	valid := []string{"bandaaceh-sabang", "rt-a-1", "a", "route-123"}
	for _, id := range valid {
		if !validRouteID(id) {
			t.Errorf("route id valid ditolak: %q", id)
		}
	}
	invalid := []string{"", "Route-ID", "route_id", "route id", "../../etc", string(make([]byte, 65))}
	for _, id := range invalid {
		if validRouteID(id) {
			t.Errorf("route id invalid diterima: %q", id)
		}
	}
}

func TestParseTimePtr(t *testing.T) {
	// Kosong → nil
	p, err := parseTimePtr("", false)
	if err != nil || p != nil {
		t.Fatal("string kosong harus nil tanpa error")
	}
	// Tanggal saja → parse OK
	p, err = parseTimePtr("2026-01-15", false)
	if err != nil || p == nil {
		t.Fatal("tanggal YYYY-MM-DD harus parse")
	}
	// RFC3339 → parse OK
	p, err = parseTimePtr("2026-01-15T10:00:00Z", false)
	if err != nil || p == nil {
		t.Fatal("RFC3339 harus parse")
	}
	// Sampah → error
	if _, err = parseTimePtr("bukan-tanggal", false); err == nil {
		t.Fatal("input sampah harus error")
	}
}
