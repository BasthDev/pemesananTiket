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
  code: string;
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
  status: 'held' | 'paid' | 'cancelled' | 'expired' | 'refunded';
  payment_expires_at: string;
  paid_at: string | null;
  outbound_scanned_at: string | null;
  return_scanned_at: string | null;
  change_count: number;
  last_change_type?: 'refund' | 'reschedule' | 'upgrade';
  last_change_at?: string | null;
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
  // Rekonsiliasi status bayar dengan gateway (Snap Status API) —
  // jaring pengaman bila webhook belum sampai/gagal diverifikasi.
  // Server settle booking bila sudah dibayar, lalu return Booking terbaru.
  checkPayment: (bookingId: string) =>
    apiRequest<Booking>(`/bookings/${bookingId}/check-payment`, { method: 'POST' }),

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

// ---------- Perubahan tiket paid (refund / reschedule / upgrade) ----------

export type AdjustmentType = 'refund' | 'reschedule' | 'upgrade';
export type AdjustmentStatus =
  | 'pending'
  | 'awaiting_payment'
  | 'processing'
  | 'completed'
  | 'failed'
  | 'refund_required'
  | 'cancelled';

export interface BookingAdjustment {
  id: string;
  booking_id: string;
  user_id: string;
  type: AdjustmentType;
  status: AdjustmentStatus;
  refund_amount: number | null;
  new_sailing_id: string | null;
  new_departure_date: string | null;
  new_return_sailing_id: string | null;
  new_return_departure_date: string | null;
  new_class: string | null;
  new_unit_price: number | null;
  new_total_price: number | null;
  difference: number;
  charge_payment_id: string | null;
  note: string | null;
  created_at: string;
  completed_at: string | null;
}

// Hasil perubahan: mode 'completed'/'paid' → langsung selesai;
// 'redirect' → buka redirect_url (Snap); 'test' → qr_code + order_id.
export interface AdjustmentResult {
  adjustment: BookingAdjustment;
  mode: 'completed' | 'paid' | 'redirect' | 'test';
  booking?: Booking;
  redirect_url?: string;
  qr_code?: string;
  order_id?: string;
  payment_id?: string;
}

export interface QuoteResult {
  type: AdjustmentType;
  new_total_price: number;
  difference: number; // + bayar selisih, - refund selisih
  refund_amount?: number;
}

export interface ReschedulePayload {
  sailing_id: string;
  departure_date: string;
  return_sailing_id?: string;
  return_departure_date?: string;
  return_url?: string;
}

export const AdjustmentService = {
  quote: (bookingId: string, body: Record<string, unknown>) =>
    apiRequest<QuoteResult>(`/bookings/${bookingId}/quote`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  refund: (bookingId: string) =>
    apiRequest<AdjustmentResult>(`/bookings/${bookingId}/refund`, { method: 'POST' }),

  reschedule: (bookingId: string, payload: ReschedulePayload) =>
    apiRequest<AdjustmentResult>(`/bookings/${bookingId}/reschedule`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  upgrade: (bookingId: string, payload: { class: string; return_url?: string }) =>
    apiRequest<AdjustmentResult>(`/bookings/${bookingId}/upgrade`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listByBooking: (bookingId: string) =>
    apiRequest<{ adjustments: BookingAdjustment[] }>(`/bookings/${bookingId}/adjustments`),

  pay: (adjustmentId: string, returnUrl?: string) =>
    apiRequest<AdjustmentResult>(`/adjustments/${adjustmentId}/pay`, {
      method: 'POST',
      body: JSON.stringify(returnUrl ? { return_url: returnUrl } : {}),
    }),

  cancel: (adjustmentId: string) =>
    apiRequest<{ adjustment: BookingAdjustment }>(`/adjustments/${adjustmentId}/cancel`, {
      method: 'POST',
    }),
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
