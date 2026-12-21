# Sistem UI & Komponen (`apps/mobile`)

Komponen UI NYX diadopsi dari referensi **`D:\mandorajav2`** dengan adaptasi palet warna NYX (Indigo `#4F46E5` & Deep Navy `#1E1B4B`).

## 1. Design Tokens (`src/lib/theme.ts`)

| Token | Nilai | Penggunaan |
| :--- | :--- | :--- |
| `Colors.primary` | `#4F46E5` | Aksi utama, border aktif, tombol |
| `Colors.primaryDark` | `#312E81` | Gradasi & state terisi |
| `Colors.darkNavy` | `#1E1B4B` | Judul utama & heading |
| `Colors.backgroundLight` | `#F8FAFC` | Background layar |
| `Colors.surfaceWhite` | `#FFFFFF` | Card & input |
| `Colors.borderLight` | `#E2E8F0` | Border input & divider |
| `Colors.success` | `#059669` | Status sukses & toast success |
| `Colors.error` | `#DC2626` | Error & toast error |
| `Radius` | `sm: 10`, `md: 12`, `lg: 16`, `xl: 20`, `xxl: 24` | Konsistensi sudut card & input |

## 2. Katalog Komponen (`src/components/`)

Semua komponen dapat di-import dari barrel `src/components/app-ui`.

| Komponen | Sumber / Fungsi |
| :--- | :--- |
| `GradientHeader` | Header gradien melengkung dengan safe area, background `bg.png`, dukungan avatar / tombol back / trailing button. Dirender sekali oleh `PersistentHeader` di root layout — tidak ikut bergerak saat navigasi. |
| `useHeader` | Hook (`src/lib/header.tsx`) untuk mendaftarkan konten header per layar: `useHeader({ title, subtitle, leading, trailing, ... })`. Header mengikuti screen teratas di stack. |
| `MorphingLoadingButton` | Tombol animasi Reanimated (`idle → loading → success`). |
| `OtpPinInput` | Input 6 kotak PIN OTP dengan auto-focus, backspace mundur, dan dukungan paste. |
| `PopupHost` & `showPopup` | Sistem toast notifikasi global di bagian atas layar (`success`, `error`, `info`). |
| `FadeSlideIn` | Animasi masuk vertikal lembut untuk section & card. |
| `FadeImage` | Wrapper `expo-image` dengan cache `memory-disk` dan transisi fade. |
| `ConfirmDialog` | Modal konfirmasi tengah layar dengan tombol cancel/confirm (opsi `destructive`). |
| `FloatingTabBar` | Bottom tab bar floating pill untuk route group `(main)` — icon only, tab aktif menampilkan label dengan animasi Reanimated. |
| `CustomDatePicker` | Modal pemilih tanggal lahir dengan scroll tahun & grid tanggal. |
| `GenderDropdown` | Dropdown jenis kelamin berbasis `react-native-paper` `Menu`. |

## 3. Cara Menampilkan Toast

```ts
import { showPopup } from '../components/app-ui';

// Error
showPopup({
  type: 'error',
  title: 'Gagal menyimpan',
  message: 'Tidak dapat terhubung ke server.',
});

// Sukses
showPopup({
  type: 'success',
  title: 'Tersimpan',
  message: 'Profil berhasil diperbarui.',
});
```

`<PopupHost />` sudah dipasang satu kali di `src/app/_layout.tsx`.
