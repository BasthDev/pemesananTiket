import { apiRequest } from '../lib/apiClient';
import { readPersisted, writePersisted } from '../lib/persistCache';

export interface Banner {
  id: string;
  title: string;
  subtitle: string;
  image_url: string | null;
  link_type: 'none' | 'promo' | 'route' | 'url';
  link_target: string;
  sort_order: number;
  active: boolean;
}

export interface Port {
  id: string;
  name: string;
  city: string;
  province: string;
  image_url: string | null;
  description: string;
  sort_order: number;
  active: boolean;
}

export type VesselType = 'fast_boat' | 'ro_ro' | 'passenger' | 'cargo';

export interface Vessel {
  id: string;
  name: string;
  operator: string;
  vessel_type: VesselType;
  capacity_total: number;
  year_built: number | null;
  image_url: string | null;
  facilities: string[];
  active: boolean;
}

// Master data konten jarang berubah — cache memori + persist (SWR)
// supaya layar langsung render tanpa menunggu jaringan.
const MEM_TTL_MS = 5 * 60 * 1000;
const PERSIST_TTL_MS = 30 * 60 * 1000;

interface CacheEntry<T> {
  ts: number;
  data: T;
}

const memCache = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

async function cachedList<T>(
  key: string,
  persistKey: string,
  fetcher: () => Promise<T[]>,
  force = false,
): Promise<T[]> {
  const mem = memCache.get(key) as CacheEntry<T[]> | undefined;
  if (!force && mem && Date.now() - mem.ts < MEM_TTL_MS) return mem.data;

  if (!force) {
    const persisted = await readPersisted<T[]>(persistKey);
    if (persisted && Date.now() - persisted.ts < PERSIST_TTL_MS) {
      memCache.set(key, { ts: persisted.ts, data: persisted.data });
      // SWR — tampilkan data lama, refresh diam-diam.
      void fetcher()
        .then((d) => {
          memCache.set(key, { ts: Date.now(), data: d });
          writePersisted(persistKey, d);
        })
        .catch(() => {});
      return persisted.data;
    }
  }

  const p = inflight.get(key) as Promise<T[]> | undefined;
  if (p) return p;

  const promise = fetcher()
    .then((d) => {
      memCache.set(key, { ts: Date.now(), data: d });
      writePersisted(persistKey, d);
      return d;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

export const ContentService = {
  getBanners(force = false): Promise<Banner[]> {
    return cachedList<Banner>(
      'banners',
      'banners',
      () => apiRequest<{ banners: Banner[] }>('/banners').then((r) => r.banners ?? []),
      force,
    );
  },
  getPorts(force = false): Promise<Port[]> {
    return cachedList<Port>(
      'ports',
      'ports',
      () => apiRequest<{ ports: Port[] }>('/ports').then((r) => r.ports ?? []),
      force,
    );
  },
  getVessels(force = false): Promise<Vessel[]> {
    return cachedList<Vessel>(
      'vessels',
      'vessels',
      () => apiRequest<{ vessels: Vessel[] }>('/vessels').then((r) => r.vessels ?? []),
      force,
    );
  },
};
