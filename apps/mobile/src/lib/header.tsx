import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  const entries = useContext(EntriesContext);
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].focused) return entries[i].config;
  }
  return entries[entries.length - 1]?.config ?? null;
}

export function useHeader(config: HeaderConfig | null) {
  const ctx = useContext(RegistrationContext);
  const isFocused = useIsFocused();
  const [id] = useState(() => ++nextHeaderId);

  useEffect(() => {
    ctx?.register(id, config, isFocused);
  });

  useEffect(() => {
    return () => ctx?.unregister(id);
  }, [ctx, id]);
}
