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
    duration_label: string;
    carrier: string;
    price: number;
    class_prices: Record<string, number>;
    days_of_week: number[] | null;
    capacity: Record<string, number>;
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

const ROUTES_TTL_MS = 60 * 1000;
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
        duration: s.duration_label,
        carrier: s.carrier,
        price: s.price,
        class_prices: s.class_prices ?? {},
        days_of_week: s.days_of_week ?? null,
        capacity: s.capacity,
        available: s.available,
      })),
    }));
}

export const TripService = {
  getRoutes(): Promise<FerryRoute[]> {
    if (routesCache && Date.now() - routesCache.ts < ROUTES_TTL_MS) {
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
