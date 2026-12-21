# Database & Storage

## 1. Skema PostgreSQL (`public.profiles`)

Migrasi terletak di `apps/api/migrations/`:

- `001_profiles.sql` — membuat tabel `public.profiles` dengan relasi ke `auth.users(id)`.
- `002_profile_birth_gender.sql` — menambahkan kolom `birth_date`, `age`, dan `gender`.
- `003_storage_avatars_bucket.sql` — membuat bucket public `avatars` (limit 5 MB, JPEG/PNG/WebP) + policy read publik di Supabase Storage.

### Struktur Kolom

| Kolom | Tipe | Constraint / Default | Keterangan |
| :--- | :--- | :--- | :--- |
| `user_id` | `UUID` | `PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE` | Sama dengan `sub` pada JWT Supabase Auth |
| `full_name` | `TEXT` | `NOT NULL DEFAULT ''` | Nama lengkap user |
| `username` | `TEXT` | `UNIQUE` (nullable) | Username unik huruf kecil |
| `bio` | `TEXT` | `NOT NULL DEFAULT ''` | Bio singkat |
| `avatar_url` | `TEXT` | `NOT NULL DEFAULT ''` | URL publik foto profil dari Supabase Storage |
| `birth_date` | `DATE` | nullable | Tanggal lahir (`YYYY-MM-DD`) |
| `age` | `INT` | nullable | Usia terhitung (minimal 18 saat daftar) |
| `gender` | `TEXT` | `NOT NULL DEFAULT ''` | `Male`, `Female`, atau `Prefer not to say` |
| `extra` | `JSONB` | `NOT NULL DEFAULT '{}'::jsonb` | Data ekstensi fleksibel (di-merge saat update) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Waktu dibuat |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Waktu terakhir diubah |

---

## 2. Konfigurasi Supabase Storage (`avatars`)

Upload foto profil dilakukan oleh **Golang API** menggunakan `SUPABASE_SERVICE_ROLE_KEY`, sehingga mobile client tidak membutuhkan izin tulis langsung ke Supabase Storage.

### Langkah Setup Bucket di Supabase Dashboard

1. Buka **Storage → New Bucket**.
2. Nama bucket: **`avatars`** (atau sesuaikan env `SUPABASE_AVATAR_BUCKET` di `apps/api/.env`).
3. Centang **Public bucket** agar `avatar_url` yang dikembalikan Golang API bisa langsung ditampilkan oleh komponen `<FadeImage />` di aplikasi mobile dengan caching `memory-disk`.
4. Path file yang disimpan backend:
   ```text
   {user_id}/avatar.{jpg|png|webp}
   ```
   Upload menggunakan header `x-upsert: true`, sehingga foto lama otomatis tertimpa dan menghemat storage.
