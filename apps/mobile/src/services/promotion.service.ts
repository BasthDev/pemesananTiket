import { Image } from 'expo-image';
import { apiRequest } from '../lib/apiClient';
import type { ImageSourcePropType } from 'react-native';

export interface Promo {
  id: string;
  tag: string;
  title: string;
  sub: string;
  detail: string;
  image?: ImageSourcePropType | string;
  point_costs: Record<string, number>;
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
}

interface ApiPromo {
  id: string;
  tag: string;
  title: string;
  sub: string;
  detail: string;
  image_url: string | null;
  point_costs: Record<string, number>;
  active: boolean;
}

const LIST_TTL_MS = 5 * 60 * 1000;
let listCache: { ts: number; data: Promo[] } | null = null;
let listInflight: Promise<Promo[]> | null = null;

export function invalidatePromoCache() {
  listCache = null;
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
  }));
  const urls = promos
    .map((p) => (typeof p.image === 'string' ? p.image : null))
    .filter((u): u is string => !!u);
  if (urls.length > 0) {
    void Image.prefetch(urls, 'memory-disk').catch(() => {});
  }
  return promos;
}

export const PromotionService = {
  async list(): Promise<Promo[]> {
    if (listCache && Date.now() - listCache.ts < LIST_TTL_MS) {
      return listCache.data;
    }
    if (!listInflight) {
      listInflight = fetchPromos()
        .then((data) => {
          listCache = { ts: Date.now(), data };
          return data;
        })
        .finally(() => {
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

  redeem: (promoId: string, cabinClass: string) =>
    apiRequest<PromoRedemption>(`/promotions/${promoId}/redeem`, {
      method: 'POST',
      body: JSON.stringify({ class: cabinClass }),
    }),

  myRedemptions: () =>
    apiRequest<{ redemptions: PromoRedemption[] }>('/redemptions/me'),
};
