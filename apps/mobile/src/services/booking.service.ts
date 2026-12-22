import * as Linking from 'expo-linking';
import { apiRequest } from '../lib/apiClient';
import { TripService } from './trip.service';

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

// Hasil POST /bookings/{id}/pay.
// mode 'paid'    → booking langsung lunas (tiket gratis / gateway mock).
// mode 'redirect'→ buka redirect_url (halaman pembayaran gateway, mis. Snap),
//                  status 'paid' di-settle via webhook → poll booking.
// mode 'test'    → PAYMENT_PROVIDER=test (dev): tampilkan qr_code (QRIS
//                  payload), lalu testSettle mensimulasikan pembayaran.
export interface PayResult {
  mode: 'paid' | 'redirect' | 'test';
  booking?: Booking;
  redirect_url?: string;
  qr_code?: string;
  order_id?: string;
  payment_id?: string;
  expires_at?: string;
}

export const BookingService = {
  async hold(payload: HoldBookingPayload) {
    const booking = await apiRequest<Booking>('/bookings/hold', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    // Remaining seat capacity changed immediately on hold
    TripService.invalidate();
    return booking;
  },

  async pay(id: string, returnUrl?: string) {
    const res = await apiRequest<PayResult>(`/bookings/${id}/pay`, {
      method: 'POST',
      body: JSON.stringify(returnUrl ? { return_url: returnUrl } : {}),
    });
    // Kursi berubah saat hold; paid/expire juga mempengaruhi ketersediaan
    TripService.invalidate();
    return res;
  },

  // Simulasi settlement untuk mode 'test' (PAYMENT_PROVIDER=test, dev only).
  testSettle: (orderId: string) =>
    apiRequest<{ status: string }>('/payments/test/settle', {
      method: 'POST',
      body: JSON.stringify({ order_id: orderId }),
    }),

  async cancel(id: string) {
    const booking = await apiRequest<Booking>(`/bookings/${id}/cancel`, { method: 'POST' });
    // Seats were restored atomically on cancel
    TripService.invalidate();
    return booking;
  },

  get: (id: string) => apiRequest<Booking>(`/bookings/${id}`),

  listMine: () => apiRequest<{ bookings: Booking[] }>('/bookings/me'),
};

// Pre-warm charge gateway di background saat user menuju halaman
// pembayaran. Backend me-reuse charge pending yang sama, jadi tap "Bayar"
// di halaman payment langsung membuka Snap URL tanpa menunggu pembuatan
// transaksi. Error diabaikan — payment page akan retry saat user tap Bayar.
export function prewarmPayment(id: string) {
  // return_url harus sama dengan yang dipakai payment page — Snap
  // transaction menyimpan finish callback saat charge dibuat, dan
  // charge di-reuse (bukan dibuat ulang) saat user tap Bayar.
  void BookingService.pay(id, Linking.createURL('/payment/done')).catch(() => {});
}
