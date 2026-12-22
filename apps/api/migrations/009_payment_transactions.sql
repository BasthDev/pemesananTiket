-- Payment transactions: one row per gateway charge attempt.
-- bookings tetap menyimpan status akhir; tabel ini menyimpan detail gateway
-- (order id, gross amount, response mentah) untuk audit & webhook idempotency.
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL UNIQUE,          -- dikirim ke payment gateway
  method TEXT NOT NULL DEFAULT '',        -- 'snap_midtrans', dst
  channel_order_id TEXT,                  -- ID transaksi di sisi gateway
  gross_amount INT NOT NULL CHECK (gross_amount >= 0),
  fee_amount INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','failed','expired','refunded')),
  payment_url TEXT,                       -- redirect URL (Snap/VA/checkout)
  gateway_response JSONB NOT NULL DEFAULT '{}'::jsonb,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_paytx_booking
  ON public.payment_transactions(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_paytx_user
  ON public.payment_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_paytx_status
  ON public.payment_transactions(status) WHERE status = 'pending';
