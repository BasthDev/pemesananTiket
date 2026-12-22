-- Status 'refund_required': pembayaran sudah masuk (paid) tapi tiket tidak
-- bisa dipenuhi dan auto-refund gateway gagal/tidak support → perlu refund
-- manual oleh admin.
ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_status_check;

ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_status_check
  CHECK (status IN ('pending','paid','failed','expired','refunded','refund_required'));
