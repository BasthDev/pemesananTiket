package service

import (
	"errors"
	"testing"
	"time"

	"nyx-project/api/internal/domain"
)

func f64(v float64) *float64 { return &v }
func strp(v string) *string  { return &v }

// ---------- booking: diskon & ID ----------

func TestApplyBookingDiscount(t *testing.T) {
	cases := []struct {
		name     string
		total    int
		discType *string
		discVal  *float64
		want     int
	}{
		{"tanpa diskon (nil type)", 10000, nil, f64(10), 10000},
		{"tanpa diskon (nil value)", 10000, strp("percent"), nil, 10000},
		{"value nol", 10000, strp("percent"), f64(0), 10000},
		{"value negatif diabaikan", 10000, strp("percent"), f64(-5), 10000},
		{"percent 10%", 10000, strp("percent"), f64(10), 9000},
		{"percent 50%", 10000, strp("percent"), f64(50), 5000},
		{"percent >100% clamp ke 0", 10000, strp("percent"), f64(150), 0},
		{"fixed IDR", 10000, strp("fixed"), f64(2500), 7500},
		{"fixed > total clamp ke 0", 10000, strp("fixed"), f64(99999), 0},
		{"pembulatan setengah ke atas", 999, strp("percent"), f64(50), 500},
	}
	for _, c := range cases {
		if got := applyBookingDiscount(c.total, c.discType, c.discVal); got != c.want {
			t.Errorf("%s: applyBookingDiscount(%d)=%d want %d", c.name, c.total, got, c.want)
		}
	}
}

func TestUniqueSortedIDs(t *testing.T) {
	got := uniqueSortedIDs("b", "a", "b", "", "a", "c")
	want := []string{"a", "b", "c"}
	if len(got) != len(want) {
		t.Fatalf("uniqueSortedIDs=%v want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("uniqueSortedIDs=%v want %v", got, want)
		}
	}
	if got := uniqueSortedIDs(); len(got) != 0 {
		t.Fatalf("empty input harus return slice kosong, dapat %v", got)
	}
}

// ---------- adjustment: legTotal & voucher ----------

func TestLegTotal(t *testing.T) {
	sl := &domain.Sailing{
		Price:       10000,
		ClassPrices: map[string]int{"VIP": 25000},
		CapacityTotal: map[string]int{
			"EKONOMI": 10,
			"VIP":     4,
		},
	}
	if got, err := legTotal(sl, "EKONOMI", 3); err != nil || got != 30000 {
		t.Fatalf("EKONOMI×3 = %d, %v; want 30000", got, err)
	}
	if got, err := legTotal(sl, "VIP", 2); err != nil || got != 50000 {
		t.Fatalf("VIP×2 (class_prices) = %d, %v; want 50000", got, err)
	}
	if _, err := legTotal(sl, "SIAL", 1); !errors.Is(err, ErrInvalidClass) {
		t.Fatalf("kelas tak dikenal harus ErrInvalidClass, dapat %v", err)
	}
}

func TestVoucherDiscount(t *testing.T) {
	// free_ticket → total jadi 0
	red := &domain.PromoRedemption{BenefitType: "free_ticket"}
	if got := voucherDiscount(50000, red, &domain.Promotion{}); got != 0 {
		t.Fatalf("free_ticket harus return 0, dapat %d", got)
	}

	// discount: snapshot redemption dipakai dulu
	pct := "percent"
	red = &domain.PromoRedemption{
		BenefitType:   "discount",
		DiscountType:  &pct,
		DiscountValue: f64(25),
	}
	if got := voucherDiscount(40000, red, &domain.Promotion{}); got != 30000 {
		t.Fatalf("diskon 25%% dari 40000 = %d, want 30000", got)
	}

	// snapshot kosong → fallback ke field promo
	red = &domain.PromoRedemption{BenefitType: "discount"}
	fixed := "fixed"
	promo := &domain.Promotion{DiscountType: &fixed, DiscountValue: f64(5000)}
	if got := voucherDiscount(40000, red, promo); got != 35000 {
		t.Fatalf("fallback fixed 5000 dari 40000 = %d, want 35000", got)
	}

	// benefit_type kosong di redemption → default free_ticket → 0
	red = &domain.PromoRedemption{}
	if got := voucherDiscount(40000, red, &domain.Promotion{}); got != 0 {
		t.Fatalf("benefit kosong harus dianggap free_ticket → 0, dapat %d", got)
	}
}

// ---------- adjustment: jendela perubahan H-6 ----------

func TestChangeWindowOk(t *testing.T) {
	// Berangkat 2030-01-15 10:00 UTC → cutoff = 04:00 UTC.
	dep := "2030-01-15"
	tm := "10:00"

	before := time.Date(2030, 1, 15, 3, 59, 0, 0, time.UTC) // H-6:01 → boleh
	if !changeWindowOk(dep, tm, before) {
		t.Fatal("sebelum cutoff harus boleh")
	}
	at := time.Date(2030, 1, 15, 4, 0, 0, 0, time.UTC) // tepat cutoff → tidak boleh
	if changeWindowOk(dep, tm, at) {
		t.Fatal("tepat di cutoff harus ditolak (sebelum, bukan <=)")
	}
	after := time.Date(2030, 1, 15, 9, 0, 0, 0, time.UTC)
	if changeWindowOk(dep, tm, after) {
		t.Fatal("setelah cutoff harus ditolak")
	}
	if changeWindowOk("bukan-tanggal", tm, before) {
		t.Fatal("tanggal invalid harus false")
	}
}

func TestSailingOperatesOn(t *testing.T) {
	// 2030-01-14 adalah Senin (weekday=1).
	monday := time.Date(2030, 1, 14, 0, 0, 0, 0, time.UTC)
	now := time.Date(2030, 1, 14, 8, 0, 0, 0, time.UTC)

	// Hari operasional cocok
	sl := &domain.Sailing{DaysOfWeek: []int32{1, 3, 5}, DepartTime: "10:00"}
	if !sailingOperatesOn(sl, monday, now) {
		t.Fatal("Senin ada di days_of_week, jam belum lewat → harus true")
	}

	// Hari tidak ada di jadwal
	sl = &domain.Sailing{DaysOfWeek: []int32{2, 4, 6}, DepartTime: "10:00"}
	if sailingOperatesOn(sl, monday, now) {
		t.Fatal("Senin tidak ada di days_of_week → harus false")
	}

	// Days kosong = harian → selalu boleh (kecuali jam hari ini lewat)
	sl = &domain.Sailing{DepartTime: "23:59"}
	if !sailingOperatesOn(sl, monday, now) {
		t.Fatal("harian + jam belum lewat → true")
	}

	// Hari ini tapi jam berangkat sudah lewat → false
	sl = &domain.Sailing{DepartTime: "07:00"}
	if sailingOperatesOn(sl, monday, now) {
		t.Fatal("hari ini, jam berangkat 07:00 sudah lewat dari now 08:00 → false")
	}

	// Besok → jam tidak relevan
	tomorrow := monday.Add(24 * time.Hour)
	sl = &domain.Sailing{DepartTime: "07:00"}
	if !sailingOperatesOn(sl, tomorrow, now) {
		t.Fatal("besok → jam hari ini tidak berlaku → true")
	}
}

func TestDepartureTime(t *testing.T) {
	got, err := departureTime("2030-01-15", "10:30")
	if err != nil {
		t.Fatalf("departureTime error: %v", err)
	}
	want := time.Date(2030, 1, 15, 10, 30, 0, 0, time.UTC)
	if !got.Equal(want) {
		t.Fatalf("departureTime=%v want %v", got, want)
	}
	if _, err := departureTime("15/01/2030", "10:00"); err == nil {
		t.Fatal("format tanggal salah harus error")
	}
	// depart_time aneh → fallback jam 00:00, tetap valid
	got, err = departureTime("2030-01-15", "ngawur")
	if err != nil || got.Hour() != 0 {
		t.Fatalf("depart_time invalid fallback ke 00:00, dapat %v %v", got, err)
	}
}

// ---------- payment: refund key ----------

func TestRefundKey(t *testing.T) {
	k1 := refundKey("ORD-1", 0, 50000)
	if k1 != "ORD-1-r0-50000" {
		t.Fatalf("refundKey=%q", k1)
	}
	// Refund ke-2 (setelah refunded_amount bertambah) → key berbeda →
	// tidak dianggap duplikat oleh provider.
	if refundKey("ORD-1", 50000, 50000) == k1 {
		t.Fatal("refund kedua harus punya key berbeda")
	}
	// Retry refund yang sama → key identik → provider dedupe.
	if refundKey("ORD-1", 0, 50000) != k1 {
		t.Fatal("retry harus menghasilkan key yang sama (idempotent)")
	}
}

// ---------- promotion: TTL & benefit ----------

func TestPromoVoucherTTL(t *testing.T) {
	if got := promoVoucherTTL(&domain.Promotion{}); got != redeemDuration {
		t.Fatalf("default TTL harus redeemDuration (%v), dapat %v", redeemDuration, got)
	}
	days := 7
	p := &domain.Promotion{RedeemValidityDays: &days}
	if got := promoVoucherTTL(p); got != 7*24*time.Hour {
		t.Fatalf("TTL custom 7 hari = %v, want %v", got, 7*24*time.Hour)
	}
	zero := 0
	p = &domain.Promotion{RedeemValidityDays: &zero}
	if got := promoVoucherTTL(p); got != redeemDuration {
		t.Fatal("hari=0 harus fallback ke default")
	}
}

func TestPromoBenefit(t *testing.T) {
	bt, _, _ := promoBenefit(&domain.Promotion{})
	if bt != "free_ticket" {
		t.Fatalf("benefit kosong harus default free_ticket, dapat %q", bt)
	}
	pct := "percent"
	bt, dt, dv := promoBenefit(&domain.Promotion{BenefitType: "discount", DiscountType: &pct, DiscountValue: f64(10)})
	if bt != "discount" || dt == nil || *dt != "percent" || dv == nil || *dv != 10 {
		t.Fatalf("promoBenefit discount salah: %q %v %v", bt, dt, dv)
	}
}

// ---------- trip: validasi input admin ----------

func TestParseClock(t *testing.T) {
	if got, err := parseClock("10:00"); err != nil || got != "10:00:00" {
		t.Fatalf("parseClock 10:00 = %q, %v", got, err)
	}
	if got, err := parseClock("10:00:30"); err != nil || got != "10:00:30" {
		t.Fatalf("parseClock 10:00:30 = %q, %v", got, err)
	}
	for _, bad := range []string{"25:00", "10:60", "abc", "10", ""} {
		if _, err := parseClock(bad); err == nil {
			t.Fatalf("parseClock(%q) harus error", bad)
		}
	}
}

func TestValidateClassMap(t *testing.T) {
	if !validateClassMap(nil, true) {
		t.Fatal("nil + allowEmpty harus true")
	}
	if validateClassMap(nil, false) {
		t.Fatal("nil + !allowEmpty harus false")
	}
	if !validateClassMap(map[string]int{"EKONOMI": 10, "VIP": 0}, false) {
		t.Fatal("map valid (value 0 boleh) harus true")
	}
	if validateClassMap(map[string]int{"": 5}, false) {
		t.Fatal("key kosong harus false")
	}
	if validateClassMap(map[string]int{"A": -1}, false) {
		t.Fatal("value negatif harus false")
	}
}

func TestVesselPtr(t *testing.T) {
	if vesselPtr("") != nil {
		t.Fatal("string kosong harus nil")
	}
	if got := vesselPtr("v-1"); got == nil || *got != "v-1" {
		t.Fatal("non-kosong harus pointer ke nilai")
	}
}

func TestExtensionForContentType(t *testing.T) {
	cases := map[string]string{
		"image/png":  "png",
		"image/webp": "webp",
		"image/jpeg": "jpg",
		"image/jpg":  "jpg",
		"image/gif":  "jpg", // fallback
		"":           "jpg",
	}
	for in, want := range cases {
		if got := extensionForContentType(in); got != want {
			t.Errorf("extensionForContentType(%q)=%q want %q", in, got, want)
		}
	}
}
