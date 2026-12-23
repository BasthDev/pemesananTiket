import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import QRCode from 'react-native-qrcode-svg';
import { LinearGradient } from 'expo-linear-gradient';
import * as Linking from 'expo-linking';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../../lib/theme';
import { formatIDR } from '../../lib/trips';
import {
  BOOKING_STATUS_META,
  FadeSlideIn,
  HeaderBackButton,
  bookingDisplayStatus,
  isHoldExpired,
  MorphingLoadingButton,
  LoadingView,
  showPopup,
  type MorphButtonState,
} from '../../components/app-ui';
import { BookingService, type Booking } from '../../services/booking.service';
import { markBookingFormReset } from '../../lib/bookingFormReset';
import { TripService, type FerryRoute } from '../../services/trip.service';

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

const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ready, session } = useAuth();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [routes, setRoutes] = useState<FerryRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [payState, setPayState] = useState<MorphButtonState>('idle');
  const [paySuccessText, setPaySuccessText] = useState('Menyiapkan tiket');
  const [snapUrl, setSnapUrl] = useState<string | null>(null);
  const [snapReturnUrl, setSnapReturnUrl] = useState('');
  const [testQr, setTestQr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const isMountedRef = useRef(true);
  const autoNavRef = useRef(false);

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

  const finishPaid = useCallback(async (paidBooking: Booking) => {
    if (autoNavRef.current) return;
    autoNavRef.current = true;
    setPaySuccessText('Menyiapkan tiket');
    setPayState('success');
    await waitMs(950);
    if (!isMountedRef.current) return;
    showPopup({
      type: 'success',
      title: 'Pembayaran berhasil',
      message: 'E-tiket tersedia di detail pemesanan',
    });
    markBookingFormReset();
    router.replace({ pathname: '/booking/[id]', params: { id: paidBooking.id } });
  }, []);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [b, routeList] = await Promise.all([
        BookingService.checkPayment(id),
        TripService.getRoutes().catch(() => [] as FerryRoute[]),
      ]);
      setBooking(b);
      setRoutes(routeList);
      if (b.status === 'paid') void finishPaid(b);
    } catch {
      setBooking(null);
    } finally {
      setLoading(false);
    }
  }, [id, finishPaid]);

  // Cek status ringan tiap 5 detik selama layar fokus — webhook bisa
  // settle kapan saja (VA lambat, retry Midtrans), langsung arahkan
  // ke e-tiket tanpa user harus tap apa pun.
  const refreshStatus = useCallback(async () => {
    if (!id) return;
    try {
      // check-payment merekonsiliasi dengan gateway (Snap Status API)
      // lalu return booking terbaru — settle walau webhook gagal.
      const b = await BookingService.checkPayment(id);
      if (b.status === 'paid') {
        void finishPaid(b);
        return;
      }
      setBooking(b);
    } catch {
      // abaikan — coba lagi interval berikutnya
    }
  }, [id, finishPaid]);

  useFocusEffect(
    useCallback(() => {
      void load();
      const t = setInterval(() => void refreshStatus(), 5000);
      return () => clearInterval(t);
    }, [load, refreshStatus]),
  );

  const route = routes.find((r) => r.id === booking?.route_id) ?? null;
  const sailing =
    route?.schedules.find((s) => s.id === booking?.sailing_id) ?? null;
  const allSchedules = routes.flatMap((r) => r.schedules);
  const retSailing = booking?.return_sailing_id
    ? allSchedules.find((s) => s.id === booking.return_sailing_id) ?? null
    : null;
  const expired = booking ? isHoldExpired(booking, now) : false;
  // Warna badge disamakan dengan BOOKING_STATUS_META di halaman detail
  // tiket — held = kuning, expired = abu (sama seperti bookingDisplayStatus).
  const statusMeta = booking
    ? BOOKING_STATUS_META[bookingDisplayStatus(booking, now)]
    : BOOKING_STATUS_META.held;
  const canPay =
    !!booking && booking.status === 'held' && !expired && payState === 'idle';

  // Setelah Snap dibuka, webhook gateway menandai booking 'paid'.
  // Poll sampai paid / booking tidak lagi 'held' / timeout.
  const pollUntilPaid = async (bookingId: string): Promise<Booking | null> => {
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      await waitMs(2000);
      try {
        const b = await BookingService.checkPayment(bookingId);
        if (b.status === 'paid') return b;
        if (b.status !== 'held') return null;
      } catch {
        // network error — coba lagi sampai deadline
      }
    }
    return null;
  };

  const handlePay = async () => {
    if (!booking || !canPay) return;
    setPayState('loading');
    try {
      // Deep link balik ke app setelah user selesai di halaman Snap.
      // Di Expo Go → exp://..., di dev build → mobile://payment/done.
      const returnUrl = Linking.createURL('/payment/done');
      const res = await BookingService.pay(booking.id, returnUrl);
      if (!isMountedRef.current) return;
      setSnapReturnUrl(returnUrl);

      if (res.mode === 'paid' && res.booking) {
        await finishPaid(res.booking);
        return;
      }

      // Mode test (PAYMENT_PROVIDER=test, dev only): QRIS dummy ditampilkan,
      // lalu settlement disimulasikan otomatis lewat endpoint dev —
      // tetap melewati logic settle production (poin, kursi, idempotency).
      if (res.mode === 'test' && res.qr_code && res.order_id) {
        setTestQr(res.qr_code);
        setPayState('idle');
        await waitMs(1800); // beri waktu QR sempat terlihat
        if (!isMountedRef.current) return;
        try {
          await BookingService.testSettle(res.order_id);
        } catch {
          // settle gagal — polling di bawah tetap jalan sbg fallback
        }
        const paid = await pollUntilPaid(booking.id);
        if (!isMountedRef.current) return;
        setTestQr(null);
        if (paid) {
          await finishPaid(paid);
          return;
        }
        const latest = await BookingService.get(booking.id).catch(() => null);
        if (!isMountedRef.current) return;
        if (latest) setBooking(latest);
        showPopup({
          type: 'info',
          title: 'Simulasi gagal',
          message: 'Pembayaran test tidak terkonfirmasi. Coba lagi.',
        });
        return;
      }

      if (res.mode === 'redirect' && res.redirect_url) {
        // Fase "sedang diproses" dulu (pola auth) — sheet Snap baru
        // dibuka setelah tombol sempat menampilkan status memproses.
        setPaySuccessText('Sedang diproses');
        setPayState('success');
        await waitMs(900);
        if (!isMountedRef.current) return;
        // Buka Snap DI DALAM app (WebView), bukan browser eksternal.
        setSnapUrl(res.redirect_url);
        setPayState('idle');
        const paid = await pollUntilPaid(booking.id);
        if (!isMountedRef.current) return;
        if (paid) {
          setSnapUrl(null);
          await finishPaid(paid);
          return;
        }

        // Belum terkonfirmasi — refresh status booking.
        const latest = await BookingService.get(booking.id).catch(() => null);
        if (!isMountedRef.current) return;
        if (latest) setBooking(latest);
        showPopup({
          type: 'info',
          title: 'Menunggu pembayaran',
          message:
            'Pembayaran belum terkonfirmasi. Selesaikan di halaman pembayaran atau cek lagi nanti.',
        });
        return;
      }

      setPayState('idle');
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
      <LoadingView />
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
              <Text style={styles.summaryRoute} numberOfLines={2}>
                {route ? `${route.from} → ${route.to}` : booking.route_id}
              </Text>
              <View
                style={[
                  styles.badge,
                  styles.badgeFixed,
                  { backgroundColor: statusMeta.bg },
                ]}
              >
                <Text style={[styles.badgeText, { color: statusMeta.color }]}>
                  {expired
                    ? 'Waktu Habis'
                    : `Sisa Waktu: ${formatTimeLeft(booking.payment_expires_at, now)}`}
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
          <View style={styles.noteCard}>
            <Ionicons name="shield-checkmark-outline" size={18} color={Colors.primary} />
            <Text style={styles.noteText}>
              Pembayaran diproses oleh Midtrans — pilih metode apa pun di halaman
              pembayaran (QRIS, e-wallet, VA, kartu). Tiket otomatis aktif setelah
              pembayaran terkonfirmasi.
            </Text>
          </View>
        </FadeSlideIn>
      </ScrollView>

      <Modal
        visible={!!testQr}
        animationType="fade"
        onRequestClose={() => setTestQr(null)}
      >
        <View style={styles.testWrap}>
          <View style={styles.testCard}>
            <Text style={styles.testBadge}>MODE TEST — BUKAN BAYAR ASLI</Text>
            <Text style={styles.testTitle}>QRIS (payload asli)</Text>
            <Text style={styles.testAmount}>
              {booking.total_price === 0
                ? 'Gratis (poin)'
                : formatIDR(booking.total_price)}
            </Text>
            <View style={styles.qrBox}>
              {testQr ? (
                <QRCode value={testQr} size={220} color={Colors.darkNavy} />
              ) : null}
            </View>
            <Text style={styles.testHint}>
              Settlement disimulasikan otomatis oleh server dev…
            </Text>
            <Pressable
              onPress={() => setTestQr(null)}
              style={styles.testCloseBtn}
            >
              <Text style={styles.testCloseText}>Tutup</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={!!snapUrl}
        animationType="slide"
        onRequestClose={() => setSnapUrl(null)}
      >
        <View style={styles.webviewWrap}>
          <View style={styles.webviewHeader}>
            <Pressable
              onPress={() => setSnapUrl(null)}
              style={styles.webviewClose}
              hitSlop={8}
            >
              <Ionicons name="close" size={22} color={Colors.darkNavy} />
            </Pressable>
            <Text style={styles.webviewTitle}>Pembayaran</Text>
            <View style={styles.webviewClose} />
          </View>
          {snapUrl ? (
            <WebView
              source={{ uri: snapUrl }}
              style={styles.webview}
              domStorageEnabled
              javaScriptEnabled
              originWhitelist={['http://*', 'https://*']}
              onShouldStartLoadWithRequest={(req) => {
                const url = req.url;
                // URL internal WebView (about:blank, data:) → biarkan.
                if (/^(about:|data:|blob:)/i.test(url)) return true;
                // Deep link balik ke app setelah bayar → tutup WebView.
                // Polling status booking tetap berjalan di background.
                if (snapReturnUrl && url.startsWith(snapReturnUrl)) {
                  setSnapUrl(null);
                  return false;
                }
                // Scheme non-http lain (intent://, market://, dll) → buka
                // via OS (e-wallet app) atau tutup bila tidak bisa.
                if (!/^https?:\/\//i.test(url)) {
                  return false;
                }
                return true;
              }}
            />
          ) : null}
        </View>
      </Modal>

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
          successText={paySuccessText}
          onPress={handlePay}
          disabled={!canPay}
          height={54}
        />
        {!expired && booking.total_price > 0 ? (
          <Text style={styles.payHint}>
            Kamu akan memilih metode pembayaran di halaman Midtrans
          </Text>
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
    paddingTop: 64,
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
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  summaryRoute: {
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    flex: 1,
    flexShrink: 1,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radius.pill,
  },
  badgeFixed: {
    // Badge countdown tidak boleh menyusut — route yang panjang
    // wrap ke baris kedua, badge tetap utuh di kanan atas.
    flexShrink: 0,
    marginLeft: 8,
    marginTop: 2,
  },
  badgeText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    fontVariant: ['tabular-nums'],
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
    gap: 12,
    paddingVertical: 5,
  },
  summaryLabel: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    flexShrink: 0,
  },
  summaryValue: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    flex: 1,
    flexShrink: 1,
    textAlign: 'right',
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
  testWrap: {
    flex: 1,
    backgroundColor: 'rgba(10, 25, 47, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  testCard: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    padding: Spacing.xl,
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
  },
  testBadge: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semibold,
    color: Colors.warning,
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  testTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  testAmount: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
    marginTop: 4,
    marginBottom: 16,
  },
  qrBox: {
    padding: 12,
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderCard,
  },
  testHint: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 16,
  },
  testCloseBtn: {
    marginTop: 16,
    paddingHorizontal: 24,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  testCloseText: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  webviewWrap: {
    flex: 1,
    backgroundColor: Colors.backgroundLight,
  },
  webviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: 52,
    paddingBottom: Spacing.sm,
    backgroundColor: Colors.surfaceWhite,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  webviewTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  webviewClose: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webview: {
    flex: 1,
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
