import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useIsFocused } from 'expo-router';

export interface HeaderConfig {
  title: string;
  subtitle?: string;
  avatarText?: string;
  avatarUrl?: string | null;
  onAvatarPress?: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
}

interface HeaderEntry {
  id: number;
  config: HeaderConfig | null;
  focused: boolean;
}

interface RegistrationContextValue {
  register: (id: number, config: HeaderConfig | null, focused: boolean) => void;
  unregister: (id: number) => void;
}

const RegistrationContext = createContext<RegistrationContextValue | null>(null);
const EntriesContext = createContext<HeaderEntry[]>([]);

let nextHeaderId = 0;

export function HeaderProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<HeaderEntry[]>([]);

  const register = useCallback((id: number, config: HeaderConfig | null, focused: boolean) => {
    setEntries((prev) => {
      const idx = prev.findIndex((e) => e.id === id);
      // Skip update bila tidak ada perubahan — mencegah re-render
      // header yang tidak perlu setiap render screen.
      if (idx !== -1 && prev[idx].config === config && prev[idx].focused === focused) {
        return prev;
      }
      if (idx === -1) return [...prev, { id, config, focused }];
      const next = prev.slice();
      next[idx] = { id, config, focused };
      return next;
    });
  }, []);

  const unregister = useCallback((id: number) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const registration = useMemo(
    () => ({ register, unregister }),
    [register, unregister],
  );

  return (
    <RegistrationContext.Provider value={registration}>
      <EntriesContext.Provider value={entries}>
        {children}
      </EntriesContext.Provider>
    </RegistrationContext.Provider>
  );
}

export function useHeaderConfig(): HeaderConfig | null {
  return useHeaderEntry()?.config ?? null;
}

// useHeaderEntry mengembalikan entry lengkap (id + config) dari screen
// yang sedang fokus. `id` stabil selama screen mounted — dipakai sebagai
// kunci animasi header agar konten yang berubah (mis. data async) tidak
// memicu animasi ulang, hanya pergantian screen.
export function useHeaderEntry(): HeaderEntry | null {
  const entries = useContext(EntriesContext);
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].focused) return entries[i];
  }
  const last = entries[entries.length - 1];
  return last ?? null;
}

// Signature stabil untuk field primitif config — ReactNode (leading/
// trailing) tidak bisa di-deps, jadi cukup kehadirannya yang dihitung.
// Config terbaru selalu diambil dari ref, jadi node tidak pernah basi.
function headerSignature(config: HeaderConfig | null): string {
  if (!config) return 'null';
  return JSON.stringify({
    t: config.title,
    s: config.subtitle ?? null,
    a: config.avatarText ?? null,
    u: config.avatarUrl ?? null,
    o: config.onAvatarPress != null,
    l: config.leading != null,
    tr: config.trailing != null,
  });
}

export function useHeader(config: HeaderConfig | null) {
  const ctx = useContext(RegistrationContext);
  const isFocused = useIsFocused();
  const [id] = useState(() => ++nextHeaderId);
  const configRef = useRef(config);

  // Sinkronkan config terbaru ke ref tiap render.
  useEffect(() => {
    configRef.current = config;
  });

  const sig = headerSignature(config);

  // Hanya register ulang saat signature berubah atau fokus berubah —
  // bukan setiap render. Inilah yang membuat header tidak "ke-trigger"
  // dobel saat screen load/re-render.
  useEffect(() => {
    ctx?.register(id, configRef.current, isFocused);
  }, [ctx, id, isFocused, sig]);

  useEffect(() => {
    return () => ctx?.unregister(id);
  }, [ctx, id]);
}
