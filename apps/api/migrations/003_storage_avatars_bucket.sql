-- Migration 003: Supabase Storage bucket for profile avatars
-- Safe to run multiple times (idempotent).
-- Note: Uploads are performed exclusively by the Golang API using SUPABASE_SERVICE_ROLE_KEY,
-- so no client INSERT/UPDATE/DELETE policies are required.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  TRUE,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Allow public read access for displaying avatar images in the mobile app
DROP POLICY IF EXISTS "Public read access for avatars" ON storage.objects;
CREATE POLICY "Public read access for avatars"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'avatars');
