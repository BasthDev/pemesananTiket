-- Bookings: the 'held' row IS the slot-capacity lock
-- (status='held' + payment_expires_at acts as a timed inventory hold)
CREATE TABLE IF NOT EXISTS public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sailing_id UUID NOT NULL REFERENCES public.sailings(id),
  route_id TEXT NOT NULL,
  trip_type TEXT NOT NULL DEFAULT 'oneway' CHECK (trip_type IN ('oneway', 'roundtrip')),
  class TEXT NOT NULL DEFAULT 'Ekonomi',
  passengers JSONB NOT NULL DEFAULT '[]'::jsonb,
  qty INT NOT NULL DEFAULT 1 CHECK (qty > 0),
  departure_date DATE NOT NULL,
  unit_price INT NOT NULL CHECK (unit_price >= 0),
  total_price INT NOT NULL CHECK (total_price >= 0),
  points_used INT NOT NULL DEFAULT 0 CHECK (points_used >= 0),
  redemption_id UUID REFERENCES public.promo_redemptions(id),
  status TEXT NOT NULL DEFAULT 'held'
    CHECK (status IN ('held', 'paid', 'cancelled', 'expired')),
  payment_expires_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_user
  ON public.bookings(user_id, created_at DESC);
-- capacity check scans active bookings per sailing+class
CREATE INDEX IF NOT EXISTS idx_bookings_sailing_status
  ON public.bookings(sailing_id, status) WHERE status IN ('held', 'paid');
-- lazy expiry sweeps
CREATE INDEX IF NOT EXISTS idx_bookings_held_expiry
  ON public.bookings(payment_expires_at) WHERE status = 'held';

-- lookup redemption by attached booking (release on cancel/expire)
CREATE INDEX IF NOT EXISTS idx_redemptions_booking
  ON public.promo_redemptions(booking_id) WHERE booking_id IS NOT NULL;
