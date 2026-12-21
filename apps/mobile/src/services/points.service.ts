import { apiRequest } from '../lib/apiClient';

export interface PointTransaction {
  id: string;
  user_id: string;
  delta: number;
  reason: string;
  booking_id: string | null;
  promo_redemption_id: string | null;
  note: string;
  created_at: string;
}

export interface MyPoints {
  balance: number;
  transactions: PointTransaction[];
}

export const PointsService = {
  getMyPoints: () => apiRequest<MyPoints>('/points/me'),
};
