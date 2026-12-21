# Arsitektur NYX

## Diagram Alur Sistem

```mermaid
flowchart LR
  subgraph Mobile["apps/mobile (Expo + React Native)"]
    Screens["Screens: index, auth, verify-otp, profile, change-password"]
    Toast["PopupHost (Toast Notification)"]
    AuthCtx["AuthProvider (lib/auth.tsx)"]
    AuthSvc["AuthService (services/auth.service.ts)"]
    UserSvc["UserService (services/user.service.ts)"]
    ApiCli["apiClient (JSON + Multipart)"]
  end

  subgraph Supabase["Supabase"]
    SBAuth["Supabase Auth (Email + OTP)"]
    SBDB["PostgreSQL (public.profiles)"]
    SBStorage["Supabase Storage (bucket: avatars)"]
  end

  subgraph API["apps/api (Golang)"]
    CORS["CORS Middleware"]
    JWT["JWT Middleware (ES256 JWKS / HS256)"]
    ProfileH["ProfileHandler"]
    ProfileSvc["ProfileService"]
    StorageSvc["StorageService (Service Role Key)"]
    Repo["ProfileRepository (pgxpool)"]
  end

  Screens --> Toast
  Screens --> AuthCtx
  AuthCtx --> AuthSvc
  AuthSvc -- "Direct Auth" --> SBAuth
  Screens --> UserSvc
  UserSvc --> ApiCli
  ApiCli -- "Bearer JWT" --> CORS --> JWT --> ProfileH
  ProfileH --> ProfileSvc --> Repo --> SBDB
  ProfileH --> StorageSvc --> SBStorage
```

## Struktur Monorepo

```text
nyx-project/
├── apps/
│   ├── api/                         # Backend Golang
│   │   ├── cmd/server/main.go       # Entrypoint HTTP server + timeout
│   │   ├── internal/
│   │   │   ├── config/config.go     # Loader environment variables
│   │   │   ├── database/postgres.go # Koneksi pgxpool
│   │   │   ├── domain/profile.go    # Struct Profile & UpsertProfileInput
│   │   │   ├── handler/profile.go   # GET/PUT /profile & POST /profile/avatar
│   │   │   ├── middleware/
│   │   │   │   ├── auth.go          # Verifikasi JWT Supabase (JWKS ECDSA / HMAC)
│   │   │   │   └── cors.go          # Middleware CORS
│   │   │   ├── repository/profile.go# Query SQL ke public.profiles
│   │   │   ├── router/router.go     # Registrasi route & dependency wiring
│   │   │   └── service/
│   │   │       ├── profile.go       # Business logic profil
│   │   │       └── storage.go       # Upload ke Supabase Storage REST API
│   │   ├── migrations/
│   │   │   ├── 001_profiles.sql
│   │   │   └── 002_profile_birth_gender.sql
│   │   ├── Dockerfile
│   │   └── go.mod
│   └── mobile/                      # Aplikasi Expo React Native
│       └── src/
│           ├── app/                 # Expo Router screens
│           │   ├── _layout.tsx      # Root providers + PopupHost toast
│           │   ├── index.tsx        # Home / ringkasan profil
│           │   ├── auth.tsx         # Login & Register
│           │   ├── verify-otp.tsx   # Verifikasi OTP 6 digit
│           │   ├── profile.tsx      # Edit profil & upload foto
│           │   └── change-password.tsx
│           ├── components/          # Komponen UI adaptasi mandorajav2
│           │   └── app-ui/          # Re-export barrel + DatePicker/GenderDropdown
│           ├── config/              # env.ts & network.ts (auto-resolve host)
│           ├── lib/                 # auth.tsx, apiClient.ts, supabase.ts, theme.ts, utils.ts, imagePicker.ts
│           └── services/            # auth.service.ts & user.service.ts
├── docs/                            # Dokumentasi proyek
├── docker-compose.yml
└── package.json
```

## Pembagian Tanggung Jawab

| Domain | Ditangani Oleh | Catatan |
| :--- | :--- | :--- |
| Sign In / Sign Up / Logout | Mobile → Supabase Auth | Direct via `@supabase/supabase-js` |
| Kirim / Verifikasi / Resend OTP | Mobile → Supabase Auth | Token 6 digit melalui email |
| Ganti Password | Mobile → Supabase Auth | Verifikasi password lama dulu |
| Baca & Ubah Profil | Mobile → Golang API → PostgreSQL | Wajib header `Authorization: Bearer <access_token>` |
| Upload Foto Profil (Avatar) | Mobile → Golang API → Supabase Storage | File dikompres di mobile, divalidasi di Go (max 5 MB) |
