# Autentikasi & OTP Supabase

Seluruh alur autentikasi pada NYX berjalan **direct ke Supabase Auth** dari aplikasi mobile (`apps/mobile/src/services/auth.service.ts`), dan dikelola secara terpusat oleh `AuthProvider` (`apps/mobile/src/lib/auth.tsx`).

## 1. Alur Registrasi + OTP + Sinkronisasi Profil ke Golang API

Karena tabel `public.profiles` **tidak** ditulis langsung dari aplikasi mobile ke Supabase DB, data registrasi disimpan sementara di `AsyncStorage` dengan key `nyx_pending_profile`.

```mermaid
sequenceDiagram
  participant U as User
  participant App as Mobile App
  participant SB as Supabase Auth
  participant Go as Golang API

  U->>App: Isi form Daftar (nama, username, email, password, DOB, gender)
  App->>SB: signUp(email, password)
  SB-->>App: Return user (cek identities.length > 0)
  App->>App: Simpan draft ke AsyncStorage ("nyx_pending_profile")
  App->>U: Toast "Kode OTP Terkirim" → navigasi /verify-otp
  U->>App: Masukkan 6 digit OTP
  App->>SB: verifyOtp({ email, token, type: 'signup' })
  SB-->>App: Session + access_token aktif
  App->>Go: PUT /api/v1/profile (Bearer access_token + draft)
  Go-->>App: Profile tersimpan di PostgreSQL
  App->>App: Hapus "nyx_pending_profile" & masuk Home (/)
```

## 2. Alur Login

1. Mobile memanggil `AuthService.signIn(email, password)`.
2. Jika berhasil, `AuthProvider` mendeteksi perubahan sesi via `onAuthStateChange`, menyinkronkan draft profil jika ada, dan memuat profil dari Golang API (`GET /api/v1/profile`).
3. Jika error berisi `"Email not confirmed"`, aplikasi otomatis mengarahkan user ke `/verify-otp` dan memicu `resendSignupOtp(email)`.
4. Semua pesan error dan sukses ditampilkan via **toast** (`showPopup`).

## 3. Kirim Ulang OTP & Cooldown

- Pada layar `verify-otp.tsx`, tombol **Kirim Ulang Kode OTP** memanggil `supabase.auth.resend({ type: 'signup', email })`.
- Terdapat cooldown **60 detik** untuk mencegah spam dan menghindari rate limit SMTP Supabase.

## 4. Ganti Password

- Pada layar `change-password.tsx`:
  1. Memverifikasi password lama dengan `supabase.auth.signInWithPassword({ email, password: oldPassword })`.
  2. Jika valid, memperbarui password via `supabase.auth.updateUser({ password: newPassword })`.

## 5. Checklist Konfigurasi Supabase Dashboard

Agar kode OTP 6 digit benar-benar terkirim ke email user:

1. Buka **Authentication → Providers → Email** di Supabase Dashboard:
   - Aktifkan **Enable Email provider**.
   - Aktifkan **Confirm email**.
2. Buka **Authentication → Email Templates → Confirm signup**:
   - Pastikan isi email menyertakan variabel **`{{ .Token }}`** agar user menerima kode OTP 6 digit.
3. *(Opsional namun disarankan untuk produksi)* Konfigurasi **Custom SMTP** di **Project Settings → Auth → SMTP Settings** (mis. Resend) karena SMTP bawaan Supabase memiliki rate limit ketat.
