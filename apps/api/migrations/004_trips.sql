-- Routes & sailings (trip inventory)
-- Sumber data: jadwal & harga resmi Express Bahari (expressbahari.com)
CREATE TABLE IF NOT EXISTS public.ferry_routes (
  id TEXT PRIMARY KEY,
  from_name TEXT NOT NULL,
  to_name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.sailings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id TEXT NOT NULL REFERENCES public.ferry_routes(id) ON DELETE CASCADE,
  depart_time TIME NOT NULL,
  arrive_time TIME NOT NULL,
  duration_label TEXT NOT NULL DEFAULT '',
  carrier TEXT NOT NULL DEFAULT 'Express Bahari',
  price INT NOT NULL CHECK (price >= 0),
  -- harga per kelas app: {"Ekonomi":x,"Kabin":y,"Suite":z}
  -- (mapping: Bus->Ekonomi, Eksekutif->Kabin, VIP->Suite)
  class_prices JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- hari operasional, 0=Min..6=Sab; NULL/{} = setiap hari
  days_of_week INTEGER[] DEFAULT NULL,
  -- seat capacity per class, e.g. {"Ekonomi":40,"Kabin":12,"Suite":4}
  capacity JSONB NOT NULL DEFAULT '{"Ekonomi":40,"Kabin":12,"Suite":4}'::jsonb,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sailings_route_active
  ON public.sailings(route_id) WHERE active;

-- Migrasi untuk DB yang sudah terlanjur menjalankan versi awal file ini
ALTER TABLE public.sailings
  ADD COLUMN IF NOT EXISTS class_prices JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS days_of_week INTEGER[] DEFAULT NULL;

-- Hapus seed rute placeholder versi lama (Balohan/Uleleheue/dst)
DELETE FROM public.sailings
WHERE route_id IN (
  'balohan-uleleheue', 'uleleheue-balohan',
  'labuanbajo-pelabuhanpadang', 'pelabuhanpadang-labuanbajo'
);
DELETE FROM public.ferry_routes
WHERE id IN (
  'balohan-uleleheue', 'uleleheue-balohan',
  'labuanbajo-pelabuhanpadang', 'pelabuhanpadang-labuanbajo'
);

-- Routes (Banyuwangi <-> Denpasar: rute aktif tapi jadwal belum dipublikasi)
INSERT INTO public.ferry_routes (id, from_name, to_name, active, sort_order) VALUES
  ('bandaaceh-sabang', 'Banda Aceh', 'Sabang', TRUE, 1),
  ('sabang-bandaaceh', 'Sabang', 'Banda Aceh', TRUE, 2),
  ('jepara-karimunjawa', 'Jepara', 'Karimunjawa', TRUE, 3),
  ('karimunjawa-jepara', 'Karimunjawa', 'Jepara', TRUE, 4),
  ('kupang-rote', 'Kupang', 'Rote', TRUE, 5),
  ('rote-kupang', 'Rote', 'Kupang', TRUE, 6),
  ('palembang-muntok', 'Palembang', 'Muntok', TRUE, 7),
  ('muntok-palembang', 'Muntok', 'Palembang', TRUE, 8),
  ('pangkalpinang-belitung', 'Pangkal Pinang', 'Belitung', TRUE, 9),
  ('belitung-pangkalpinang', 'Belitung', 'Pangkal Pinang', TRUE, 10),
  ('gresik-bawean', 'Gresik', 'Bawean', TRUE, 11),
  ('bawean-gresik', 'Bawean', 'Gresik', TRUE, 12),
  ('kalianget-kangean', 'Kalianget', 'Kangean', TRUE, 13),
  ('kangean-kalianget', 'Kangean', 'Kalianget', TRUE, 14),
  ('banyuwangi-denpasar', 'Banyuwangi', 'Denpasar', FALSE, 15),
  ('denpasar-banyuwangi', 'Denpasar', 'Banyuwangi', FALSE, 16)
ON CONFLICT (id) DO NOTHING;

-- Sailings. days_of_week: 0=Min,1=Sen,2=Sel,3=Rab,4=Kam,5=Jum,6=Sab; NULL = harian.
-- class_prices dari harga resmi: Ekonomi=Bus, Kabin=Eksekutif, Suite=VIP.
-- carrier = nama kapal per jadwal (beda jam, beda unit).
INSERT INTO public.sailings
  (route_id, depart_time, arrive_time, duration_label, carrier, price, class_prices, days_of_week, capacity) VALUES
  -- Banda Aceh -> Sabang (harian)
  ('bandaaceh-sabang', '08:00', '08:45', '± 45 mnt', 'KM Express Bahari 1', 98000, '{"Ekonomi":98000,"Kabin":98000,"Suite":123000}', NULL, '{"Ekonomi":60,"Kabin":30,"Suite":10}'),
  ('bandaaceh-sabang', '10:00', '10:45', '± 45 mnt', 'KM Express Bahari 2', 98000, '{"Ekonomi":98000,"Kabin":98000,"Suite":123000}', NULL, '{"Ekonomi":60,"Kabin":30,"Suite":10}'),
  ('bandaaceh-sabang', '16:30', '17:15', '± 45 mnt', 'KM Express Bahari 3', 98000, '{"Ekonomi":98000,"Kabin":98000,"Suite":123000}', NULL, '{"Ekonomi":60,"Kabin":30,"Suite":10}'),
  -- Sabang -> Banda Aceh
  ('sabang-bandaaceh', '08:00', '08:45', '± 45 mnt', 'KM Express Bahari 1', 98000, '{"Ekonomi":98000,"Kabin":98000,"Suite":123000}', NULL, '{"Ekonomi":60,"Kabin":30,"Suite":10}'),
  ('sabang-bandaaceh', '14:30', '15:15', '± 45 mnt', 'KM Express Bahari 2', 98000, '{"Ekonomi":98000,"Kabin":98000,"Suite":123000}', NULL, '{"Ekonomi":60,"Kabin":30,"Suite":10}'),
  ('sabang-bandaaceh', '16:30', '17:15', '± 45 mnt', 'KM Express Bahari 3', 98000, '{"Ekonomi":98000,"Kabin":98000,"Suite":123000}', '{0,1,2,3,4,6}', '{"Ekonomi":60,"Kabin":30,"Suite":10}'),
  ('sabang-bandaaceh', '17:00', '17:45', '± 45 mnt', 'KM Express Bahari 4', 98000, '{"Ekonomi":98000,"Kabin":98000,"Suite":123000}', '{5}', '{"Ekonomi":60,"Kabin":30,"Suite":10}'),
  -- Jepara -> Karimunjawa
  ('jepara-karimunjawa', '09:00', '11:15', '± 2 jam 15 mnt', 'KM Bahari Jaya', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{1,2,3,4,5}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('jepara-karimunjawa', '08:00', '10:15', '± 2 jam 15 mnt', 'KM Bahari Jaya 2', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{3}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('jepara-karimunjawa', '13:00', '15:15', '± 2 jam 15 mnt', 'KM Sinar Bahari', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{1,5}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('jepara-karimunjawa', '11:00', '13:15', '± 2 jam 15 mnt', 'KM Sinar Bahari 2', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{6}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('jepara-karimunjawa', '10:00', '12:15', '± 2 jam 15 mnt', 'KM Bahari Mulia', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{0}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  -- Karimunjawa -> Jepara
  ('karimunjawa-jepara', '11:00', '13:15', '± 2 jam 15 mnt', 'KM Bahari Jaya', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{2,0}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('karimunjawa-jepara', '13:00', '15:15', '± 2 jam 15 mnt', 'KM Sinar Bahari', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{1,3,4}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('karimunjawa-jepara', '07:00', '09:15', '± 2 jam 15 mnt', 'KM Bahari Jaya 2', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{5,6}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('karimunjawa-jepara', '12:00', '14:15', '± 2 jam 15 mnt', 'KM Bahari Mulia', 196000, '{"Ekonomi":106000,"Kabin":196000,"Suite":226000}', '{0}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  -- Kupang -> Rote (harian)
  ('kupang-rote', '09:00', '11:15', '± 2 jam 15 mnt', 'KM Express Bahari', 170000, '{"Ekonomi":170000,"Kabin":170000,"Suite":200000}', NULL, '{"Ekonomi":100,"Kabin":40,"Suite":15}'),
  -- Rote -> Kupang (harian)
  ('rote-kupang', '12:00', '14:15', '± 2 jam 15 mnt', 'KM Express Bahari 2', 170000, '{"Ekonomi":170000,"Kabin":170000,"Suite":200000}', NULL, '{"Ekonomi":100,"Kabin":40,"Suite":15}'),
  -- Palembang -> Muntok (Sen/Rab/Jum)
  ('palembang-muntok', '07:30', '10:30', '± 3 jam', 'KM Bahari Express', 250000, '{"Ekonomi":225000,"Kabin":250000,"Suite":300000}', '{1,3,5}', '{"Ekonomi":120,"Kabin":60,"Suite":20}'),
  -- Muntok -> Palembang (Sen/Rab/Jum)
  ('muntok-palembang', '12:00', '15:00', '± 3 jam', 'KM Bahari Express 2', 250000, '{"Ekonomi":225000,"Kabin":250000,"Suite":300000}', '{1,3,5}', '{"Ekonomi":120,"Kabin":60,"Suite":20}'),
  -- Pangkal Pinang -> Belitung (Sen/Rab/Jum/Min)
  ('pangkalpinang-belitung', '13:00', '17:30', '± 4 jam 30 mnt', 'KM Sinar Bahari', 252000, '{"Ekonomi":202000,"Kabin":252000,"Suite":302000}', '{1,3,5,0}', '{"Ekonomi":150,"Kabin":80,"Suite":25}'),
  -- Belitung -> Pangkal Pinang (Sen/Rab/Jum/Min)
  ('belitung-pangkalpinang', '07:00', '11:30', '± 4 jam 30 mnt', 'KM Sinar Bahari 2', 252000, '{"Ekonomi":202000,"Kabin":252000,"Suite":302000}', '{1,3,5,0}', '{"Ekonomi":150,"Kabin":80,"Suite":25}'),
  -- Gresik -> Bawean (Sel/Kam/Sab/Min)
  ('gresik-bawean', '07:00', '11:00', '± 4 jam', 'KM Bahari Jaya', 190000, '{"Ekonomi":190000,"Kabin":190000,"Suite":240000}', '{2,4,6,0}', '{"Ekonomi":100,"Kabin":50,"Suite":15}'),
  -- Bawean -> Gresik (Sen/Rab/Sab/Min)
  ('bawean-gresik', '07:00', '11:00', '± 4 jam', 'KM Bahari Jaya 2', 190000, '{"Ekonomi":190000,"Kabin":190000,"Suite":240000}', '{1,3,6,0}', '{"Ekonomi":100,"Kabin":50,"Suite":15}'),
  -- Kalianget -> Kangean
  ('kalianget-kangean', '09:00', '12:30', '± 3 jam 30 mnt', 'KM Express Bahari 5', 216000, '{"Ekonomi":216000,"Kabin":216000,"Suite":256000}', '{1,4,6}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('kalianget-kangean', '08:00', '11:00', '± 3 jam', 'KM Express Bahari 6', 216000, '{"Ekonomi":216000,"Kabin":216000,"Suite":256000}', '{1}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('kalianget-kangean', '08:00', '09:00', '± 1 jam', 'KM Express Bahari 7', 216000, '{"Ekonomi":216000,"Kabin":216000,"Suite":256000}', '{1,0}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  -- Kangean -> Kalianget
  ('kangean-kalianget', '13:30', '17:00', '± 3 jam 30 mnt', 'KM Express Bahari 8', 212000, '{"Ekonomi":212000,"Kabin":212000,"Suite":254000}', '{5}', '{"Ekonomi":80,"Kabin":40,"Suite":12}'),
  ('kangean-kalianget', '09:00', '12:30', '± 3 jam 30 mnt', 'KM Express Bahari 9', 212000, '{"Ekonomi":212000,"Kabin":212000,"Suite":254000}', '{2,0}', '{"Ekonomi":80,"Kabin":40,"Suite":12}')
ON CONFLICT DO NOTHING;

-- Untuk DB yang sudah menjalankan seed lama (carrier masih default):
-- isi nama kapal per jadwal berdasarkan route + jam berangkat/ tiba.
UPDATE public.sailings s
SET carrier = v.carrier
FROM (VALUES
  ('bandaaceh-sabang', '08:00', '08:45', 'KM Express Bahari 1'),
  ('bandaaceh-sabang', '10:00', '10:45', 'KM Express Bahari 2'),
  ('bandaaceh-sabang', '16:30', '17:15', 'KM Express Bahari 3'),
  ('sabang-bandaaceh', '08:00', '08:45', 'KM Express Bahari 1'),
  ('sabang-bandaaceh', '14:30', '15:15', 'KM Express Bahari 2'),
  ('sabang-bandaaceh', '16:30', '17:15', 'KM Express Bahari 3'),
  ('sabang-bandaaceh', '17:00', '17:45', 'KM Express Bahari 4'),
  ('jepara-karimunjawa', '09:00', '11:15', 'KM Bahari Jaya'),
  ('jepara-karimunjawa', '08:00', '10:15', 'KM Bahari Jaya 2'),
  ('jepara-karimunjawa', '13:00', '15:15', 'KM Sinar Bahari'),
  ('jepara-karimunjawa', '11:00', '13:15', 'KM Sinar Bahari 2'),
  ('jepara-karimunjawa', '10:00', '12:15', 'KM Bahari Mulia'),
  ('karimunjawa-jepara', '11:00', '13:15', 'KM Bahari Jaya'),
  ('karimunjawa-jepara', '13:00', '15:15', 'KM Sinar Bahari'),
  ('karimunjawa-jepara', '07:00', '09:15', 'KM Bahari Jaya 2'),
  ('karimunjawa-jepara', '12:00', '14:15', 'KM Bahari Mulia'),
  ('kupang-rote', '09:00', '11:15', 'KM Express Bahari'),
  ('rote-kupang', '12:00', '14:15', 'KM Express Bahari 2'),
  ('palembang-muntok', '07:30', '10:30', 'KM Bahari Express'),
  ('muntok-palembang', '12:00', '15:00', 'KM Bahari Express 2'),
  ('pangkalpinang-belitung', '13:00', '17:30', 'KM Sinar Bahari'),
  ('belitung-pangkalpinang', '07:00', '11:30', 'KM Sinar Bahari 2'),
  ('gresik-bawean', '07:00', '11:00', 'KM Bahari Jaya'),
  ('bawean-gresik', '07:00', '11:00', 'KM Bahari Jaya 2'),
  ('kalianget-kangean', '09:00', '12:30', 'KM Express Bahari 5'),
  ('kalianget-kangean', '08:00', '11:00', 'KM Express Bahari 6'),
  ('kalianget-kangean', '08:00', '09:00', 'KM Express Bahari 7'),
  ('kangean-kalianget', '13:30', '17:00', 'KM Express Bahari 8'),
  ('kangean-kalianget', '09:00', '12:30', 'KM Express Bahari 9')
) AS v(route_id, depart_time, arrive_time, carrier)
WHERE s.route_id = v.route_id
  AND s.depart_time = v.depart_time::time
  AND s.arrive_time = v.arrive_time::time;

-- Jalankan migrasi ini lebih dari sekali akan menduplikasi sailings
-- (tidak ada unique key). Hapus duplikat yang tidak direferensikan booking,
-- lalu kunci unik supaya INSERT berikutnya idempotent.
DELETE FROM public.sailings s
USING public.sailings k
WHERE s.route_id = k.route_id
  AND s.depart_time = k.depart_time
  AND s.arrive_time = k.arrive_time
  AND s.ctid > k.ctid
  AND NOT EXISTS (
    SELECT 1 FROM public.bookings b
    WHERE b.sailing_id = s.id OR b.return_sailing_id = s.id
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_sailings_route_time
  ON public.sailings(route_id, depart_time, arrive_time);
