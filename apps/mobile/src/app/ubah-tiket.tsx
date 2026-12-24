import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../lib/auth';
import { useHeader } from '../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../lib/theme';
import { formatIDR } from '../lib/trips';
import { delay } from '../lib/utils';
import {
  ConfirmDialog,
  CustomDatePicker,
  FadeSlideIn,
  HeaderBackButton,
  LoadingView,
  MorphingLoadingButton,
  SectionTitle,
  showPopup,
} from '../components/app-ui';
import SchedulePickerModal from '../components/SchedulePickerModal';
import {
  AdjustmentService,
  BookingService,
  type AdjustmentResult,
  type Booking,
  type BookingAdjustment,
  type QuoteResult,
} from '../services/booking.service';
import { TripService, classesOfSchedules, type FerryRoute, type SailingSlot } from '../services/trip.service';

type Mode = 'refund' | 'jadwal' | 'kelas';

function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function UbahTiketScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode: string }>();
  const { ready, session } = useAuth();
  const changeMode: Mode = mode === 'jadwal' || mode === 'kelas' || mode === 'refund' ? mode : 'refund';

  const [booking, setBooking] = useState<Booking | null>(null);
  const [routes, setRoutes] = useState<FerryRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  // State reschedule
  const [depDate, setDepDate] = useState<Date | null>(null);
  const [depSailing, setDepSailing] = useState<SailingSlot | null>(null);
  const [retDate, setRetDate] = useState<Date | null>(null);
  const [retSailing, setRetSailing] = useState<SailingSlot | null>(null);
  const [schedPicker, setSchedPicker] = useState<'dep' | 'ret' | null>(null);

  // State upgrade
  const [newClass, setNewClass] = useState<string | null>(null);

  // Quote
  const [quote, setQuote] = useState<QuoteResult | null>(null);
  const [quoting, setQuoting] = useState(false);

  // Adjustment yang masih menunggu pembayaran selisih.
  const [pendingAdj, setPendingAdj] = useState<BookingAdjustment | null>(null);
  const [showCancelAdj, setShowCancelAdj] = useState(false);

  // Snap dibuka di WebView in-app (sama seperti halaman pembayaran utama).
  const [snapUrl, setSnapUrl] = useState<string | null>(null);
  const [snapReturnUrl, setSnapReturnUrl] = useState('');
  const snapOpenRef = useRef(false);
  const pendingPollRef = useRef<{ adjId: string; successTitle: string } | null>(null);
  const mountedRef = useRef(true);
  const [ctaSuccess, setCtaSuccess] = useState(false);

  const titles: Record<Mode, string> = {
    refund: 'Refund Tiket',
    jadwal: 'Ubah Jadwal',
    kelas: 'Ubah Kelas',
  };
  useHeader({
    title: titles[changeMode],
    subtitle: booking ? `Kode ${booking.id.slice(0, 8).toUpperCase()}` : '',
    leading: <HeaderBackButton />,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (ready && !session) router.replace('/auth');
  }, [ready, session]);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [b, routeList, adjList] = await Promise.all([
        BookingService.get(id),
        TripService.getRoutes().catch(() => [] as FerryRoute[]),
        AdjustmentService.listByBooking(id).catch(() => null),
      ]);
      setBooking(b);
      setRoutes(routeList);
      const pending = adjList?.adjustments.find((a) => a.status === 'awaiting_payment') ?? null;
      setPendingAdj(pending);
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

  useEffect(() => {
    snapOpenRef.current = !!snapUrl;
    // User menutup WebView manual → cek status adjustment sekali lagi,
    // lalu refresh banner "menunggu pembayaran" tanpa menutup halaman.
    if (snapUrl) return;
    const p = pendingPollRef.current;
    if (!p) return;
    pendingPollRef.current = null;
    void (async () => {
      const list = await AdjustmentService.listByBooking(id!).catch(() => null);
      const done = list?.adjustments.find((a) => a.id === p.adjId);
      if (done?.status === 'completed') {
        showPopup({ type: 'success', title: p.successTitle, message: 'Perubahan tiket berhasil.' });
        router.back();
        return;
      }
      if (done && (done.status === 'failed' || done.status === 'refund_required')) {
        showPopup({ type: 'error', title: 'Perubahan gagal', message: 'Selisih tidak dapat diproses — dana sudah dikembalikan otomatis.' });
        router.back();
        return;
      }
      setActing(false);
      showPopup({ type: 'info', title: 'Menunggu konfirmasi', message: 'Pembayaran masih diproses. Cek detail tiket beberapa saat lagi.' });
      void load();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapUrl]);

  const route = routes.find((r) => r.id === booking?.route_id) ?? null;
  const reverseRoute =
    route != null
      ? routes.find((r) => r.from === route.to && r.to === route.from) ?? null
      : null;
  const schedulesFor = (r: FerryRoute | null, date: Date | null): SailingSlot[] => {
    if (!r || !date) return [];
    const dow = date.getDay();
    return r.schedules.filter(
      (s) => !s.days_of_week || s.days_of_week.length === 0 || s.days_of_week.includes(dow),
    );
  };
  const depSchedules = schedulesFor(route, depDate);
  const retSchedules = schedulesFor(reverseRoute ?? route, retDate);

  const isRoundtrip = booking?.trip_type === 'roundtrip';
  const allSchedules = routes.flatMap((r) => r.schedules);
  const legSailings = [booking?.sailing_id, booking?.return_sailing_id]
    .filter(Boolean)
    .map((sid) => allSchedules.find((s) => s.id === sid))
    .filter((s): s is SailingSlot => s != null);
  // Opsi upgrade = kelas yang dijual di SEMUA leg booking ini (roundtrip:
  // irisan kedua leg — server menolak kelas yang tidak ada di salah satu).
  const upgradeClasses = (() => {
    if (legSailings.length <= 1) return classesOfSchedules(legSailings);
    const [first, ...rest] = legSailings.map((s) => new Set(classesOfSchedules([s])));
    return [...first].filter((c) => rest.every((set) => set.has(c)));
  })();

  const pollAdjustment = async (adjId: string, successTitle: string) => {
    // Polling selama WebView Snap terbuka — modal TIDAK ditutup paksa.
    // Berhenti sendiri saat settle atau saat user menutup modal manual.
    pendingPollRef.current = { adjId, successTitle };
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      if (!snapOpenRef.current) return; // user tutup manual → effect snapUrl yg handle
      const list = await AdjustmentService.listByBooking(id!).catch(() => null);
      const done = list?.adjustments.find((a) => a.id === adjId);
      if (done && (done.status === 'completed' || done.status === 'failed' || done.status === 'refund_required')) {
        pendingPollRef.current = null;
        setSnapUrl(null);
        setActing(false);
        if (done.status === 'completed') {
          showPopup({ type: 'success', title: successTitle, message: 'Perubahan tiket berhasil.' });
        } else {
          showPopup({ type: 'error', title: 'Perubahan gagal', message: 'Selisih tidak dapat diproses — dana sudah dikembalikan otomatis.' });
        }
        router.back();
        return;
      }
    }
    // Timeout ~90 dtk: biarkan WebView tetap terbuka; saat user menutup
    // manual, effect snapUrl melakukan pengecekan terakhir.
  };

  const handleResult = async (res: AdjustmentResult, successTitle: string) => {
    if (res.mode === 'redirect' && res.redirect_url) {
      // Fase "sedang diproses" dulu (pola auth/payment) — sheet Snap
      // baru dibuka setelah tombol sempat menampilkan status memproses.
      setSnapReturnUrl(Linking.createURL('/payment/done'));
      setCtaSuccess(true);
      await delay(900);
      if (!mountedRef.current) return;
      setSnapUrl(res.redirect_url);
      setCtaSuccess(false);
      setActing(false);
      void pollAdjustment(res.adjustment.id, successTitle);
      return;
    }
    if (res.mode === 'test' && res.order_id) {
      try {
        await BookingService.testSettle(res.order_id);
      } catch {
        // polling di bawah sebagai fallback
      }
      // Polling singkat sampai adjustment completed.
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 1200));
        const list = await AdjustmentService.listByBooking(id!).catch(() => null);
        const done = list?.adjustments.find((a) => a.id === res.adjustment.id);
        if (done && (done.status === 'completed' || done.status === 'failed' || done.status === 'refund_required')) {
          setActing(false);
          if (done.status === 'completed') {
            showPopup({ type: 'success', title: successTitle, message: 'Perubahan tiket berhasil.' });
            router.back();
          } else {
            showPopup({ type: 'error', title: 'Perubahan gagal', message: 'Selisih tidak dapat diproses — dana sudah dikembalikan otomatis.' });
            router.back();
          }
          return;
        }
      }
      setActing(false);
      showPopup({ type: 'info', title: 'Menunggu konfirmasi', message: 'Perubahan sedang diproses. Cek detail tiket beberapa saat lagi.' });
      router.back();
      return;
    }
    // completed / paid → sukses langsung.
    showPopup({ type: 'success', title: successTitle, message: 'Perubahan tiket berhasil.' });
    router.back();
  };

  const doCancelAdj = async () => {
    if (!pendingAdj || acting) return;
    setShowCancelAdj(false);
    setActing(true);
    try {
      await AdjustmentService.cancel(pendingAdj.id);
      setPendingAdj(null);
      showPopup({
        type: 'success',
        title: 'Perubahan dibatalkan',
        message: 'Pengajuan perubahan tiket telah dibatalkan.',
      });
      void load();
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal membatalkan',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi.',
      });
    } finally {
      setActing(false);
    }
  };

  const resumePayment = async () => {
    if (!pendingAdj || acting) return;
    setActing(true);
    setCtaSuccess(false);
    try {
      const res = await AdjustmentService.pay(
        pendingAdj.id,
        Linking.createURL('/payment/done'),
      );
      await handleResult(res, 'Perubahan tiket berhasil');
    } catch (e) {
      setActing(false);
      showPopup({
        type: 'error',
        title: 'Gagal memuat pembayaran',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi.',
      });
    }
  };

  const doQuote = async () => {
    if (!booking || quoting) return;
    setQuoting(true);
    setCtaSuccess(false);
    setQuote(null);
    try {
      let body: Record<string, unknown>;
      if (changeMode === 'refund') {
        body = { type: 'refund' };
      } else if (changeMode === 'kelas') {
        if (!newClass) {
          showPopup({ type: 'error', title: 'Pilih kelas', message: 'Pilih kelas tujuan terlebih dahulu.' });
          return;
        }
        body = { type: 'upgrade', class: newClass };
      } else {
        if (!depSailing || !depDate) {
          showPopup({ type: 'error', title: 'Jadwal belum lengkap', message: 'Pilih tanggal dan jadwal keberangkatan baru.' });
          return;
        }
        if (isRoundtrip && (!retSailing || !retDate)) {
          showPopup({ type: 'error', title: 'Jadwal pulang belum lengkap', message: 'Tiket pulang-pergi perlu jadwal pulang baru juga.' });
          return;
        }
        body = {
          type: 'reschedule',
          sailing_id: depSailing.id,
          departure_date: toDateInput(depDate),
          ...(isRoundtrip && retSailing && retDate
            ? {
                return_sailing_id: retSailing.id,
                return_departure_date: toDateInput(retDate),
              }
            : {}),
        };
      }
      const q = await AdjustmentService.quote(booking.id, body);
      setQuote(q);
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal menghitung',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi.',
      });
    } finally {
      setQuoting(false);
    }
  };

  const doSubmit = async () => {
    if (!booking || acting) return;
    setActing(true);
    setCtaSuccess(false);
    try {
      let res: AdjustmentResult;
      if (changeMode === 'refund') {
        res = await AdjustmentService.refund(booking.id);
        await handleResult(res, 'Tiket direfund');
        return;
      }
      if (changeMode === 'kelas') {
        if (!newClass) return;
        res = await AdjustmentService.upgrade(booking.id, {
          class: newClass,
          return_url: Linking.createURL('/payment/done'),
        });
        await handleResult(res, 'Kelas diubah');
        return;
      }
      if (!depSailing || !depDate) return;
      res = await AdjustmentService.reschedule(booking.id, {
        sailing_id: depSailing.id,
        departure_date: toDateInput(depDate),
        ...(isRoundtrip && retSailing && retDate
          ? {
              return_sailing_id: retSailing.id,
              return_departure_date: toDateInput(retDate),
            }
          : {}),
        return_url: Linking.createURL('/payment/done'),
      });
      await handleResult(res, 'Jadwal diubah');
    } catch (e) {
      setActing(false);
      showPopup({
        type: 'error',
        title: 'Gagal memproses',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi.',
      });
    }
  };

  if (!ready || !session || loading) {
    return <LoadingView />;
  }
  if (!booking) {
    return (
      <View style={styles.center}>
        <Text style={styles.notFound}>Tiket tidak ditemukan</Text>
      </View>
    );
  }
  if (booking.status !== 'paid') {
    return (
      <View style={styles.center}>
        <Text style={styles.notFound}>Perubahan hanya untuk tiket yang sudah lunas</Text>
      </View>
    );
  }

  const today = new Date();

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Ringkasan tiket saat ini */}
        <FadeSlideIn beginY={14}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Tiket Saat Ini</Text>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Rute</Text>
              <Text style={styles.infoValue}>{route ? `${route.from} → ${route.to}` : booking.route_id}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Tanggal</Text>
              <Text style={styles.infoValue}>{booking.departure_date}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Kelas</Text>
              <Text style={styles.infoValue}>{booking.class} • {booking.qty} penumpang</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Total dibayar</Text>
              <Text style={styles.infoValue}>{formatIDR(booking.total_price)}</Text>
            </View>
          </View>
        </FadeSlideIn>

        {/* Perubahan yang masih menunggu pembayaran selisih */}
        {pendingAdj ? (
          <FadeSlideIn beginY={14} delay={40}>
            <View style={styles.pendingCard}>
              <Ionicons name="time-outline" size={22} color={Colors.warning} />
              <View style={styles.pendingInfo}>
                <Text style={styles.pendingTitle}>Menunggu Pembayaran Selisih</Text>
                <Text style={styles.pendingSub}>
                  {pendingAdj.type === 'refund'
                    ? 'Permintaan refund sedang diproses.'
                    : `Bayar ${formatIDR(Math.max(pendingAdj.difference, 0))} untuk menyelesaikan perubahan.`}
                </Text>
              </View>
            </View>
            <View style={styles.pendingRow}>
              <Pressable
                onPress={() => setShowCancelAdj(true)}
                style={[styles.pendingGhostBtn, acting && styles.ctaDisabled]}
                disabled={acting}
              >
                {acting ? (
                  <ActivityIndicator size="small" color={Colors.textPrimary} />
                ) : (
                  <Text style={styles.pendingGhostText}>Batalkan</Text>
                )}
              </Pressable>
              {pendingAdj.difference > 0 ? (
                <Pressable
                  onPress={resumePayment}
                  style={[styles.pendingPayBtn, acting && styles.ctaDisabled]}
                  disabled={acting}
                >
                  {acting ? (
                    <ActivityIndicator size="small" color={Colors.surfaceWhite} />
                  ) : (
                    <Text style={styles.pendingPayText}>
                      {`Bayar ${formatIDR(Math.max(pendingAdj.difference, 0))}`}
                    </Text>
                  )}
                </Pressable>
              ) : null}
            </View>
          </FadeSlideIn>
        ) : null}

        {/* MODE: REFUND */}
        {!pendingAdj && changeMode === 'refund' ? (
          <FadeSlideIn beginY={14} delay={60}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Refund</Text>
              <Text style={styles.hint}>
                Dana akan dikembalikan ke metode pembayaran semula. Kursi tiket dilepas dan
                tidak dapat dibatalkan setelah refund diproses.
              </Text>
              <Pressable onPress={doQuote} style={styles.quoteBtn} disabled={quoting}>
                {quoting ? (
                  <ActivityIndicator size="small" color={Colors.primary} />
                ) : (
                  <Text style={styles.quoteBtnText}>
                    {quote ? 'Hitung Ulang' : 'Cek Dana Refund'}
                  </Text>
                )}
              </Pressable>
              {quote ? (
                <View style={styles.quoteBox}>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Total refund</Text>
                    <Text style={styles.infoValue}>{formatIDR(quote.refund_amount ?? 0)}</Text>
                  </View>
                </View>
              ) : null}
            </View>
          </FadeSlideIn>
        ) : null}

        {/* MODE: RESCHEDULE */}
        {!pendingAdj && changeMode === 'jadwal' ? (
          <>
            <FadeSlideIn beginY={14} delay={60}>
              <SectionTitle>Jadwal Baru</SectionTitle>
              <View style={styles.card}>
                <Text style={styles.fieldLabel}>Tanggal Berangkat</Text>
                <CustomDatePicker
                  value={depDate}
                  onChange={(d) => {
                    setDepDate(d);
                    setDepSailing(null);
                  }}
                  label=""
                  placeholder="Pilih tanggal berangkat"
                  minDate={today}
                />
                <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Jadwal Kapal</Text>
                <Pressable style={styles.pickerBtn} onPress={() => setSchedPicker('dep')}>
                  <Text style={depSailing ? styles.pickerValue : styles.pickerPlaceholder}>
                    {depSailing
                      ? `${depSailing.depart} – ${depSailing.arrive} • ${depSailing.carrier}`
                      : 'Pilih jadwal keberangkatan'}
                  </Text>
                  <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
                </Pressable>
              </View>
            </FadeSlideIn>

            {isRoundtrip ? (
              <FadeSlideIn beginY={14} delay={120}>
                <SectionTitle>Jadwal Pulang</SectionTitle>
                <View style={styles.card}>
                  <Text style={styles.fieldLabel}>Tanggal Pulang</Text>
                  <CustomDatePicker
                    value={retDate}
                    onChange={(d) => {
                      setRetDate(d);
                      setRetSailing(null);
                    }}
                    label=""
                    placeholder="Pilih tanggal pulang"
                    minDate={depDate ?? today}
                  />
                  <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Jadwal Kapal Pulang</Text>
                  <Pressable style={styles.pickerBtn} onPress={() => setSchedPicker('ret')}>
                    <Text style={retSailing ? styles.pickerValue : styles.pickerPlaceholder}>
                      {retSailing
                        ? `${retSailing.depart} – ${retSailing.arrive} • ${retSailing.carrier}`
                        : 'Pilih jadwal kepulangan'}
                    </Text>
                    <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
                  </Pressable>
                </View>
              </FadeSlideIn>
            ) : null}
          </>
        ) : null}

        {/* MODE: KELAS */}
        {!pendingAdj && changeMode === 'kelas' ? (
          <FadeSlideIn beginY={14} delay={60}>
            <SectionTitle>Pilih Kelas Baru</SectionTitle>
            <View style={styles.card}>
              {upgradeClasses.map((c) => {
                const price = legSailings.reduce((sum, s) => sum + (s.class_prices?.[c] || s.price), 0);
                const selected = newClass === c;
                const isCurrent = booking.class === c;
                return (
                  <Pressable
                    key={c}
                    onPress={() => {
                      // Kelas saat ini boleh dipilih balik → reset form.
                      setNewClass(isCurrent ? null : c);
                      setQuote(null);
                    }}
                    style={[styles.classRow, selected && styles.classRowActive]}
                  >
                    <View
                      style={[
                        styles.radio,
                        selected && styles.radioActive,
                      ]}
                    >
                      {selected ? <View style={styles.radioDot} /> : null}
                    </View>
                    <View style={styles.classInfo}>
                      <Text style={[styles.className, isCurrent && styles.classNameMuted]}>{c}</Text>
                      {isCurrent ? <Text style={styles.classCurrent}>Kelas saat ini</Text> : null}
                    </View>
                    <Text style={styles.classPrice}>
                      {price !== undefined ? formatIDR(price * booking.qty) : '-'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </FadeSlideIn>
        ) : null}

        {/* Quote summary + CTA */}
        {!pendingAdj && quote ? (
          <FadeSlideIn beginY={14} delay={180}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Ringkasan Perubahan</Text>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Total baru</Text>
                <Text style={styles.infoValue}>{formatIDR(quote.new_total_price)}</Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>
                  {quote.difference > 0 ? 'Bayar selisih' : quote.difference < 0 ? 'Refund selisih' : 'Selisih'}
                </Text>
                <Text
                  style={[
                    styles.infoValue,
                    quote.difference > 0 && { color: Colors.primary },
                    quote.difference < 0 && { color: Colors.success },
                  ]}
                >
                  {quote.difference === 0
                    ? 'Rp0'
                    : `${quote.difference > 0 ? '+' : '-'}${formatIDR(Math.abs(quote.difference))}`}
                </Text>
              </View>
              {changeMode === 'refund' ? (
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Total refund</Text>
                  <Text style={[styles.infoValue, { color: Colors.success }]}>
                    {formatIDR(quote.refund_amount ?? 0)}
                  </Text>
                </View>
              ) : null}
            </View>
          </FadeSlideIn>
        ) : null}

        {!pendingAdj ? (
        <FadeSlideIn beginY={14} delay={240}>
          <View style={styles.ctaCol}>
            {quote ? (
              <Pressable
                onPress={() => router.back()}
                style={styles.secondaryBtn}
                disabled={acting || quoting}
              >
                <Text style={styles.secondaryBtnText}>Batal</Text>
              </Pressable>
            ) : null}
            <MorphingLoadingButton
              state={ctaSuccess ? 'success' : acting || quoting ? 'loading' : 'idle'}
              idleText={
                !quote
                  ? 'Cek Biaya'
                  : changeMode === 'refund'
                    ? 'Ya, Refund Tiket'
                    : quote.difference > 0
                      ? `Lanjut Bayar ${formatIDR(quote.difference)}`
                      : 'Konfirmasi Perubahan'
              }
              successText={ctaSuccess ? 'Sedang diproses' : 'Berhasil'}
              onPress={quote ? doSubmit : doQuote}
              disabled={acting}
              height={52}
            />
          </View>
          <Text style={styles.note}>
            Perubahan tiket hanya bisa dilakukan sebelum H-6 jam keberangkatan.
          </Text>
        </FadeSlideIn>
        ) : null}
      </ScrollView>

      <SchedulePickerModal
        visible={schedPicker === 'dep'}
        title="Pilih Jadwal Keberangkatan Baru"
        date={depDate}
        schedules={depSchedules}
        cabinClass={booking.class}
        minQty={booking.qty}
        selectedId={depSailing?.id ?? null}
        onSelect={(s) => {
          setDepSailing(s);
          setQuote(null);
        }}
        onClose={() => setSchedPicker(null)}
      />
      <SchedulePickerModal
        visible={schedPicker === 'ret'}
        title="Pilih Jadwal Kepulangan Baru"
        date={retDate}
        schedules={retSchedules}
        cabinClass={booking.class}
        minQty={booking.qty}
        selectedId={retSailing?.id ?? null}
        onSelect={(s) => {
          setRetSailing(s);
          setQuote(null);
        }}
        onClose={() => setSchedPicker(null)}
      />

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
                if (/^(about:|data:|blob:)/i.test(url)) return true;
                if (snapReturnUrl && url.startsWith(snapReturnUrl)) {
                  setSnapUrl(null);
                  return false;
                }
                if (!/^https?:\/\//i.test(url)) {
                  return false;
                }
                return true;
              }}
            />
          ) : null}
        </View>
      </Modal>

      <ConfirmDialog
        visible={showCancelAdj}
        title="Batalkan Perubahan?"
        message="Pengajuan perubahan tiket akan dibatalkan dan kamu bisa mengajukan perubahan baru."
        confirmText="Ya, Batalkan"
        cancelText="Kembali"
        destructive
        onConfirm={doCancelAdj}
        onCancel={() => setShowCancelAdj(false)}
      />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.backgroundLight,
  },
  notFound: { fontSize: FontSize.xl, color: Colors.textSecondary },
  scroll: { padding: 20, paddingTop: 64, paddingBottom: 48, gap: 12 },
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
  },
  cardTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 8,
  },
  hint: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginBottom: 12,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  infoLabel: { fontSize: FontSize.md, color: Colors.textSecondary },
  infoValue: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    flexShrink: 1,
    textAlign: 'right',
    marginLeft: 12,
  },
  divider: { height: 1, backgroundColor: Colors.borderLight, marginVertical: 8 },
  fieldLabel: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 6,
  },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: Colors.borderCard,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: Colors.surfaceWhite,
  },
  pickerValue: { fontSize: FontSize.md, fontWeight: FontWeight.semibold, color: Colors.darkNavy, flex: 1 },
  pickerPlaceholder: { fontSize: FontSize.md, color: Colors.textSecondary, flex: 1 },
  classRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  classRowActive: { backgroundColor: Colors.primarySoft, borderRadius: Radius.md },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Colors.borderCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: { borderColor: Colors.primary },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.primary,
  },
  classInfo: { flex: 1 },
  className: { fontSize: FontSize.lg, fontWeight: FontWeight.semibold, color: Colors.darkNavy },
  classNameMuted: { color: Colors.textSecondary },
  classCurrent: { fontSize: FontSize.sm, color: Colors.textSecondary, marginTop: 2 },
  classPrice: { fontSize: FontSize.md, fontWeight: FontWeight.semibold, color: Colors.darkNavy, marginRight: 8 },
  quoteBtn: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: Colors.primary,
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  quoteBtnText: { color: Colors.primary, fontSize: FontSize.md, fontWeight: FontWeight.semibold },
  quoteBox: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    paddingTop: 4,
  },
  ctaCol: { gap: 10 },
  secondaryBtn: {
    height: 52,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    backgroundColor: Colors.surfaceWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: Colors.textPrimary,
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
  },
  ctaDisabled: { opacity: 0.6 },
  note: {
    marginTop: 12,
    textAlign: 'center',
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
  pendingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
  },
  pendingInfo: { flex: 1 },
  pendingTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  pendingSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  pendingRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
  },
  pendingGhostBtn: {
    height: 52,
    paddingHorizontal: 20,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    backgroundColor: Colors.surfaceWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingGhostText: {
    color: Colors.textPrimary,
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
  },
  pendingPayBtn: {
    flex: 1,
    height: 52,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingPayText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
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
});
