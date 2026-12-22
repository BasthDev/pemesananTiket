-- Adjustment engine: refund, reschedule, dan ganti kelas untuk tiket
-- berstatus 'paid' (sebelum H-6 jam keberangkatan).
--
-- bookings.status ditambah 'refunded'. payment_transactions.adjustment_id
-- menautkan charge selisih ke adjustment; refunded_amount melacak berapa
-- banyak dari gross_amount yang sudah di-refund (partial refund aman).

ALTER TABLE public.bookings
	DROP CONSTRAINT IF EXISTS bookings_status_check;
ALTER TABLE public.bookings
	ADD CONSTRAINT bookings_status_check
	CHECK (status IN ('held', 'paid', 'cancelled', 'expired', 'refunded'));

ALTER TABLE public.payment_transactions
	ADD COLUMN IF NOT EXISTS adjustment_id UUID;
ALTER TABLE public.payment_transactions
	ADD COLUMN IF NOT EXISTS refunded_amount INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.booking_adjustments (
	id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
	booking_id UUID NOT NULL REFERENCES public.bookings(id),
	user_id UUID NOT NULL,
	type TEXT NOT NULL CHECK (type IN ('refund', 'reschedule', 'upgrade')),
	-- pending = request diterima; awaiting_payment = menunggu bayar selisih;
	-- processing = refund sedang dieksekusi ke gateway;
	-- completed = berhasil penuh; refund_required/failed = butuh tindakan manual.
	status TEXT NOT NULL DEFAULT 'pending'
		CHECK (status IN ('pending', 'awaiting_payment', 'processing',
			'completed', 'failed', 'refund_required')),

	refund_amount INT,          -- type=refund: total yang dikembalikan

	-- Target perubahan (reschedule/upgrade):
	new_sailing_id UUID,
	new_departure_date DATE,
	new_return_sailing_id UUID,
	new_return_departure_date DATE,
	new_class TEXT,
	new_unit_price INT,
	new_total_price INT,
	difference INT NOT NULL DEFAULT 0,  -- + user bayar, - user menerima refund

	charge_payment_id UUID REFERENCES public.payment_transactions(id),
	note TEXT,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_adjustments_booking
	ON public.booking_adjustments(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_adjustments_user
	ON public.booking_adjustments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_adjustments_open
	ON public.booking_adjustments(booking_id)
	WHERE status IN ('pending', 'awaiting_payment', 'processing');
CREATE INDEX IF NOT EXISTS idx_paytx_adjustment
	ON public.payment_transactions(adjustment_id) WHERE adjustment_id IS NOT NULL;
