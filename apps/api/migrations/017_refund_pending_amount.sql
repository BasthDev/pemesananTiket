-- Nominal refund yang sedang diupayakan saat status 'refund_required'.
-- Disimpan saat percobaan refund pertama gagal agar retry admin
-- mengeksekusi nominal EKSAC yang sama (refund_key ikut identik →
-- dedupe provider terjamin, tidak ada over-refund).
ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS refund_pending_amount INT;
