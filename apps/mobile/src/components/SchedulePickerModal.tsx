import React, { useEffect, useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import { formatIDR } from '../lib/trips';
import type { SailingSlot } from '../services/trip.service';

interface Props {
  visible: boolean;
  title: string;
  date: Date | null;
  schedules: SailingSlot[];
  cabinClass: string;
  minQty?: number;
  selectedId: string | null;
  onSelect: (s: SailingSlot) => void;
  onClose: () => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function isToday(d: Date | null): boolean {
  if (!d) return false;
  const n = new Date();
  return (
    d.getFullYear() === n.getFullYear() &&
    d.getMonth() === n.getMonth() &&
    d.getDate() === n.getDate()
  );
}

function departMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function nowMinutes(): number {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
}

export function scheduleUnavailable(
  s: SailingSlot,
  date: Date | null,
  cabinClass: string,
  minQty = 1,
): boolean {
  if (isToday(date) && departMinutes(s.depart) <= nowMinutes()) return true;
  const avail = s.available?.[cabinClass];
  if (avail !== undefined && avail !== null && avail < minQty) return true;
  return false;
}

export function formatScheduleDate(d: Date | null): string {
  if (!d) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export default function SchedulePickerModal({
  visible,
  title,
  date,
  schedules,
  cabinClass,
  minQty = 1,
  selectedId,
  onSelect,
  onClose,
}: Props) {
  const [mounted, setMounted] = useState(visible);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let anim: Animated.CompositeAnimation | null = null;
    if (visible) {
      const raf = requestAnimationFrame(() => {
        setMounted(true);
        progress.setValue(0);
        anim = Animated.timing(progress, {
          toValue: 1,
          duration: 240,
          useNativeDriver: true,
        });
        anim.start();
      });
      return () => {
        cancelAnimationFrame(raf);
        anim?.stop();
      };
    }
    anim = Animated.timing(progress, {
      toValue: 0,
      duration: 180,
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished) setMounted(false);
    });
    return () => anim?.stop();
  }, [visible, progress]);

  const scrimOpacity = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });
  const sheetY = progress.interpolate({ inputRange: [0, 1], outputRange: [480, 0] });

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.bg}>
        <Animated.View style={[styles.scrim, { opacity: scrimOpacity }]}>
          <Pressable style={styles.scrimFill} onPress={onClose} />
        </Animated.View>
        <Animated.View style={[styles.card, { transform: [{ translateY: sheetY }] }]}>
          <Pressable onPress={(e) => e.stopPropagation()}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>{title}</Text>
              {date ? <Text style={styles.subtitle}>{formatScheduleDate(date)}</Text> : null}
            </View>
            <Pressable onPress={onClose} hitSlop={14}>
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {schedules.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Text style={styles.emptyTitle}>Tidak ada jadwal</Text>
                <Text style={styles.emptySub}>Pilih tanggal keberangkatan lain</Text>
              </View>
            ) : schedules.every((s) => scheduleUnavailable(s, date, cabinClass, minQty)) ? (
              <View style={styles.emptyWrap}>
                <Text style={styles.emptyTitle}>Semua jadwal tidak tersedia</Text>
                <Text style={styles.emptySub}>
                  Sudah berangkat atau penuh, pilih tanggal lain
                </Text>
              </View>
            ) : (
              schedules.map((s, i) => {
                const disabled = scheduleUnavailable(s, date, cabinClass, minQty);
                const availCount = s.available?.[cabinClass];
                const totalCap = s.capacity_total?.[cabinClass];
                const departed = isToday(date) && departMinutes(s.depart) <= nowMinutes();
                const active = selectedId === s.id;
                const price = s.class_prices?.[cabinClass] || s.price;
                return (
                  <Pressable
                    key={`${s.id}-${i}`}
                    disabled={disabled}
                    onPress={() => {
                      onSelect(s);
                      onClose();
                    }}
                    style={[
                      styles.row,
                      i > 0 && styles.rowBorder,
                      active && styles.rowActive,
                      disabled && styles.rowDisabled,
                    ]}
                  >
                    <View style={styles.timeCol}>
                      <Text style={[styles.depart, disabled && styles.textDisabled]}>{s.depart}</Text>
                      <Ionicons name="arrow-down" size={10} color={Colors.textSecondary} />
                      <Text style={[styles.arrive, disabled && styles.textDisabled]}>{s.arrive}</Text>
                    </View>
                    <View style={styles.infoCol}>
                      <Text style={[styles.carrier, disabled && styles.textDisabled]} numberOfLines={1}>
                        {s.carrier}
                      </Text>
                      <Text style={styles.duration}>{s.duration}</Text>
                      {disabled ? (
                        <Text style={styles.unavail}>
                          {departed
                            ? 'Sudah berangkat'
                            : availCount !== undefined && availCount > 0
                              ? `Sisa ${availCount} kursi (kurang)`
                              : 'Penuh'}
                        </Text>
                      ) : (
                        <Text style={styles.avail}>
                          Sisa {availCount ?? '-'}
                          {totalCap ? ` / ${totalCap}` : ''} kelas {cabinClass}
                        </Text>
                      )}
                    </View>
                    <View style={styles.rightCol}>
                      <Text style={[styles.price, disabled && styles.textDisabled]}>
                        {formatIDR(price)}
                      </Text>
                      <View style={[styles.radio, active && styles.radioActive]}>
                        {active ? (
                          <Ionicons name="checkmark" size={12} color={Colors.surfaceWhite} />
                        ) : null}
                      </View>
                    </View>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bg: {
    flex: 1,
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.scrim,
  },
  scrimFill: {
    flex: 1,
  },
  card: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.surfaceWhite,
    borderTopLeftRadius: Radius.xxl,
    borderTopRightRadius: Radius.xxl,
    padding: 20,
    paddingBottom: 28,
    maxHeight: '75%',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.borderLight,
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  title: {
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  subtitle: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  list: {
    flexGrow: 0,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 16,
    gap: 4,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: FontSize.md,
    lineHeight: 18,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingRight:12,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  rowActive: {
    backgroundColor: Colors.primarySoft,
    borderRadius: Radius.md,
    // paddingHorizontal: 8,
    // marginHorizontal: -8,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  timeCol: {
    alignItems: 'center',
    minWidth: 64,
  },
  depart: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  arrive: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  infoCol: {
    flex: 1,
  },
  carrier: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  duration: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  avail: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  unavail: {
    fontSize: FontSize.xs,
    color: Colors.error,
    marginTop: 3,
    fontWeight: FontWeight.semibold,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 8,
  },
  price: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  textDisabled: {
    color: Colors.textSecondary,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: Colors.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary,
  },
});
