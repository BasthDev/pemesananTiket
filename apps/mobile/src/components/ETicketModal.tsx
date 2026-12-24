import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import QRCode from 'react-native-qrcode-svg';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../lib/theme';
import { formatIDR } from '../lib/trips';
import { isLegWindowPassed } from '../lib/checkinWindow';
import FadeSlideIn from './FadeSlideIn';
import type { Booking } from '../services/booking.service';

interface Props {
  visible: boolean;
  booking: Booking | null;
  routeName?: string;
  scheduleLabel?: string;
  operatorLabel?: string;
  durationLabel?: string;
  departTime?: string;
  returnRouteName?: string;
  returnScheduleLabel?: string;
  returnOperatorLabel?: string;
  returnDurationLabel?: string;
  returnDepartTime?: string;
  onClose: () => void;
}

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

interface LegTicketProps {
  legLabel: string;
  qrValue: string;
  code: string;
  scannedAt?: string | null;
  routeName?: string;
  fallbackRouteId: string;
  dateISO: string;
  departTime?: string;
  scheduleLabel?: string;
  operatorLabel?: string;
  durationLabel?: string;
  booking: Booking;
  showTotal: boolean;
}

function LegTicket({
  legLabel,
  qrValue,
  code,
  scannedAt,
  routeName,
  fallbackRouteId,
  dateISO,
  departTime,
  scheduleLabel,
  operatorLabel,
  durationLabel,
  booking,
  showTotal,
}: LegTicketProps) {
  const expired =
    booking.status === 'paid' &&
    !scannedAt &&
    isLegWindowPassed(dateISO, departTime);
  return (
    <View style={styles.ticket}>
      <View style={styles.legBadgeRow}>
        <View style={styles.legBadge}>
          <Ionicons name="boat" size={12} color={Colors.surfaceWhite} />
          <Text style={styles.legBadgeText}>{legLabel}</Text>
        </View>
      </View>

      {scannedAt ? (
        <View style={styles.usedBanner}>
          <Ionicons name="checkmark-circle" size={18} color={Colors.surfaceWhite} />
          <View>
            <Text style={styles.usedBannerTitle}>DIGUNAKAN</Text>
            <Text style={styles.usedBannerSub}>
              Tiket ini sudah diaktifkan saat check-in
            </Text>
          </View>
        </View>
      ) : expired ? (
        <View style={styles.expiredBanner}>
          <Ionicons name="alert-circle" size={18} color={Colors.surfaceWhite} />
          <View>
            <Text style={styles.expiredBannerTitle}>KADALUARSA</Text>
            <Text style={styles.expiredBannerSub}>
              Masa aktifasi telah lewat — tiket tidak dapat dipakai
            </Text>
          </View>
        </View>
      ) : null}

      <View style={[styles.qrWrap, (scannedAt || expired) && styles.qrWrapFaded]}>
        <QRCode
          value={qrValue}
          size={200}
          color={Colors.darkNavy}
          backgroundColor={Colors.surfaceWhite}
        />
      </View>

      <Text style={styles.scanHint}>
        Tunjukkan QR code ini saat check-in di pelabuhan
      </Text>

      <View style={styles.dividerRow}>
        <View style={styles.notch} />
        <View style={styles.dashRow}>
          {DASHES.map((_, i) => (
            <View key={i} style={styles.dash} />
          ))}
        </View>
        <View style={[styles.notch, styles.notchRight]} />
      </View>

      <View style={styles.codeRow}>
        <Text style={styles.codeLabel}>Kode Booking</Text>
        <Text style={styles.codeValue}>{code}</Text>
      </View>

      <View style={styles.infoBlock}>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Rute</Text>
          <Text style={styles.infoValue}>{routeName ?? fallbackRouteId}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Tanggal</Text>
          <Text style={styles.infoValue}>{formatDate(dateISO)}</Text>
        </View>
        {scheduleLabel ? (
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Jadwal</Text>
            <Text style={styles.infoValue}>{scheduleLabel}</Text>
          </View>
        ) : null}
        {operatorLabel ? (
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Operator</Text>
            <Text style={styles.infoValue}>{operatorLabel}</Text>
          </View>
        ) : null}
        {durationLabel ? (
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Estimasi</Text>
            <Text style={styles.infoValue}>{durationLabel}</Text>
          </View>
        ) : null}
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Kelas</Text>
          <Text style={styles.infoValue}>{booking.class}</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Penumpang</Text>
          <Text style={styles.infoValue}>{booking.qty} orang</Text>
        </View>
        {showTotal ? (
          <View style={styles.infoRow}>
            <Text style={styles.infoLabel}>Total</Text>
            <Text style={styles.infoValue}>
              {booking.total_price === 0
                ? 'Gratis (poin)'
                : formatIDR(booking.total_price)}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.paxBlock}>
        <Text style={styles.paxTitle}>Penumpang</Text>
        {booking.passengers.map((p, i) => (
          <Text key={i} style={styles.paxName}>
            {i + 1}. {p.title} {p.name}
          </Text>
        ))}
      </View>
    </View>
  );
}

export default function ETicketModal({
  visible,
  booking,
  routeName,
  scheduleLabel,
  operatorLabel,
  durationLabel,
  departTime,
  returnRouteName,
  returnScheduleLabel,
  returnOperatorLabel,
  returnDurationLabel,
  returnDepartTime,
  onClose,
}: Props) {
  if (!booking) return null;

  const code = booking.code || booking.id.slice(0, 8).toUpperCase();
  const isRoundtrip =
    booking.trip_type === 'roundtrip' && !!booking.return_departure_date;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
        <View style={styles.topBar}>
          <View style={styles.brand}>
            <Ionicons name="boat" size={16} color={Colors.surfaceWhite} />
            <Text style={styles.brandText}>E-Tiket NYX</Text>
          </View>
          <Pressable onPress={onClose} hitSlop={8} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color={Colors.darkNavy} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          {isRoundtrip ? (
            <>
              {/* Tiket Pergi — discan di pelabuhan keberangkatan */}
              <FadeSlideIn beginY={16}>
                <LegTicket
                  legLabel="Tiket Pergi"
                  qrValue={`${code}-OUT`}
                  code={`${code}-OUT`}
                  scannedAt={booking.outbound_scanned_at}
                  routeName={routeName}
                  fallbackRouteId={booking.route_id}
                  dateISO={booking.departure_date}
                  departTime={departTime}
                  scheduleLabel={scheduleLabel}
                  operatorLabel={operatorLabel}
                  durationLabel={durationLabel}
                  booking={booking}
                  showTotal
                />
              </FadeSlideIn>

              {/* Tiket Pulang — discan di pelabuhan keberangkatan pulang */}
              <FadeSlideIn beginY={16} delay={120}>
                <View style={styles.returnWrap}>
                  <LegTicket
                    legLabel="Tiket Pulang"
                    qrValue={`${code}-RET`}
                    code={`${code}-RET`}
                    scannedAt={booking.return_scanned_at}
                    routeName={returnRouteName}
                    fallbackRouteId={booking.route_id}
                    dateISO={booking.return_departure_date ?? booking.departure_date}
                    departTime={returnDepartTime}
                    scheduleLabel={returnScheduleLabel}
                    operatorLabel={returnOperatorLabel}
                    durationLabel={returnDurationLabel}
                    booking={booking}
                    showTotal={false}
                  />
                </View>
              </FadeSlideIn>
            </>
          ) : (
            <FadeSlideIn beginY={16}>
              <LegTicket
                legLabel="Tiket Pergi"
                qrValue={`${code}-OUT`}
                code={`${code}-OUT`}
                scannedAt={booking.outbound_scanned_at}
                routeName={routeName}
                fallbackRouteId={booking.route_id}
                dateISO={booking.departure_date}
                departTime={departTime}
                scheduleLabel={scheduleLabel}
                operatorLabel={operatorLabel}
                durationLabel={durationLabel}
                booking={booking}
                showTotal
              />
            </FadeSlideIn>
          )}
        </ScrollView>

        <View style={styles.bottomBar}>
          <Pressable onPress={onClose} style={styles.doneBtn}>
            <Text style={styles.doneText}>Tutup</Text>
          </Pressable>
        </View>
      </LinearGradient>
    </Modal>
  );
}

const DASHES = Array.from({ length: 26 });

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingTop: 56,
    paddingBottom: Spacing.md,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  brandText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    padding: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    gap: Spacing.lg,
  },
  returnWrap: {
    marginTop: Spacing.sm,
  },
  ticket: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
  },
  legBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: Colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    marginBottom: Spacing.sm,
  },
  legBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  usedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#16A34A',
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: Spacing.md,
  },
  usedBannerTitle: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    letterSpacing: 1,
  },
  usedBannerSub: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.xs,
    marginTop: 1,
  },
  expiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.error,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: Spacing.md,
  },
  expiredBannerTitle: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    letterSpacing: 1,
  },
  expiredBannerSub: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: FontSize.xs,
    marginTop: 1,
  },
  legBadgeText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  qrWrap: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
  },
  qrWrapFaded: {
    opacity: 0.3,
  },
  scanHint: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: -Spacing.lg,
    marginBottom: Spacing.md,
  },
  notch: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.backgroundLight,
    marginLeft: -9,
    zIndex: 1,
  },
  notchRight: {
    marginLeft: 0,
    marginRight: -9,
  },
  dashRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dash: {
    flex: 1,
    height: 2,
    borderRadius: 1,
    backgroundColor: Colors.borderCard,
  },
  codeRow: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  codeLabel: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  codeValue: {
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    letterSpacing: 2,
  },
  infoBlock: {
    backgroundColor: Colors.backgroundLight,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: 6,
    marginBottom: Spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  infoLabel: {
    fontSize: FontSize.sm,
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
  paxBlock: {
    marginBottom: Spacing.xs,
  },
  paxTitle: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  paxName: {
    fontSize: FontSize.md,
    color: Colors.darkNavy,
    paddingVertical: 2,
  },
  bottomBar: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: 32,
    paddingTop: Spacing.sm,
  },
  doneBtn: {
    height: 52,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
  },
});
