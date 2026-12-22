-- Coupon engine: structured benefit, redeem mode, stock quota and
-- post-campaign voucher policy.
--
-- promotions.benefit_type      : 'free_ticket' (total -> 0) | 'discount'
-- promotions.discount_type     : 'percent' | 'fixed' (wajib utk discount)
-- promotions.discount_value    : persen (0-100) atau nominal IDR
-- promotions.redeem_mode       : 'points' (bayar pakai poin) | 'claim'
--                                 (klaim gratis, stok dibatasi quota)
-- promotions.quota             : NULL = tanpa batas; >0 = maks redemption
-- promotions.honor_issued_after_end : TRUE = voucher yang sudah terbit
--                                 tetap berlaku walau promo habis/di-cut
--
-- promo_redemptions menyimpan snapshot benefit saat diterbitkan supaya
-- perhitungan diskon saat booking tidak bergantung data promo terbaru.

ALTER TABLE public.promotions
  ADD COLUMN IF NOT EXISTS benefit_type TEXT NOT NULL DEFAULT 'free_ticket'
    CHECK (benefit_type IN ('free_ticket', 'discount')),
  ADD COLUMN IF NOT EXISTS discount_type TEXT
    CHECK (discount_type IN ('percent', 'fixed') OR discount_type IS NULL),
  ADD COLUMN IF NOT EXISTS discount_value NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS redeem_mode TEXT NOT NULL DEFAULT 'points'
    CHECK (redeem_mode IN ('points', 'claim')),
  ADD COLUMN IF NOT EXISTS quota INT CHECK (quota IS NULL OR quota > 0),
  ADD COLUMN IF NOT EXISTS honor_issued_after_end BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.promo_redemptions
  ADD COLUMN IF NOT EXISTS benefit_type TEXT NOT NULL DEFAULT 'free_ticket',
  ADD COLUMN IF NOT EXISTS discount_type TEXT,
  ADD COLUMN IF NOT EXISTS discount_value NUMERIC(12,2);

-- "Hemat Pulang-Pergi" menjadi coupon claim diskon 10% pulang-pergi,
-- stok 20 voucher, berlaku 30 hari per voucher.
UPDATE public.promotions SET
  benefit_type = 'discount',
  discount_type = 'percent',
  discount_value = 10,
  redeem_mode = 'claim',
  quota = 20,
  trip_types = '{roundtrip}',
  max_passengers = 0,
  redeem_validity_days = 30,
  detail = 'Klaim kupon hemat 10% untuk tiket pulang-pergi (round-trip) dalam satu pemesanan. Stok terbatas — siapa cepat dia dapat. Voucher berlaku 30 hari sejak diklaim.'
WHERE id = 'hemat-pulang-pergi';
