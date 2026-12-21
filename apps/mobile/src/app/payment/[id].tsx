import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../../lib/theme';
import { markBookingFormReset } from '../../lib/bookingFormReset';
import { formatIDR } from '../../lib/trips';
import {
  FadeSlideIn,
  HeaderBackButton,
  isHoldExpired,
  MorphingLoadingButton,
  SectionTitle,
  showPopup,
  type MorphButtonState,
} from '../../components/app-ui';
import { BookingService, type Booking } from '../../services/booking.service';
import { TripService, type FerryRoute } from '../../services/trip.service';

interface PayMethod {
  id: string;
  label: string;
  desc: string;
  icon: keyof typeof Ionicons.glyphMap;
}

interface MethodGroup {
  title: string;
  methods: PayMethod[];
}

const METHOD_GROUPS: MethodGroup[] = [
  {
    title: 'QRIS & E-Wallet',
    methods: [
      { id: 'qris', label: 'QRIS', desc: 'Scan dari m-banking / e-wallet', icon: 'qr-code-outline' },
      { id: 'gopay', label: 'GoPay', desc: 'Saldo GoPay', icon: 'phone-portrait-outline' },
      { id: 'ovo', label: 'OVO', desc: 'Saldo OVO', icon: 'phone-portrait-outline' },
      { id: 'dana', label: 'DANA', desc: 'Saldo DANA', icon: 'phone-portrait-outline' },
      { id: 'shopeepay', label: 'ShopeePay', desc: 'Saldo ShopeePay', icon: 'phone-portrait-outline' },
    ],
  },
  {
    title: 'Virtual Account',
    methods: [
      { id: 'va_bca', label: 'BCA Virtual Account', desc: 'm-BCA / ATM / KlikBCA', icon: 'business-outline' },
      { id: 'va_mandiri', label: 'Mandiri Virtual Account', desc: 'Livin\' / ATM Mandiri', icon: 'business-outline' },
      { id: 'va_bri', label: 'BRI Virtual Account', desc: 'BRImo / ATM BRI', icon: 'business-outline' },
      { id: 'va_bni', label: 'BNI Virtual Account', desc: 'BNI Mobile / ATM BNI', icon: 'business-outline' },
      { id: 'va_permata', label: 'Permata Virtual Account', desc: 'm-Permata / ATM Permata', icon: 'business-outline' },
    ],
  },
  {
    title: 'Gerai Retail',
    methods: [
      { id: 'indomaret', label: 'Indomaret', desc: 'Bayar di kasir Indomaret', icon: 'storefront-outline' },
      { id: 'alfamart', label: 'Alfamart', desc: 'Bayar di kasir Alfamart', icon: 'storefront-outline' },
    ],
  },
  {
    title: 'Kartu Kredit / Debit',
    methods: [
      { id: 'card', label: 'Kartu Kredit / Debit', desc: 'Visa, Mastercard, JCB', icon: 'card-outline' },
    ],
  },
];

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatTimeLeft(iso: string, now: number): string {
  const diff = new Date(iso).getTime() - now;
  if (diff <= 0) return 'Waktu habis';
  const mins = Math.floor(diff / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ready, session } = useAuth();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [routes, setRoutes] = useState<FerryRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [methodId, setMethodId] = useState<string | null>(null);
  const [payState, setPayState] = useState<MorphButtonState>('idle');
  const [now, setNow] = useState(() => Date.now());
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useHeader({
    title: 'Pembayaran',
    subtitle: booking ? `Kode ${booking.id.slice(0, 8).toUpperCase()}` : '',
    leading: <HeaderBackButton />,
  });

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (ready && !session) router.replace('/auth');
  }, [ready, session]);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [b, routeList] = await Promise.all([
        BookingService.get(id),
        TripService.getRoutes().catch(() => [] as FerryRoute[]),
      ]);
      setBooking(b);
      setRoutes(routeList);
    } catch {
      setBooking(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const route = routes.find((r) => r.id === booking?.route_id) ?? null;
  const sailing =
    route?.schedules.find((s) => s.id === booking?.sailing_id) ?? null;
  const allSchedules = routes.flatMap((r) => r.schedules);
  const retSailing = booking?.return_sailing_id
    ? allSchedules.find((s) => s.id === booking.return_sailing_id) ?? null
    : null;
  const selected = METHOD_GROUPS.flatMap((g) => g.methods).find(
    (m) => m.id === methodId,
  );
  const expired = booking ? isHoldExpired(booking) : false;
  const canPay =
    !!booking && booking.status === 'held' && !expired && !!methodId && payState === 'idle';

  const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const handlePay = async () => {
    if (!booking || !canPay) return;
    setPayState('loading');
    try {
      await BookingService.pay(booking.id);
      if (!isMountedRef.current) return;
      setPayState('success');
      markBookingFormReset();
      await waitMs(950);
      if (!isMountedRef.current) return;
      showPopup({
        type: 'success',
        title: 'Pembayaran berhasil',
        message: 'E-tiket tersedia di detail pemesanan',
      });
      router.replace({ pathname: '/booking/[id]', params: { id: booking.id } });
    } catch (e) {
      if (!isMountedRef.current) return;
      showPopup({
        type: 'error',
        title: 'Pembayaran gagal',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi',
      });
      setPayState('idle');
    }
  };

  if (!ready || !session || loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  if (!booking) {
    return (
      <View style={styles.center}>
        <Text style={styles.notFound}>Pemesanan tidak ditemukan</Text>
      </View>
    );
  }

  if (booking.status !== 'held') {
    return (
      <View style={styles.center}>
        <Ionicons name="ticket-outline" size={40} color={Colors.textSecondary} />
        <Text style={styles.notFound}>
          {booking.status === 'paid'
            ? 'Tiket ini sudah lunas.'
            : 'Pemesanan ini tidak dapat dibayar.'}
        </Text>
        <Pressable
          onPress={() =>
            router.replace({ pathname: '/booking/[id]', params: { id: booking.id } })
          }
          style={styles.viewDetailBtn}
        >
          <Text style={styles.viewDetailText}>Lihat Detail Tiket</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <FadeSlideIn beginY={14}>
          <View style={styles.summaryCard}>
            <View style={styles.summaryHeader}>
              <Text style={styles.summaryRoute}>
                {route ? `${route.from} → ${route.to}` : booking.route_id}
              </Text>
              <View style={[styles.badge, expired && styles.badgeWarn]}>
                <Text style={[styles.badgeText, expired && styles.badgeTextWarn]}>
                  {expired
                    ? 'Waktu Habis'
                    : `Sisa ${formatTimeLeft(booking.payment_expires_at, now)} mnt`}
                </Text>
              </View>
            </View>
            <Text style={styles.summarySub}>
              {formatDate(booking.departure_date)}
              {sailing ? ` • ${sailing.depart} – ${sailing.arrive}` : ''}
            </Text>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Kelas</Text>
              <Text style={styles.summaryValue}>{booking.class}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Tipe</Text>
              <Text style={styles.summaryValue}>
                {booking.trip_type === 'roundtrip' ? 'Pulang – pergi' : 'Pergi saja'}
              </Text>
            </View>
            {booking.return_departure_date ? (
              <>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Pulang</Text>
                  <Text style={styles.summaryValue}>
                    {formatDate(booking.return_departure_date)}
                  </Text>
                </View>
                {retSailing ? (
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Jadwal pulang</Text>
                    <Text style={styles.summaryValue}>
                      {retSailing.depart} – {retSailing.arrive}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : null}
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Penumpang</Text>
              <Text style={styles.summaryValue}>{booking.qty} orang</Text>
            </View>
            {booking.points_used > 0 ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Poin dipakai</Text>
                <Text style={styles.summaryValue}>
                  {booking.points_used.toLocaleString('id-ID')} poin
                </Text>
              </View>
            ) : null}
            <View style={styles.summaryDivider} />
            <View style={styles.summaryRow}>
              <Text style={styles.summaryTotalLabel}>Total Bayar</Text>
              <Text style={styles.summaryTotalValue}>
                {booking.total_price === 0
                  ? 'Gratis (poin)'
                  : formatIDR(booking.total_price)}
              </Text>
            </View>
          </View>
        </FadeSlideIn>

        <FadeSlideIn beginY={14} delay={60}>
          <SectionTitle>Pilih Metode Pembayaran</SectionTitle>
          {METHOD_GROUPS.map((group, gi) => (
            <View key={group.title} style={styles.groupWrap}>
              <Text style={styles.groupTitle}>{group.title}</Text>
              <View style={styles.groupCard}>
                {group.methods.map((m, mi) => {
                  const active = methodId === m.id;
                  return (
                    <Pressable
                      key={m.id}
                      onPress={() => setMethodId(m.id)}
                      style={[
                        styles.methodRow,
                        mi > 0 && styles.methodDivider,
                        active && styles.methodRowActive,
                      ]}
                    >
                      <View
                        style={[styles.methodIcon, active && styles.methodIconActive]}
                      >
                        <Ionicons
                          name={m.icon}
                          size={18}
                          color={active ? Colors.surfaceWhite : Colors.primary}
                        />
                      </View>
                      <View style={styles.methodInfo}>
                        <Text
                          style={[
                            styles.methodLabel,
                            active && styles.methodLabelActive,
                          ]}
                        >
                          {m.label}
                        </Text>
                        <Text style={styles.methodDesc}>{m.desc}</Text>
                      </View>
                      <View
                        style={[styles.radio, active && styles.radioActive]}
                      >
                        {active ? <View style={styles.radioDot} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
          {selected ? (
            <View style={styles.noteCard}>
              <Ionicons name="information-circle-outline" size={18} color={Colors.primary} />
              <Text style={styles.noteText}>
                Mode demo — pilih {selected.label} lalu tekan tombol bayar untuk
                mensimulasikan pembayaran.
              </Text>
            </View>
          ) : null}
        </FadeSlideIn>
      </ScrollView>

      <View style={styles.bottomBar}>
        <MorphingLoadingButton
          state={payState}
          idleText={
            expired
              ? 'Waktu Pembayaran Habis'
              : booking.total_price === 0
                ? 'Konfirmasi Tiket (Gratis)'
                : `Bayar ${formatIDR(booking.total_price)}`
          }
          successText="Menyiapkan tiket"
          onPress={handlePay}
          disabled={!canPay}
          height={54}
        />
        {!methodId && !expired ? (
          <Text style={styles.payHint}>Pilih metode pembayaran untuk melanjutkan</Text>
        ) : null}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.backgroundLight,
    gap: 12,
    padding: 20,
  },
  notFound: {
    fontSize: FontSize.xl,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  viewDetailBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewDetailText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
  },
  scroll: {
    padding: 20,
    paddingTop: 24,
    paddingBottom: 140,
    gap: 12,
  },
  summaryCard: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
  },
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  summaryRoute: {
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    flexShrink: 1,
  },
  badge: {
    backgroundColor: Colors.successSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeWarn: {
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
  },
  badgeText: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semibold,
    color: Colors.success,
  },
  badgeTextWarn: {
    color: Colors.warning,
  },
  summarySub: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    marginTop: 2,
    marginBottom: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 5,
  },
  summaryLabel: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
  },
  summaryValue: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: Colors.borderLight,
    marginVertical: 8,
  },
  summaryTotalLabel: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  summaryTotalValue: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  groupWrap: {
    marginBottom: 4,
  },
  groupTitle: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  groupCard: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    overflow: 'hidden',
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: Spacing.md,
  },
  methodRowActive: {
    backgroundColor: Colors.primarySoft,
  },
  methodDivider: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  methodIcon: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodIconActive: {
    backgroundColor: Colors.primary,
  },
  methodInfo: {
    flex: 1,
  },
  methodLabel: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  methodLabelActive: {
    color: Colors.primary,
  },
  methodDesc: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Colors.borderCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: {
    borderColor: Colors.primary,
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.primary,
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginTop: 12,
  },
  noteText: {
    flex: 1,
    fontSize: FontSize.sm,
    color: Colors.darkNavy,
    lineHeight: 18,
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: 32,
    backgroundColor: Colors.backgroundLight,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  payHint: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 8,
  },
});
