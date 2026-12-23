-- 015: Check-in/scan tiket — kode booking human-friendly + status scan per leg.
-- code: format "NYX-XXXXXX" (unik, mudah dicari petugas).
-- outbound_scanned_at / return_scanned_at: NULL = belum discan.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS code TEXT,
  ADD COLUMN IF NOT EXISTS outbound_scanned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS return_scanned_at TIMESTAMPTZ;

-- Backfill booking lama: kode deterministik dari UUID (8 hex chars).
UPDATE public.bookings
SET code = 'NYX-' || upper(substr(md5(id::text), 1, 8))
WHERE code IS NULL;

ALTER TABLE public.bookings ALTER COLUMN code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_code_key ON public.bookings (code);
