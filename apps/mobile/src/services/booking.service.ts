import { apiRequest } from '../lib/apiClient';

export interface PassengerPayload {
  title: string;
  name: string;
  nationality: string;
  passport?: string;
}

export interface Booking {
  id: string;
  user_id: string;
  sailing_id: string;
  route_id: string;
  trip_type: 'oneway' | 'roundtrip';
  class: string;
  passengers: PassengerPayload[];
  qty: number;
  departure_date: string;
  return_sailing_id: string | null;
  return_departure_date: string | null;
  unit_price: number;
  total_price: number;
  points_used: number;
  redemption_id: string | null;
  status: 'held' | 'paid' | 'cancelled' | 'expired';
  payment_expires_at: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HoldBookingPayload {
  sailing_id: string;
  departure_date: string;
  trip_type: 'oneway' | 'roundtrip';
  class: string;
  passengers: PassengerPayload[];
  redemption_id?: string;
  return_sailing_id?: string;
  return_departure_date?: string;
}

export const BookingService = {
  hold: (payload: HoldBookingPayload) =>
    apiRequest<Booking>('/bookings/hold', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  pay: (id: string) =>
    apiRequest<Booking>(`/bookings/${id}/pay`, { method: 'POST' }),

  cancel: (id: string) =>
    apiRequest<Booking>(`/bookings/${id}/cancel`, { method: 'POST' }),

  get: (id: string) => apiRequest<Booking>(`/bookings/${id}`),

  listMine: () => apiRequest<{ bookings: Booking[] }>('/bookings/me'),
};
