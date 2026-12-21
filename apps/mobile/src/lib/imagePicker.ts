import * as ImagePicker from 'expo-image-picker';

/**
 * Guarantees at most one native image picker session is active app-wide,
 * preventing overlapping promises from delivering results to the wrong caller.
 */
let activePicker: 'library' | 'camera' | null = null;
const LOCK_TIMEOUT_MS = 120_000;

async function withPickerLock<T>(
  kind: 'library' | 'camera',
  fn: () => Promise<T>,
): Promise<T> {
  if (activePicker) {
    throw new Error(
      kind === 'camera'
        ? 'Kamera masih digunakan. Tunggu sebentar lalu coba lagi.'
        : 'Pemilih galeri masih terbuka. Tunggu sebentar lalu coba lagi.',
    );
  }
  activePicker = kind;
  const timer = setTimeout(() => {
    if (activePicker === kind) activePicker = null;
  }, LOCK_TIMEOUT_MS);
  try {
    return await fn();
  } finally {
    clearTimeout(timer);
    if (activePicker === kind) activePicker = null;
  }
}

export function launchImageLibrary(
  options?: Parameters<typeof ImagePicker.launchImageLibraryAsync>[0],
) {
  return withPickerLock('library', () => ImagePicker.launchImageLibraryAsync(options));
}

export function launchCamera(
  options?: Parameters<typeof ImagePicker.launchCameraAsync>[0],
) {
  return withPickerLock('camera', () => ImagePicker.launchCameraAsync(options));
}
