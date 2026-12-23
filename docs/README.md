# Dokumentasi Aplikasi NYX

Selamat datang di dokumentasi teknis **NYX Project** (`d:\nyx-project`). Dokumentasi ini dirancang sebagai referensi tunggal untuk arsitektur, API backend Golang, alur autentikasi & OTP Supabase, skema database & storage, komponen UI, serta panduan setup lokal.

## Prinsip Arsitektur Utama

- **Auth Direct ke Supabase:** Login, registrasi, verifikasi OTP email, kirim ulang OTP, ganti password, dan logout dilakukan langsung dari aplikasi mobile ke **Supabase Auth**.
- **Semua Data & File Lewat Golang API:** Seluruh operasi baca/tulis profil dan upload foto profil (**avatar**) melewati backend **Golang API** (`apps/api`) dengan verifikasi JWT Supabase (ES256 JWKS / HS256).

## Daftar Dokumen

| Dokumen | Isi |
| :--- | :--- |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Diagram alur sistem, struktur folder monorepo, dan pembagian tanggung jawab layer. |
| [API.md](./API.md) | Spesifikasi lengkap endpoint Golang API, autentikasi Bearer JWT, request/response, dan kode error. |
| [ADMIN_GUIDE.md](./ADMIN_GUIDE.md) | Panduan lengkap Admin API untuk web admin: auth, semua modul CRUD, workflow, error handling, dan checklist go-live. |
| [AUTH_AND_OTP.md](./AUTH_AND_OTP.md) | Alur login, registrasi, OTP 6 digit Supabase, cooldown resend, sinkronisasi draft profil, dan ganti password. |
| [DATABASE_AND_STORAGE.md](./DATABASE_AND_STORAGE.md) | Skema PostgreSQL (`public.profiles`), migrasi SQL, dan konfigurasi bucket Supabase Storage (`avatars`). |
| [PAYMENT.md](./PAYMENT.md) | Payment gateway Midtrans Snap: webhook, late-payment settle, anti double-pay, auto-refund, test mode, dan deploy. |
| [UI_COMPONENTS.md](./UI_COMPONENTS.md) | Sistem desain NYX, daftar komponen UI yang diadopsi dari `mandorajav2`, dan penggunaan toast (`showPopup`). |
| [SETUP.md](./SETUP.md) | Panduan environment variable, menjalankan Go API & Expo mobile, Docker, serta troubleshooting jaringan. |
| [PROPOSAL_FITUR.md](./PROPOSAL_FITUR.md) | Proposal fitur & status sistem untuk presentasi ke pemangku kepentingan. |
| [UNBUILT_FEATURES_DATA.md](./UNBUILT_FEATURES_DATA.md) | Fitur yang belum dibangun & data pendukung perencanaannya. |

## Stack Teknologi

- **Mobile (`apps/mobile`):** Expo SDK 58, Expo Router, React Native, React Native Paper, Reanimated 4, Expo Image, Expo Image Picker & Manipulator, `@supabase/supabase-js`.
- **Backend (`apps/api`):** Go 1.27 (`net/http` ServeMux), `pgx/v5`, `golang-jwt/jwt/v5`, `godotenv`.
- **Infrastruktur Data:** Supabase Auth, Supabase PostgreSQL, Supabase Storage (`avatars`).
