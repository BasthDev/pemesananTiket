import AsyncStorage from '@react-native-async-storage/async-storage';

// Cache persisten ringan (AsyncStorage) untuk data master yang jarang
// berubah — rute, promo, banner, pelabuhan, armada. Pola yang dipakai:
// stale-while-revalidate — data lama langsung ditampilkan (first paint
// instan), lalu background refresh memperbarui cache untuk request
// berikutnya. Data transaksional (booking, poin, pembayaran) TIDAK
// pernah di-cache di sini.

const PREFIX = 'nyx:cache:';

export interface Persisted<T> {
  ts: number;
  data: T;
}

export async function readPersisted<T>(key: string): Promise<Persisted<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw) as Persisted<T>;
  } catch {
    return null;
  }
}

export function writePersisted<T>(key: string, data: T): void {
  const payload: Persisted<T> = { ts: Date.now(), data };
  void AsyncStorage.setItem(PREFIX + key, JSON.stringify(payload)).catch(() => {});
}

export function removePersisted(key: string): void {
  void AsyncStorage.removeItem(PREFIX + key).catch(() => {});
}
