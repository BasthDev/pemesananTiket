import React, { useCallback, useEffect, useState } from 'react';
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
import { formatIDR } from '../../lib/trips';
import { isLegWindowPassed } from '../../lib/checkinWindow';
import {
  BOOKING_STATUS_META,
  bookingDisplayStatus,
  ConfirmDialog,
  ETicketModal,
  FadeSlideIn,
  formatTimeLeft,
  HeaderBackButton,
  isHoldExpired,
  SectionTitle,
  showPopup,
  LoadingView,
} from '../../components/app-ui';
import {
  AdjustmentService,
  BookingService,
  prewarmPayment,
  type Booking,
  type BookingAdjustment,
} from '../../services/booking.service';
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

interface LegContentProps {
  label: string;
  dateISO: string;
  depart?: string;
  arrive?: string;
  carrier?: string;
  duration?: string;
  fromName?: string;
  toName?: string;
  isLast?: boolean;
}

function LegRow(props: LegContentProps) {
  const { isLast } = props;
  return (
    <View style={styles.legRow}>
      <View style={styles.legRail}>
        <View style={[styles.legDot, isLast && styles.legDotEnd]} />
        {!isLast ? <View style={styles.legLine} /> : null}
      </View>
      <View style={[styles.legContentWrap, isLast && styles.legContentWrapLast]}>
        <LegContent {...props} />
      </View>
    </View>
  );
}

function LegContent({
  label,
  dateISO,
  depart,
  arrive,
  carrier,
  duration,
  fromName,
  toName,
}: LegContentProps) {
  const metaParts = [carrier, duration].filter(Boolean).join(' • ');
  const routeLabel =
    fromName && toName ? `${fromName} → ${toName}` : null;
  return (
    <View style={styles.legContent}>
      <View style={styles.legHeadRow}>
        <Text style={styles.legLabel}>{label}</Text>
        <Text style={styles.legDate}>{formatDate(dateISO)}</Text>
      </View>
      <Text style={styles.legTimes}>
        {depart && arrive ? `${depart} – ${arrive}` : formatDate(dateISO)}
      </Text>
      {metaParts ? <Text style={styles.legMeta}>{metaParts}</Text> : null}
      {routeLabel ? <Text style={styles.legMeta}>{routeLabel}</Text> : null}
    </View>
  );
}

const CHANGE_TYPE_LABEL: Record<string, string> = {
  reschedule: 'Ubah jadwal',
  upgrade: 'Ubah kelas',
  refund: 'Refund',
};

const LEG_STATE_META = {
  used: { icon: 'checkmark-circle', color: Colors.success, text: 'telah digunakan' },
  expired: { icon: 'alert-circle', color: Colors.error, text: 'telah kadaluarsa' },
  active: { icon: 'time-outline', color: Colors.textSecondary, text: 'masih berlaku' },
} as const;

function formatDateTime(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function BookingDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ready, session } = useAuth();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [routes, setRoutes] = useState<FerryRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [showETicket, setShowETicket] = useState(false);
  const [openAdj, setOpenAdj] = useState<BookingAdjustment | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useHeader({
    title: 'Detail Tiket',
    subtitle: booking?.code ? `Kode ${booking.code}` : '',
    leading: <HeaderBackButton />,
  });

  useEffect(() => {
    if (ready && !session) router.replace('/auth');
  }, [ready, session]);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [b, routeList, adjRes] = await Promise.all([
        BookingService.get(id),
        TripService.getRoutes().catch(() => [] as FerryRoute[]),
        AdjustmentService.listByBooking(id).catch(() => null),
      ]);
      setBooking(b);
      setRoutes(routeList);
      setOpenAdj(
        adjRes?.adjustments.find((a) => a.status === 'awaiting_payment') ?? null,
      );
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
  useEffect(() => {
    if (!booking || booking.status !== 'held') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [booking]);

  const displayStatus = booking ? bookingDisplayStatus(booking, now) : null;
  const meta = displayStatus ? BOOKING_STATUS_META[displayStatus] : null;
  const holdExpired = booking ? isHoldExpired(booking, now) : false;

  // Status pemakaian tiket paid per leg: scanned → dipakai; window
  // aktifasi lewat & belum discan → kedaluwarsa; sisanya masih berlaku.
  const legStates = (() => {
    if (!booking || booking.status !== 'paid') return [] as const;
    const legs = [
      {
        label: 'pergi',
        scanned: !!booking.outbound_scanned_at,
        expired: isLegWindowPassed(
          booking.departure_date,
          sailing?.depart,
          now,
        ),
      },
      ...(booking.return_departure_date
        ? [
            {
              label: 'pulang',
              scanned: !!booking.return_scanned_at,
              expired: isLegWindowPassed(
                booking.return_departure_date,
                retSailing?.depart,
                now,
              ),
            },
          ]
        : []),
    ];
    return legs.map((l) => ({
      label: l.label,
      state: l.scanned
        ? ('used' as const)
        : l.expired
          ? ('expired' as const)
          : ('active' as const),
    }));
  })();
  const allLegsUsed =
    legStates.length > 0 && legStates.every((l) => l.state === 'used');
  const ticketExpired =
    legStates.length > 0 &&
    legStates.some((l) => l.state === 'expired') &&
    legStates.every((l) => l.state !== 'active');
  // Strip detail di bawah hero — sama seperti kartu riwayat, hanya leg
  // yang sudah dipakai / kedaluwarsa yang ditampilkan.
  const legInfos = legStates.filter((l) => l.state !== 'active');

  const handlePay = () => {
    if (!booking || acting) return;
    prewarmPayment(booking.id);
    router.push({ pathname: '/payment/[id]', params: { id: booking.id } });
  };

  const handleCancel = async () => {
    if (!booking || acting) return;
    setShowCancelConfirm(false);
    setActing(true);
    try {
      const updated = await BookingService.cancel(booking.id);
      setBooking(updated);
      showPopup({ type: 'info', title: 'Dibatalkan', message: 'Pemesanan telah dibatalkan.' });
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal Membatalkan',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi.',
      });
    } finally {
      setActing(false);
    }
  };

  if (!ready || !session || loading) {
    return (
      <LoadingView />
    );
  }

  if (!booking || !meta) {
    return (
      <View style={styles.center}>
        <Text style={styles.notFound}>Tiket tidak ditemukan</Text>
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
          <View style={styles.statusCard}>
            <View style={styles.statusTopRow}>
              {displayStatus === 'held' ? (
                <View style={[styles.badge, { backgroundColor: meta.bg }]}>
                  <Text style={[styles.badgeText, { color: meta.color }]}>
                    {meta.label}
                  </Text>
                </View>
              ) : null}
              <View style={styles.statusTopRight}>
                {displayStatus === 'held' ? (
                  <Text
                    style={[
                      styles.countdown,
                      holdExpired && styles.countdownExpired,
                    ]}
                  >
                    {holdExpired
                      ? 'Waktu habis'
                      : `Sisa waktu ${formatTimeLeft(booking.payment_expires_at, now)}`}
                  </Text>
                ) : null}
                {allLegsUsed ? (
                  <View style={[styles.badge, { backgroundColor: Colors.successSoft }]}>
                    <Text style={[styles.badgeText, { color: Colors.success }]}>
                      Digunakan
                    </Text>
                  </View>
                ) : null}
                {displayStatus !== 'held' ? (
                  <View style={[styles.badge, { backgroundColor: meta.bg }]}>
                    <Text style={[styles.badgeText, { color: meta.color }]}>
                      {meta.label}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
            <Text style={styles.routeTitle}>
              {route ? `${route.from} → ${route.to}` : booking.route_id}
            </Text>
            <Text style={styles.routeSub}>
              {booking.trip_type === 'roundtrip' ? 'Pulang–pergi' : 'Perjalanan sekali jalan'}
              {`  •  ${booking.code}`}
            </Text>

            <View style={styles.itinerary}>
              <LegRow
                label="Pergi"
                dateISO={booking.departure_date}
                depart={sailing?.depart}
                arrive={sailing?.arrive}
                carrier={sailing?.carrier}
                duration={sailing?.duration}
                fromName={route?.from}
                toName={route?.to}
                isLast={!booking.return_departure_date}
              />
              {booking.return_departure_date ? (
                <LegRow
                  label="Pulang"
                  dateISO={booking.return_departure_date}
                  depart={retSailing?.depart}
                  arrive={retSailing?.arrive}
                  carrier={retSailing?.carrier}
                  duration={retSailing?.duration}
                  fromName={route?.to}
                  toName={route?.from}
                  isLast
                />
              ) : null}
            </View>
          </View>
          {legInfos.length > 0 ? (
            <View style={styles.legStrip}>
              {legInfos.map((l, i) => {
                const m = LEG_STATE_META[l.state];
                return (
                  <View key={i} style={styles.legStripLine}>
                    <Ionicons name={m.icon} size={15} color={m.color} />
                    <Text style={[styles.legStripText, { color: m.color }]}>
                      E-tiket {l.label} {m.text}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}
        </FadeSlideIn>

        {openAdj ? (
          <FadeSlideIn beginY={14} delay={30}>
            <Pressable
              style={styles.adjCard}
              onPress={() =>
                router.push({
                  pathname: '/ubah-tiket',
                  params: {
                    id: booking.id,
                    mode: openAdj.type === 'upgrade' ? 'kelas' : 'jadwal',
                  },
                })
              }
            >
              <View style={styles.adjIcon}>
                <Ionicons name="time-outline" size={20} color={Colors.warning} />
              </View>
              <View style={styles.adjInfo}>
                <Text style={styles.adjTitle}>
                  {openAdj.type === 'upgrade'
                    ? 'Perubahan kelas menunggu pembayaran'
                    : 'Perubahan jadwal menunggu pembayaran'}
                </Text>
                <Text style={styles.adjSub}>
                  Bayar {formatIDR(Math.max(openAdj.difference, 0))} untuk
                  menyelesaikan perubahan
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
            </Pressable>
          </FadeSlideIn>
        ) : null}

        <FadeSlideIn beginY={14} delay={60}>
          <SectionTitle>{`Penumpang (${booking.qty})`}</SectionTitle>
          <View style={styles.card}>
            {booking.passengers.map((p, i) => (
              <View
                key={i}
                style={[styles.paxRow, i > 0 && styles.paxDivider]}
              >
                <View style={styles.paxBadge}>
                  <Text style={styles.paxBadgeText}>{i + 1}</Text>
                </View>
                <View style={styles.paxInfo}>
                  <Text style={styles.paxName}>
                    {p.title} {p.name}
                  </Text>
                  <Text style={styles.paxMeta}>
                    {p.nationality}
                    {p.passport ? `  •  Passport ${p.passport}` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </FadeSlideIn>

        <FadeSlideIn beginY={14} delay={120}>
          <SectionTitle>Detail Pemesanan</SectionTitle>
          <View style={styles.card}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Kelas</Text>
              <Text style={styles.infoValue}>{booking.class}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Tipe</Text>
              <Text style={styles.infoValue}>
                {booking.trip_type === 'roundtrip' ? 'Pulang–pergi' : 'Sekali jalan'}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Harga per tiket</Text>
              <Text style={styles.infoValue}>{formatIDR(booking.unit_price)}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Jumlah</Text>
              <Text style={styles.infoValue}>{booking.qty} penumpang</Text>
            </View>
            {booking.points_used > 0 ? (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Poin dipakai</Text>
                <Text style={styles.infoValue}>
                  {booking.points_used.toLocaleString('id-ID')} poin
                </Text>
              </View>
            ) : null}
            <View style={styles.divider} />
            <View style={styles.infoRow}>
              <Text style={styles.infoTotalLabel}>Total</Text>
              <Text style={styles.infoTotalValue}>
                {booking.total_price === 0
                  ? 'Gratis (poin)'
                  : formatIDR(booking.total_price)}
              </Text>
            </View>
          </View>
        </FadeSlideIn>

        <FadeSlideIn beginY={14} delay={180}>
          <SectionTitle>Informasi</SectionTitle>
          <View style={styles.card}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Kode booking</Text>
              <Text style={[styles.infoValue, styles.tabular]}>{booking.code}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Dibuat</Text>
              <Text style={styles.infoValue}>{formatDateTime(booking.created_at)}</Text>
            </View>
            {booking.status === 'held' ? (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Bayar sebelum</Text>
                <Text style={[styles.infoValue, styles.infoWarn]}>
                  {formatDateTime(booking.payment_expires_at)}
                </Text>
              </View>
            ) : null}
            {booking.paid_at ? (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Dibayar</Text>
                <Text style={styles.infoValue}>{formatDateTime(booking.paid_at)}</Text>
              </View>
            ) : null}
            {booking.change_count > 0 ? (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Perubahan</Text>
                <Text style={styles.infoValue}>
                  {booking.change_count}×
                  {booking.last_change_type
                    ? ` • terakhir ${CHANGE_TYPE_LABEL[booking.last_change_type] ?? booking.last_change_type}`
                    : ''}
                  {booking.last_change_at
                    ? ` • ${formatDateTime(booking.last_change_at)}`
                    : ''}
                </Text>
              </View>
            ) : null}
          </View>
        </FadeSlideIn>

        {booking.status === 'held' ? (
          <FadeSlideIn beginY={14} delay={240}>
            <View style={styles.ctaRow}>
              <Pressable
                onPress={() => setShowCancelConfirm(true)}
                style={styles.cancelBtn}
                disabled={acting}
              >
                <Text style={styles.cancelText}>Batalkan</Text>
              </Pressable>
              <Pressable
                onPress={handlePay}
                style={[
                  styles.cta,
                  styles.ctaFlex,
                  (acting || holdExpired) && styles.ctaDisabled,
                ]}
                disabled={acting || holdExpired}
              >
                {acting ? (
                  <ActivityIndicator size="small" color={Colors.surfaceWhite} />
                ) : (
                  <Text style={styles.ctaText}>
                    {holdExpired
                      ? 'Waktu Pembayaran Habis'
                      : `Bayar ${booking.total_price === 0 ? '(Gratis)' : formatIDR(booking.total_price)}`}
                  </Text>
                )}
              </Pressable>
            </View>
          </FadeSlideIn>
        ) : null}

        {booking.status === 'paid' ? (
          <FadeSlideIn beginY={14} delay={240}>
            <Pressable
              onPress={() => setShowETicket(true)}
              style={styles.eticketBtn}
            >
              <Ionicons name="ticket-outline" size={18} color={Colors.primary} />
              <Text style={styles.eticketText}>Lihat E-Tiket</Text>
            </Pressable>
          </FadeSlideIn>
        ) : null}

        {booking.status === 'paid' ? (
          <FadeSlideIn beginY={14} delay={280}>
            <SectionTitle>Ubah Tiket</SectionTitle>
            <View style={styles.card}>
              <Pressable
                style={styles.actionRow}
                onPress={() => router.push({ pathname: '/ubah-tiket', params: { id: booking.id, mode: 'jadwal' } })}
              >
                <View style={styles.actionIcon}>
                  <Ionicons name="calendar-outline" size={18} color={Colors.primary} />
                </View>
                <View style={styles.actionInfo}>
                  <Text style={styles.actionTitle}>Ubah Jadwal</Text>
                  <Text style={styles.actionSub}>Pindah tanggal/jadwal, bayar atau terima selisih harga</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
              </Pressable>
              <View style={styles.actionDivider} />
              <Pressable
                style={styles.actionRow}
                onPress={() => router.push({ pathname: '/ubah-tiket', params: { id: booking.id, mode: 'kelas' } })}
              >
                <View style={styles.actionIcon}>
                  <Ionicons name="arrow-up-circle-outline" size={18} color={Colors.primary} />
                </View>
                <View style={styles.actionInfo}>
                  <Text style={styles.actionTitle}>Ubah Kelas</Text>
                  <Text style={styles.actionSub}>Naik atau turun kelas, bayar atau terima selisih harga</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
              </Pressable>
              <View style={styles.actionDivider} />
              <Pressable
                style={styles.actionRow}
                onPress={() => router.push({ pathname: '/ubah-tiket', params: { id: booking.id, mode: 'refund' } })}
              >
                <View style={styles.actionIcon}>
                  <Ionicons name="cash-outline" size={18} color={Colors.error} />
                </View>
                <View style={styles.actionInfo}>
                  <Text style={styles.actionTitle}>Refund Tiket</Text>
                  <Text style={styles.actionSub}>Kembalikan seluruh dana ke metode pembayaran semula</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={styles.changeNote}>
              Perubahan tiket hanya bisa sebelum H-6 jam keberangkatan.
            </Text>
          </FadeSlideIn>
        ) : null}
      </ScrollView>

      <ETicketModal
        visible={showETicket}
        booking={booking}
        routeName={route ? `${route.from} → ${route.to}` : undefined}
        scheduleLabel={sailing ? `${sailing.depart} – ${sailing.arrive}` : undefined}
        operatorLabel={sailing?.carrier}
        durationLabel={sailing?.duration}
        departTime={sailing?.depart}
        returnRouteName={
          route ? `${route.to} → ${route.from}` : undefined
        }
        returnScheduleLabel={
          retSailing ? `${retSailing.depart} – ${retSailing.arrive}` : undefined
        }
        returnOperatorLabel={retSailing?.carrier}
        returnDurationLabel={retSailing?.duration}
        returnDepartTime={retSailing?.depart}
        onClose={() => setShowETicket(false)}
      />

      <ConfirmDialog
        visible={showCancelConfirm}
        title="Batalkan Tiket?"
        message="Pemesanan yang dibatalkan tidak dapat dikembalikan."
        confirmText="Ya, Batalkan"
        cancelText="Kembali"
        destructive
        onConfirm={handleCancel}
        onCancel={() => setShowCancelConfirm(false)}
      />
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
  },
  notFound: {
    fontSize: FontSize.xl,
    color: Colors.textSecondary,
  },
  scroll: {
    padding: 20,
    paddingTop: 64,
    paddingBottom: 40,
    gap: 12,
  },
  adjCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.warning,
    borderLeftWidth: 4,
    borderLeftColor: Colors.warning,
    padding: Spacing.lg,
  },
  adjIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  adjInfo: {
    flex: 1,
  },
  adjTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  adjSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  statusCard: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
    zIndex: 1,
  },
  legStrip: {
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
  legStripLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legStripText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
  statusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  statusTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    marginLeft: 'auto',
  },
  countdown: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.warning,
    fontVariant: ['tabular-nums'],
  },
  countdownExpired: {
    color: Colors.textSecondary,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  badgeText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    fontVariant: ['tabular-nums'],
  },
  routeTitle: {
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  routeSub: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  itinerary: {
    marginTop: 16,
  },
  legRow: {
    flexDirection: 'row',
  },
  legRail: {
    width: 20,
    alignItems: 'center',
  },
  legDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.primary,
    marginTop: 3,
  },
  legDotEnd: {
    backgroundColor: Colors.textSecondary,
  },
  legLine: {
    width: 2,
    flex: 1,
    backgroundColor: Colors.borderCard,
    marginVertical: 4,
  },
  legContentWrap: {
    flex: 1,
    paddingBottom: 24,
  },
  legContentWrapLast: {
    paddingBottom: 0,
  },
  legContent: {
    gap: 2,
    paddingRight: 8,
  },
  legHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  legLabel: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  legDate: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
  legTimes: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    fontVariant: ['tabular-nums'],
    marginTop: 4,
  },
  legMeta: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
  },
  paxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  paxDivider: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  paxBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paxBadgeText: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  paxInfo: {
    flex: 1,
  },
  paxName: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  paxMeta: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  infoLabel: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
  },
  infoValue: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    flexShrink: 1,
    textAlign: 'right',
    marginLeft: 12,
  },
  infoWarn: {
    color: Colors.warning,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  infoTotalLabel: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  infoTotalValue: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.borderLight,
    marginVertical: 8,
  },
  ctaRow: {
    flexDirection: 'row',
    gap: 12,
  },
  ctaFlex: {
    flex: 1,
  },
  cancelBtn: {
    height: 52,
    paddingHorizontal: 20,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    backgroundColor: Colors.surfaceWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: Colors.textPrimary,
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
  },
  cta: {
    height: 52,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaDisabled: {
    opacity: 0.6,
  },
  ctaText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
  },
  eticketBtn: {
    height: 52,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: Colors.surfaceWhite,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  eticketText: {
    color: Colors.primary,
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionInfo: {
    flex: 1,
  },
  actionTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  actionSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  actionDivider: {
    height: 1,
    backgroundColor: Colors.borderLight,
  },
  changeNote: {
    marginTop: 8,
    textAlign: 'center',
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
});
