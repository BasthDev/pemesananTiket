-- Batas redeem per user per promo. NULL = unlimited.
-- Promo baru default 1x per user; baris existing di-backfill ke 1.
ALTER TABLE public.promotions
	ADD COLUMN IF NOT EXISTS max_per_user INT DEFAULT 1;

UPDATE public.promotions SET max_per_user = 1 WHERE max_per_user IS NULL;
