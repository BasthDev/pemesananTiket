export function calcAge(dob: Date | null): number | null {
  if (!dob) return null;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
    age--;
  }
  return age;
}

export function formatDateDisplay(isoDate: string | null | undefined): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const monthIdx = Number(parts[1]) - 1;
  return `${parts[2]} ${months[monthIdx] ?? parts[1]} ${parts[0]}`;
}

export function toIsoDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(isoDate: string | null | undefined): Date | null {
  if (!isoDate) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Map Supabase/API/network errors to friendly Indonesian messages. */
export function friendlyError(error: unknown, fallback?: string): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const msg = raw.toLowerCase();
  const fb = fallback ?? 'Terjadi kesalahan. Silakan coba lagi.';

  if (msg.includes('invalid login credentials')) {
    return 'Email atau password salah. Silakan periksa kembali.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Email Anda belum diverifikasi. Silakan cek kotak masuk atau folder spam.';
  }
  if (msg.includes('user already registered') || msg.includes('already exists')) {
    return 'Email ini sudah terdaftar. Silakan langsung masuk.';
  }
  if (msg.includes('username already taken')) {
    return 'Username sudah digunakan. Silakan pilih username lain.';
  }
  if (msg.includes('password should be at least')) {
    return 'Password terlalu pendek. Gunakan minimal 6 karakter.';
  }
  if (msg.includes('rate limit') || msg.includes('too many requests')) {
    return 'Terlalu banyak percobaan. Silakan tunggu beberapa saat.';
  }
  if (msg.includes('invalid email')) {
    return 'Format email tidak valid.';
  }
  if (msg.includes('token') || msg.includes('otp') || msg.includes('expired')) {
    return 'Kode OTP salah atau sudah kedaluwarsa. Silakan kirim ulang kode.';
  }
  if (msg.includes('duplicate key') || msg.includes('unique')) {
    return 'Data sudah terdaftar sebelumnya.';
  }
  if (msg.includes('unsupported image format')) {
    return 'Format gambar tidak didukung. Gunakan JPEG, PNG, atau WebP.';
  }
  if (msg.includes('file too large') || msg.includes('exceeds 5 mb')) {
    return 'Ukuran foto maksimal 5 MB.';
  }
  if (msg.includes('network request failed') || msg.includes('failed to fetch') || msg.includes('network')) {
    return 'Gagal terhubung ke server. Periksa koneksi internet dan pastikan API aktif.';
  }
  if (msg.includes('timeout')) {
    return 'Koneksi melambat. Silakan coba lagi.';
  }

  return raw.trim() && raw.length < 140 ? raw : fb;
}
