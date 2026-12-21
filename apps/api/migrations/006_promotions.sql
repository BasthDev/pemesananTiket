-- Promotions catalog + point redemptions
CREATE TABLE IF NOT EXISTS public.promotions (
  id TEXT PRIMARY KEY,
  tag TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  sub TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  -- fixed point cost per cabin class, e.g. {"Ekonomi":5000,"Kabin":7000,"Suite":10000}
  point_costs JSONB NOT NULL DEFAULT '{}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.promo_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  promo_id TEXT NOT NULL REFERENCES public.promotions(id),
  class TEXT NOT NULL,
  points_cost INT NOT NULL CHECK (points_cost >= 0),
  status TEXT NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'used', 'expired', 'revoked')),
  booking_id UUID,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_redemptions_user_status
  ON public.promo_redemptions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_redemptions_expiry
  ON public.promo_redemptions(expires_at) WHERE status = 'issued';

-- Seed promos. point_costs = poin untuk 1 tiket gratis per kelas
-- (earn rate: 1 poin per Rp1.000 transaksi)
INSERT INTO public.promotions (id, tag, title, sub, detail, image_url, point_costs, sort_order) VALUES
  (
    'tiket-gratis-poin',
    'Promo',
    'Tiket Gratis dengan Poin',
    'Tukar poin member untuk 1 tiket ferry gratis',
    'Setiap poin yang Anda kumpulkan dari transaksi bisa ditukar menjadi tiket gratis. Voucher berlaku 24 jam sejak ditukar dan bisa dipakai untuk 1 penumpang di kelas yang dipilih. Tidak dapat digabungkan dengan promo lain.',
    NULL,
    '{"Ekonomi":5000,"Kabin":7000,"Suite":10000}',
    1
  ),
  (
    'hemat-pulang-pergi',
    'Promo',
    'Hemat Tiket Pulang-Pergi',
    'Pesan berangkat & kembali sekaligus lebih hemat',
    'Potongan langsung diterapkan saat memesan tiket pulang-pergi (round-trip) dalam satu pemesanan. Berlaku untuk semua rute dan kelas kursi.',
    NULL,
    '{}',
    2
  ),
  (
    'cashback-member',
    'Member',
    'Poin untuk Pelanggan Setia',
    'Kumpulkan poin setiap pembelian tiket',
    'Setiap transaksi memberikan 1 poin per Rp1.000 yang dibayar. Poin tidak kadaluarsa dan bisa ditukar promo kapan saja dari menu Detail Promo.',
    NULL,
    '{}',
    3
  )
ON CONFLICT (id) DO NOTHING;
