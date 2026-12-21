import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import QRCode from 'react-native-qrcode-svg';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../lib/theme';
import { formatIDR } from '../lib/trips';
import FadeSlideIn from './FadeSlideIn';
import type { Booking } from '../services/booking.service';

interface Props {
  visible: boolean;
  booking: Booking | null;
  routeName?: string;
  scheduleLabel?: string;
  operatorLabel?: string;
  returnScheduleLabel?: string;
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

export default function ETicketModal({
  visible,
  booking,
  routeName,
  scheduleLabel,
  operatorLabel,
  returnScheduleLabel,
  onClose,
}: Props) {
  if (!booking) return null;

  const code = booking.id.slice(0, 8).toUpperCase();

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
          <FadeSlideIn beginY={16}>
            <View style={styles.ticket}>
              <View style={styles.qrWrap}>
                <QRCode
                  value={booking.id}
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
                  <Text style={styles.infoValue}>{routeName ?? booking.route_id}</Text>
                </View>
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Tanggal</Text>
                  <Text style={styles.infoValue}>{formatDate(booking.departure_date)}</Text>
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
                {booking.return_departure_date ? (
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Pulang</Text>
                    <Text style={styles.infoValue}>
                      {formatDate(booking.return_departure_date)}
                      {returnScheduleLabel ? ` • ${returnScheduleLabel}` : ''}
                    </Text>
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
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Total</Text>
                  <Text style={styles.infoValue}>
                    {booking.total_price === 0
                      ? 'Gratis (poin)'
                      : formatIDR(booking.total_price)}
                  </Text>
                </View>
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
          </FadeSlideIn>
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
  },
  ticket: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    padding: Spacing.lg,
  },
  qrWrap: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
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
