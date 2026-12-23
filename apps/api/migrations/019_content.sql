-- Master data konten: banners (hero promo), ports (pelabuhan), vessels (armada).
-- vessels di-link ke sailings via vessel_id (backfill by carrier name).

CREATE TABLE IF NOT EXISTS public.banners (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  link_type TEXT NOT NULL DEFAULT 'none'
    CHECK (link_type IN ('none','promo','route','url')),
  link_target TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_banners_active
  ON public.banners(sort_order) WHERE active;

INSERT INTO public.banners (id, title, subtitle, link_type, link_target, sort_order) VALUES
  ('banner-ramadan', 'Promo Ramadhan Spesial', 'Diskon & poin melimpah untuk member setia', 'promo', 'tiket-gratis-poin', 1),
  ('banner-newroute', 'Rute Baru Karimunjawa', 'Sekarang bisa pesan online dari NYX', 'route', 'jepara-karimunjawa', 2)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ports (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  province TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  description TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.ports (id, name, city, province, sort_order) VALUES
  ('tunda', 'Pelabuhan Ujong Batee', 'Banda Aceh', 'Aceh', 1),
  ('sabang', 'Pelabuhan Sabang', 'Sabang', 'Aceh', 2),
  ('jepara', 'Pelabuhan Tanjung Mas', 'Jepara', 'Jawa Tengah', 3),
  ('kartini', 'Pelabuhan Kartini', 'Jepara', 'Jawa Tengah', 4),
  ('kupang', 'Pelabuhan Tenau', 'Kupang', 'Nusa Tenggara Timur', 5),
  ('guepi', 'Pelabuhan Guepi', 'Rote', 'Nusa Tenggara Timur', 6),
  ('ilir', 'Pelabuhan 36 Ilir', 'Palembang', 'Sumatera Selatan', 7),
  ('muntok', 'Pelabuhan Muntok', 'Muntok', 'Kepulauan Bangka Belitung', 8),
  ('pipi', 'Pelabuhan Pipi', 'Pangkal Pinang', 'Kepulauan Bangka Belitung', 9),
  ('tanjung', 'Pelabuhan Tanjung Perak', 'Gresik', 'Jawa Timur', 10),
  ('bawean', 'Pelabuhan Bawean', 'Bawean', 'Jawa Timur', 11),
  ('kalianget', 'Pelabuhan Kalianget', 'Kalianget', 'Jawa Timur', 12),
  ('kangean', 'Pelabuhan Kangean', 'Kangean', 'Jawa Timur', 13)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.vessels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  operator TEXT NOT NULL DEFAULT 'Express Bahari',
  vessel_type TEXT NOT NULL DEFAULT 'fast_boat'
    CHECK (vessel_type IN ('fast_boat','ro_ro','passenger','cargo')),
  capacity_total INT NOT NULL DEFAULT 0,
  year_built INT,
  image_url TEXT,
  facilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.vessels (id, name, vessel_type, capacity_total, facilities) VALUES
  ('km-eb-1', 'KM Express Bahari 1', 'fast_boat', 100, '["AC","Toilet","Snack"]'),
  ('km-eb-2', 'KM Express Bahari 2', 'fast_boat', 100, '["AC","Toilet","Snack"]'),
  ('km-eb-3', 'KM Express Bahari 3', 'fast_boat', 100, '["AC","Toilet","Snack"]'),
  ('km-eb-4', 'KM Express Bahari 4', 'fast_boat', 100, '["AC","Toilet","Snack"]'),
  ('km-eb-5', 'KM Express Bahari 5', 'ro_ro', 200, '["AC","Toilet","TV","Makanan","Mushola"]'),
  ('km-eb-6', 'KM Express Bahari 6', 'ro_ro', 200, '["AC","Toilet","TV","Makanan"]'),
  ('km-eb-7', 'KM Express Bahari 7', 'ro_ro', 150, '["AC","Toilet"]'),
  ('km-eb-8', 'KM Express Bahari 8', 'ro_ro', 200, '["AC","Toilet","TV","Makanan"]'),
  ('km-eb-9', 'KM Express Bahari 9', 'ro_ro', 200, '["AC","Toilet","TV","Makanan"]'),
  ('km-bahari-jaya', 'KM Bahari Jaya', 'ro_ro', 250, '["AC","Toilet","TV","Makanan","Mushola"]'),
  ('km-bahari-jaya-2', 'KM Bahari Jaya 2', 'ro_ro', 250, '["AC","Toilet","TV","Makanan"]'),
  ('km-sinar-bahari', 'KM Sinar Bahari', 'passenger', 300, '["AC","Toilet","TV","Makanan","Mushola"]'),
  ('km-sinar-bahari-2', 'KM Sinar Bahari 2', 'passenger', 300, '["AC","Toilet","TV","Makanan"]'),
  ('km-bahari-mulia', 'KM Bahari Mulia', 'passenger', 280, '["AC","Toilet","TV","Makanan"]'),
  ('km-bahari-express', 'KM Bahari Express', 'ro_ro', 220, '["AC","Toilet","TV","Makanan"]'),
  ('km-bahari-express-2', 'KM Bahari Express 2', 'ro_ro', 220, '["AC","Toilet","TV","Makanan"]')
ON CONFLICT (id) DO NOTHING;

-- Link jadwal ke master kapal berdasarkan nama carrier yang identik.
ALTER TABLE public.sailings
  ADD COLUMN IF NOT EXISTS vessel_id TEXT REFERENCES public.vessels(id) ON DELETE SET NULL;

UPDATE public.sailings s
SET vessel_id = v.id
FROM public.vessels v
WHERE s.vessel_id IS NULL AND s.carrier = v.name;

CREATE INDEX IF NOT EXISTS idx_sailings_vessel
  ON public.sailings(vessel_id) WHERE vessel_id IS NOT NULL;
