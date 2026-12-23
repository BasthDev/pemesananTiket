import { apiRequest } from '../lib/apiClient';

export interface SailingSlot {
  id: string;
  depart: string;
  arrive: string;
  duration: string;
  carrier: string;
  price: number;
  class_prices: Record<string, number>;
  days_of_week: number[] | null;
  capacity: Record<string, number>;
  capacity_total: Record<string, number>;
  available: Record<string, number>;
}

export interface FerryRouteAPI {
  id: string;
  from_name: string;
  to_name: string;
  sailings: {
    id: string;
    depart_time: string;
    arrive_time: string;
    duration: string;
    carrier: string;
    price: number;
    class_prices: Record<string, number>;
    days_of_week: number[] | null;
    capacity: Record<string, number>;
    capacity_total?: Record<string, number>;
    available: Record<string, number>;
    active: boolean;
  }[];
}

export interface FerryRoute {
  id: string;
  from: string;
  to: string;
  schedules: SailingSlot[];
}

function hhmm(t: string): string {
  return t.slice(0, 5);
}

// classesOf mengembalikan union nama kelas dari class_prices/capacity
// sebuah sailing — kelas adalah data DB, bukan konstanta.
export function classesOf(s: {
  class_prices?: Record<string, number>;
  capacity?: Record<string, number>;
}): string[] {
  const set = new Set<string>();
  for (const k of Object.keys(s.class_prices ?? {})) set.add(k);
  for (const k of Object.keys(s.capacity ?? {})) set.add(k);
  return [...set];
}

// classesOfSchedules — union kelas dari sekumpulan jadwal (satu rute /
// leg tertentu). Dipakai untuk opsi kelas di form pesan & ubah tiket.
export function classesOfSchedules(
  schedules: { class_prices?: Record<string, number>; capacity?: Record<string, number> }[],
): string[] {
  const set = new Set<string>();
  for (const s of schedules) for (const c of classesOf(s)) set.add(c);
  return [...set];
}

let classesCache: { ts: number; data: string[] } | null = null;

// getClasses — semua kelas yang dijual di sailings aktif (endpoint API).
export async function getClasses(): Promise<string[]> {
  if (classesCache && Date.now() - classesCache.ts < 60_000) return classesCache.data;
  const res = await apiRequest<{ classes: string[] }>('/trips/classes');
  classesCache = { ts: Date.now(), data: res.classes ?? [] };
  return classesCache.data;
}

const ROUTES_TTL_MS = 20 * 1000;
let routesCache: { ts: number; data: FerryRoute[] } | null = null;
let routesInflight: Promise<FerryRoute[]> | null = null;

async function fetchRoutes(): Promise<FerryRoute[]> {
  const res = await apiRequest<{ routes: FerryRouteAPI[] }>('/trips/routes');
  return res.routes.map((r) => ({
    id: r.id,
    from: r.from_name,
    to: r.to_name,
    schedules: r.sailings.map((s) => ({
      id: s.id,
      depart: hhmm(s.depart_time),
      arrive: hhmm(s.arrive_time),
      duration: s.duration ?? '',
      carrier: s.carrier,
      price: s.price,
      class_prices: s.class_prices ?? {},
      days_of_week: s.days_of_week ?? null,
      capacity: s.capacity ?? {},
      capacity_total: s.capacity_total ?? s.capacity ?? {},
      available: s.available ?? s.capacity ?? {},
    })),
  }));
}

export const TripService = {
  invalidate() {
    routesCache = null;
  },

  getRoutes(opts?: { force?: boolean }): Promise<FerryRoute[]> {
    const force = opts?.force === true;
    if (!force && routesCache && Date.now() - routesCache.ts < ROUTES_TTL_MS) {
      return Promise.resolve(routesCache.data);
    }
    if (!routesInflight) {
      routesInflight = fetchRoutes()
        .then((data) => {
          routesCache = { ts: Date.now(), data };
          return data;
        })
        .finally(() => {
          routesInflight = null;
        });
    }
    return routesInflight;
  },
};
