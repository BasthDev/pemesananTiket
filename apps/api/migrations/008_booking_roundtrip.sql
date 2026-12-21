-- Roundtrip bookings: optional return leg on a (possibly different)
-- sailing and date. NULL for one-way bookings.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS return_sailing_id UUID REFERENCES public.sailings(id),
  ADD COLUMN IF NOT EXISTS return_departure_date DATE;

-- capacity check must also count bookings that use this sailing as
-- their return leg
CREATE INDEX IF NOT EXISTS idx_bookings_return_sailing
  ON public.bookings(return_sailing_id, status)
  WHERE return_sailing_id IS NOT NULL AND status IN ('held', 'paid');
