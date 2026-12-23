import { apiRequest } from '../lib/apiClient';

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

export const ContentService = {
  getBanners(): Promise<Banner[]> {
    return apiRequest<{ banners: Banner[] }>('/banners').then((r) => r.banners ?? []);
  },
  getPorts(): Promise<Port[]> {
    return apiRequest<{ ports: Port[] }>('/ports').then((r) => r.ports ?? []);
  },
  getVessels(): Promise<Vessel[]> {
    return apiRequest<{ vessels: Vessel[] }>('/vessels').then((r) => r.vessels ?? []);
  },
};
