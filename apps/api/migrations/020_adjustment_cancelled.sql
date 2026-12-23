-- Status adjustment baru: 'cancelled' — user membatalkan perubahan yang
-- masih awaiting_payment sebelum charge selisih dibayar.

ALTER TABLE public.booking_adjustments
	DROP CONSTRAINT IF EXISTS booking_adjustments_status_check;
ALTER TABLE public.booking_adjustments
	ADD CONSTRAINT booking_adjustments_status_check
	CHECK (status IN ('pending', 'awaiting_payment', 'processing',
		'completed', 'failed', 'refund_required', 'cancelled'));
