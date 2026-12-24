import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import { formatIDR } from '../lib/trips';
import { isDepartureDayPast, isLegWindowPassed } from '../lib/checkinWindow';
import type { Booking } from '../services/booking.service';

export const BOOKING_STATUS_META: Record<
  Booking['status'],
  { label: string; color: string; bg: string }
> = {
  held: { label: 'Menunggu Bayar', color: Colors.warning, bg: '#FEF3C7' },
  paid: { label: 'Lunas', color: Colors.success, bg: Colors.successSoft },
  cancelled: { label: 'Dibatalkan', color: Colors.error, bg: Colors.errorSoft },
  expired: { label: 'Kedaluwarsa', color: Colors.textSecondary, bg: Colors.surfaceMuted },
  refunded: { label: 'Dana Dikembalikan', color: Colors.info ?? Colors.primary, bg: Colors.primarySoft },
};

export function formatBookingDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

interface Props {
  booking: Booking;
  routeName?: string;
  // sailing_id → "HH:MM" jam berangkat, untuk hitung window aktifasi leg.
  departures?: Record<string, string>;
  onPress?: () => void;
}

export function formatTimeLeft(iso: string, now = Date.now()): string {
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return 'Waktu habis';
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function isHoldExpired(b: Booking, now = Date.now()): boolean {
  return (
    b.status === 'held' &&
    new Date(b.payment_expires_at).getTime() <= now
  );
}

export function bookingDisplayStatus(b: Booking, now = Date.now()): Booking['status'] {
  return isHoldExpired(b, now) ? 'expired' : b.status;
}

export default function BookingCard({
  booking: b,
  routeName,
  departures,
  now,
  onPress,
}: Props & { now: number }) {
  const currentNow = now;
  const displayStatus = bookingDisplayStatus(b, currentNow);
  const meta = BOOKING_STATUS_META[displayStatus];
  const isHeld = displayStatus === 'held';

  // Status tiap leg e-tiket untuk tiket paid — dipakai strip detail di
  // bawah card. Leg yang masih aktif tidak ditampilkan supaya ringkas.
  type LegState = 'used' | 'expired' | 'active';
  const legState = (
    dateISO: string,
    sailingId: string | null,
    scannedAt: string | null,
  ): LegState => {
    if (scannedAt) return 'used';
    const dep = sailingId ? departures?.[sailingId] : undefined;
    if (isLegWindowPassed(dateISO, dep, currentNow)) return 'expired';
    // Sailing tidak ditemukan (dihapus/nonaktif) → fallback tanggal saja.
    if (dep === undefined && isDepartureDayPast(dateISO, currentNow)) {
      return 'expired';
    }
    return 'active';
  };
  const paid = b.status === 'paid';
  const legInfos: { label: string; state: LegState }[] = paid
    ? [
        {
          label: 'pergi',
          state: legState(b.departure_date, b.sailing_id, b.outbound_scanned_at),
        },
        ...(b.return_departure_date && b.return_sailing_id
          ? [
              {
                label: 'pulang',
                state: legState(
                  b.return_departure_date,
                  b.return_sailing_id,
                  b.return_scanned_at,
                ),
              },
            ]
          : []),
      ].filter((l) => l.state !== 'active')
    : [];

  const bookingCode = b.id.slice(0, 8).toUpperCase();
  const tripLabel = b.trip_type === 'roundtrip' ? ' • PP' : '';

  const LEG_META: Record<LegState, { icon: keyof typeof Ionicons.glyphMap; color: string; text: string }> = {
    used: { icon: 'checkmark-circle', color: Colors.success, text: 'telah digunakan' },
    expired: { icon: 'alert-circle', color: Colors.error, text: 'telah kadaluarsa' },
    active: { icon: 'time-outline', color: Colors.textSecondary, text: 'masih berlaku' },
  };

  return (
    <View>
    <Pressable style={styles.card} onPress={onPress} disabled={!onPress}>
      <View style={styles.metaBar}>
        <Text style={styles.bookingCode}>#{b.code || bookingCode}</Text>
        <View style={styles.badgeRow}>
          {b.change_count > 0 ? (
            <View style={[styles.badge, { backgroundColor: Colors.surfaceMuted }]}>
              <Text style={[styles.badgeText, { color: Colors.info }]}>
                Diubah{b.change_count > 1 ? ` ×${b.change_count}` : ''}
              </Text>
            </View>
          ) : null}
          <View style={[styles.badge, { backgroundColor: meta.bg }]}>
            <Text style={[styles.badgeText, { color: meta.color }]}>
              {isHeld ? `Bayar • ${formatTimeLeft(b.payment_expires_at, currentNow)}` : meta.label}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.cardMain}>
        <View style={styles.cardIcon}>
          <Ionicons name="boat-outline" size={18} color={Colors.primary} />
        </View>
        <View style={styles.cardInfo}>
          <Text style={styles.cardRoute}>{routeName ?? b.route_id}</Text>
          <Text style={styles.cardMeta}>
            {formatBookingDate(b.departure_date)}
            {tripLabel}
          </Text>
          <Text style={styles.cardMeta}>
            {b.class} • {b.qty} orang
          </Text>
        </View>
      </View>

      <View style={styles.cardBottom}>
        <View style={styles.cardBottomInfo}>
          <Text style={styles.cardTotal}>
            {b.total_price === 0 ? 'Gratis (poin)' : formatIDR(b.total_price)}
          </Text>
          {b.points_used > 0 ? (
            <Text style={styles.cardPoints}>
              {b.points_used.toLocaleString('id-ID')} poin dipakai
            </Text>
          ) : null}
        </View>
        {onPress ? (
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        ) : null}
      </View>
    </Pressable>
    {legInfos.length > 0 ? (
      <View style={styles.legCard}>
        {legInfos.map((l, i) => {
          const m = LEG_META[l.state];
          return (
            <View key={i} style={styles.legLine}>
              <Ionicons name={m.icon} size={15} color={m.color} />
              <Text style={[styles.legText, { color: m.color }]}>
                E-tiket {l.label} {m.text}
              </Text>
            </View>
          );
        })}
      </View>
    ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: 16,
    zIndex: 1,
  },
  metaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  bookingCode: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.medium,
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  cardMain: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: {
    flex: 1,
    gap: 2,
  },
  cardRoute: {
    fontSize: FontSize.lg,
    lineHeight: 20,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 2,
  },
  cardMeta: {
    fontSize: FontSize.sm,
    lineHeight: 17,
    color: Colors.textSecondary,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  cardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  cardBottomInfo: {
    flex: 1,
  },
  cardTotal: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
    fontVariant: ['tabular-nums'],
  },
  cardPoints: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  legCard: {
    marginTop: -14,
    marginHorizontal: 10,
    zIndex: 0,
    backgroundColor: Colors.surfaceWhite,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    borderTopWidth: 0,
    borderBottomLeftRadius: Radius.xl,
    borderBottomRightRadius: Radius.xl,
    paddingHorizontal: 14,
    paddingTop: 20,
    paddingBottom: 12,
    gap: 6,
  },
  legLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
});
