import { Image } from 'expo-image';
import { apiRequest } from '../lib/apiClient';
import { readPersisted, removePersisted, writePersisted } from '../lib/persistCache';
import type { ImageSourcePropType } from 'react-native';

export interface Promo {
  id: string;
  tag: string;
  title: string;
  sub: string;
  detail: string;
  image?: ImageSourcePropType | string;
  point_costs: Record<string, number>;
  /** Maks penumpang yang dicakup satu voucher (0/undefined = ikut default server). */
  max_passengers?: number;
  /** Tipe perjalanan yang diizinkan: 'oneway' | 'roundtrip'. */
  trip_types?: string[];
  /** Periode kampanye promo (ISO) — di luar window promo tidak tampil/ditukar. */
  valid_from?: string | null;
  valid_until?: string | null;
  /** Umur voucher dalam hari sejak ditukar (undefined = default server 30 hari). */
  redeem_validity_days?: number | null;
  /** 'free_ticket' = total jadi 0; 'discount' = potongan harga. */
  benefit_type?: 'free_ticket' | 'discount';
  /** 'percent' | 'fixed' — hanya untuk benefit discount. */
  discount_type?: 'percent' | 'fixed' | null;
  /** Persen (0-100) atau nominal IDR. */
  discount_value?: number | null;
  /** 'points' = tukar poin; 'claim' = klaim gratis dengan stok. */
  redeem_mode?: 'points' | 'claim';
  /** Maks redemption; null/undefined = tanpa batas. */
  quota?: number | null;
  /** Sisa stok (quota - terpakai); undefined = tanpa quota. */
  stock_remaining?: number;
}

export interface PromoRedemption {
  id: string;
  user_id: string;
  promo_id: string;
  class: string;
  points_cost: number;
  status: 'issued' | 'used' | 'expired' | 'revoked';
  booking_id: string | null;
  expires_at: string | null;
  created_at: string;
  /** Snapshot benefit saat voucher diterbitkan. */
  benefit_type?: 'free_ticket' | 'discount';
  discount_type?: 'percent' | 'fixed' | null;
  discount_value?: number | null;
}

interface ApiPromo {
  id: string;
  tag: string;
  title: string;
  sub: string;
  detail: string;
  image_url: string | null;
  point_costs: Record<string, number>;
  max_passengers: number;
  trip_types: string[];
  valid_from: string | null;
  valid_until: string | null;
  redeem_validity_days: number | null;
  benefit_type: 'free_ticket' | 'discount';
  discount_type: 'percent' | 'fixed' | null;
  discount_value: number | null;
  redeem_mode: 'points' | 'claim';
  quota: number | null;
  stock_remaining?: number;
  active: boolean;
}

const LIST_TTL_MS = 5 * 60 * 1000;
const LIST_PERSIST_KEY = 'promos';
const LIST_PERSIST_TTL_MS = 30 * 60 * 1000;
let listCache: { ts: number; data: Promo[] } | null = null;
let listInflight: Promise<Promo[]> | null = null;

export function invalidatePromoCache() {
  listCache = null;
  removePersisted(LIST_PERSIST_KEY);
}

async function fetchPromos(): Promise<Promo[]> {
  const res = await apiRequest<{ promotions: ApiPromo[] }>('/promotions');
  const promos = res.promotions.map((p) => ({
    id: p.id,
    tag: p.tag,
    title: p.title,
    sub: p.sub,
    detail: p.detail,
    image: p.image_url ?? undefined,
    point_costs: p.point_costs ?? {},
    max_passengers: p.max_passengers,
    trip_types: p.trip_types ?? [],
    valid_from: p.valid_from,
    valid_until: p.valid_until,
    redeem_validity_days: p.redeem_validity_days,
    benefit_type: p.benefit_type ?? 'free_ticket',
    discount_type: p.discount_type ?? null,
    discount_value: p.discount_value ?? null,
    redeem_mode: p.redeem_mode ?? 'points',
    quota: p.quota ?? null,
    stock_remaining: p.stock_remaining,
  }));
  const urls = promos
    .map((p) => (typeof p.image === 'string' ? p.image : null))
    .filter((u): u is string => !!u);
  if (urls.length > 0) {
    void Image.prefetch(urls, 'memory-disk').catch(() => {});
  }
  return promos;
}

async function loadPromos(): Promise<Promo[]> {
  const persisted = await readPersisted<Promo[]>(LIST_PERSIST_KEY);
  if (persisted && Date.now() - persisted.ts < LIST_PERSIST_TTL_MS) {
    listCache = { ts: persisted.ts, data: persisted.data };
    // SWR — data lama tampil instan, refresh diam-diam.
    void fetchPromos()
      .then((d) => {
        listCache = { ts: Date.now(), data: d };
        writePersisted(LIST_PERSIST_KEY, d);
      })
      .catch(() => {});
    return persisted.data;
  }
  const data = await fetchPromos();
  listCache = { ts: Date.now(), data };
  writePersisted(LIST_PERSIST_KEY, data);
  return data;
}

export const PromotionService = {
  list(): Promise<Promo[]> {
    if (listCache && Date.now() - listCache.ts < LIST_TTL_MS) {
      return Promise.resolve(listCache.data);
    }
    if (!listInflight) {
      listInflight = loadPromos().finally(() => {
        listInflight = null;
      });
    }
    return listInflight;
  },

  invalidate: invalidatePromoCache,

  async getById(id: string): Promise<Promo | null> {
    const all = await PromotionService.list();
    return all.find((p) => p.id === id) ?? null;
  },

  redeem: async (promoId: string, cabinClass: string) => {
    const r = await apiRequest<PromoRedemption>(`/promotions/${promoId}/redeem`, {
      method: 'POST',
      body: JSON.stringify({ class: cabinClass }),
    });
    // Stok promo berubah — buang cache list agar UI menampilkan sisa
    // kuota terbaru.
    invalidatePromoCache();
    return r;
  },

  myRedemptions: () =>
    apiRequest<{ redemptions: PromoRedemption[] }>('/redemptions/me'),
};
