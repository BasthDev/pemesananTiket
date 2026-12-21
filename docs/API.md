# Referensi Golang API (`apps/api`)

Base URL default lokal: `http://<HOST>:8080/api/v1`

Semua endpoint `/api/v1/*` wajib menyertakan header:

```http
Authorization: Bearer <supabase_access_token>
```

Middleware memverifikasi JWT menggunakan **ES256 (JWKS Supabase `/auth/v1/.well-known/jwks.json`)** atau **HS256 (`SUPABASE_JWT_SECRET`)**.

---

## 1. Health Check

- **Endpoint:** `GET /health`
- **Auth:** Tidak diperlukan
- **Response `200 OK`:**
```json
{
  "status": "ok",
  "db": "connected"
}
```
- **Response `503 Service Unavailable`:**
```json
{
  "status": "db_down"
}
```

---

## 2. Ambil Profil Saya

- **Endpoint:** `GET /api/v1/profile`
- **Auth:** Bearer JWT
- **Response `200 OK`:**
```json
{
  "auth": {
    "id": "uuid-user",
    "email": "user@example.com",
    "role": "authenticated"
  },
  "profile": {
    "user_id": "uuid-user",
    "full_name": "Nama Lengkap",
    "username": "nyxuser",
    "bio": "Halo, saya pengguna NYX",
    "avatar_url": "https://<project>.supabase.co/storage/v1/object/public/avatars/<uid>/avatar.jpg?t=1700000000",
    "birth_date": "2000-05-10",
    "age": 26,
    "gender": "Male",
    "extra": {},
    "created_at": "2026-01-01T00:00:00Z",
    "updated_at": "2026-01-01T00:00:00Z"
  }
}
```

---

## 3. Buat / Perbarui Profil

- **Endpoint:** `PUT /api/v1/profile`
- **Auth:** Bearer JWT
- **Content-Type:** `application/json`
- **Request Body:**
```json
{
  "full_name": "Nama Lengkap",
  "username": "nyxuser",
  "bio": "Bio singkat",
  "birth_date": "2000-05-10",
  "age": 26,
  "gender": "Male",
  "extra": {}
}
```
- **Catatan:** Jika `avatar_url` kosong atau tidak dikirim, backend **tidak menimpa** `avatar_url` yang sudah tersimpan.
- **Response `200 OK`:** Mengembalikan objek `Profile` terbaru.
- **Error Umum:**
  - `400 Bad Request` — JSON tidak valid.
  - `401 Unauthorized` — Token kosong/tidak valid.
  - `409 Conflict` — `username already taken`.

---

## 4. Upload Foto Profil (Avatar)

- **Endpoint:** `POST /api/v1/profile/avatar`
- **Auth:** Bearer JWT
- **Content-Type:** `multipart/form-data`
- **Form Field:** `avatar` (file gambar)
- **Validasi Server:**
  - Maksimal ukuran file: **5 MB**.
  - Format MIME yang diizinkan: `image/jpeg`, `image/png`, `image/webp` (dideteksi via `http.DetectContentType`).
- **Proses Backend:**
  1. Upload bytes ke Supabase Storage `{SUPABASE_URL}/storage/v1/object/{SUPABASE_AVATAR_BUCKET}/{user_id}/avatar.{ext}` dengan `x-upsert: true`.
  2. Simpan URL publik ke kolom `public.profiles.avatar_url` (dengan query cache-buster `?t=<unix_ts>`).
  3. Kembalikan objek `Profile` terbaru.
- **Response `200 OK`:** Objek `Profile` terbaru dengan `avatar_url` terupdate.
- **Error Umum:**
  - `400 Bad Request` — File kosong, melebihi 5 MB, field `avatar` hilang, atau format gambar tidak didukung.
  - `502 Bad Gateway` — Gagal mengunggah ke Supabase Storage (misalnya bucket belum ada atau `SUPABASE_SERVICE_ROLE_KEY` belum diset).
