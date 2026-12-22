-- Structured promo rules: who/when/how a promotion may be redeemed.
-- max_passengers     : max total passengers covered by one voucher (1 = single ticket)
-- trip_types         : 'oneway' and/or 'roundtrip' (same tokens as bookings.trip_type)
-- valid_from/until   : campaign window; NULL = no bound on that side
-- redeem_validity_days: voucher lifetime after redeem; NULL = service default (30d)
ALTER TABLE public.promotions
  ADD COLUMN IF NOT EXISTS max_passengers INT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS trip_types TEXT[] NOT NULL DEFAULT '{oneway,roundtrip}',
  ADD COLUMN IF NOT EXISTS valid_from TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS valid_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS redeem_validity_days INT;

-- Existing free-ticket promo covers exactly 1 passenger ("1 tiket untuk
-- 1 penumpang" di detailnya) and keeps the 30-day voucher lifetime.
UPDATE public.promotions
SET max_passengers = 1,
    redeem_validity_days = 30
WHERE id = 'tiket-gratis-poin';
