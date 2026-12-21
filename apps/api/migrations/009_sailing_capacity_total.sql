-- Migration 009: Preserve original max seat capacity in capacity_total
-- and make public.sailings.capacity represent real-time remaining seats.
-- Safe to run multiple times (idempotent).

ALTER TABLE public.sailings
  ADD COLUMN IF NOT EXISTS capacity_total JSONB;

-- One-time backfill only for rows where capacity_total has not been initialized yet.
-- 1) Copy original capacity -> capacity_total
-- 2) Subtract active bookings (paid, or held & not yet expired) from capacity per class
WITH active_sold AS (
  SELECT
    leg.sailing_id,
    b.class,
    SUM(b.qty)::int AS qty
  FROM public.bookings b
  JOIN LATERAL (
    VALUES (b.sailing_id), (b.return_sailing_id)
  ) AS leg(sailing_id) ON leg.sailing_id IS NOT NULL
  WHERE b.status IN ('held', 'paid')
    AND NOT (b.status = 'held' AND b.payment_expires_at < NOW())
  GROUP BY leg.sailing_id, b.class
),
adjusted AS (
  SELECT
    s.id,
    s.capacity AS orig_capacity,
    COALESCE(
      (
        SELECT jsonb_object_agg(
          kv.key,
          to_jsonb(GREATEST((kv.value)::int - COALESCE(a.qty, 0), 0))
        )
        FROM jsonb_each_text(s.capacity) AS kv(key, value)
        LEFT JOIN active_sold a
          ON a.sailing_id = s.id AND a.class = kv.key
      ),
      s.capacity
    ) AS remaining_capacity
  FROM public.sailings s
  WHERE s.capacity_total IS NULL
)
UPDATE public.sailings s
SET
  capacity_total = adj.orig_capacity,
  capacity = adj.remaining_capacity
FROM adjusted adj
WHERE s.id = adj.id;

ALTER TABLE public.sailings
  ALTER COLUMN capacity_total SET DEFAULT '{"Ekonomi":40,"Kabin":12,"Suite":4}'::jsonb,
  ALTER COLUMN capacity_total SET NOT NULL;
