import React, { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Colors, FontSize, FontWeight, Radius } from '../../lib/theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTHS_FULL = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];
const WEEKDAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export interface CustomDatePickerProps {
  value: Date | null;
  onChange: (d: Date) => void;
  label?: string;
  placeholder?: string;
  minDate?: Date | null;
  maxDate?: Date | null;
  onClear?: () => void;
  style?: StyleProp<ViewStyle>;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function CustomDatePicker({
  value,
  onChange,
  label = 'Tanggal Lahir',
  placeholder = 'Pilih tanggal lahir',
  minDate = null,
  maxDate = null,
  onClear,
  style,
}: CustomDatePickerProps) {
  const [visible, setVisible] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));

  const init = value ?? minDate ?? new Date(2000, 0, 1);
  const [year, setYear] = useState(init.getFullYear());
  const [month, setMonth] = useState(init.getMonth());
  const [day, setDay] = useState(init.getDate());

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
  const sheetY = progress.interpolate({ inputRange: [0, 1], outputRange: [560, 0] });

  const today = useMemo(() => startOfDay(new Date()), []);
  const curYear = today.getFullYear();
  const minYear = minDate ? minDate.getFullYear() : curYear - 90;
  const maxYear = maxDate
    ? maxDate.getFullYear()
    : minDate
      ? minYear + 2
      : curYear;
  const years = useMemo(
    () =>
      Array.from(
        { length: Math.max(1, maxYear - minYear + 1) },
        (_, i) => maxYear - i,
      ),
    [minYear, maxYear],
  );

  const maxDays = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();
  const safeDay = Math.min(day, maxDays);

  const isDayDisabled = (d: number) => {
    const dt = startOfDay(new Date(year, month, d));
    if (minDate && dt < startOfDay(minDate)) return true;
    if (maxDate && dt > startOfDay(maxDate)) return true;
    return false;
  };

  const isToday = (d: number) =>
    year === today.getFullYear() &&
    month === today.getMonth() &&
    d === today.getDate();

  const canPrevMonth = year > minYear || month > 0;
  const canNextMonth = year < maxYear || month < 11;

  const goPrevMonth = () => {
    if (!canPrevMonth) return;
    if (month === 0) {
      setMonth(11);
      setYear((y) => Math.max(minYear, y - 1));
    } else {
      setMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (!canNextMonth) return;
    if (month === 11) {
      setMonth(0);
      setYear((y) => Math.min(maxYear, y + 1));
    } else {
      setMonth((m) => m + 1);
    }
  };

  const selectedDisabled = isDayDisabled(safeDay);

  const formatted = value
    ? `${String(value.getDate()).padStart(2, '0')} ${MONTHS[value.getMonth()]} ${value.getFullYear()}`
    : placeholder;

  const previewText = `${safeDay} ${MONTHS_FULL[month]} ${year}`;

  const openPicker = () => {
    const base = value ?? minDate ?? new Date(2000, 0, 1);
    setYear(Math.min(Math.max(base.getFullYear(), minYear), maxYear));
    setMonth(base.getMonth());
    setDay(base.getDate());
    setVisible(true);
  };

  const closePicker = () => setVisible(false);

  const calendarCells = useMemo(() => {
    const blanks = Array.from({ length: firstWeekday }, (_, i) => ({
      key: `b-${i}`,
      day: null as number | null,
    }));
    const days = Array.from({ length: maxDays }, (_, i) => ({
      key: `d-${i + 1}`,
      day: i + 1,
    }));
    const combined = [...blanks, ...days];
    const trailingCount = Math.max(0, 42 - combined.length);
    const trailing = Array.from({ length: trailingCount }, (_, i) => ({
      key: `t-${i}`,
      day: null as number | null,
    }));
    return [...combined, ...trailing];
  }, [firstWeekday, maxDays]);

  return (
    <View style={[s.wrap, style]}>
      <Text style={s.lbl}>{label}</Text>
      <Pressable onPress={openPicker} style={s.trig}>
        <View style={s.trigLeft}>
          <Ionicons
            name="calendar-outline"
            size={20}
            color={value ? Colors.primary : Colors.textSecondary}
          />
          <Text style={[s.trigTxt, !value && s.ph]}>{formatted}</Text>
        </View>
        <View style={s.trigRight}>
          {onClear && value ? (
            <Pressable
              onPress={(e) => {
                e.stopPropagation();
                onClear();
              }}
              hitSlop={8}
              style={s.clearBtn}
            >
              <Ionicons name="close-circle" size={20} color={Colors.textSecondary} />
            </Pressable>
          ) : null}
          <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
        </View>
      </Pressable>

      <Modal
        visible={mounted}
        transparent
        animationType="none"
        onRequestClose={closePicker}
        statusBarTranslucent
      >
        <View style={s.bg}>
          <Animated.View style={[s.scrim, { opacity: scrimOpacity }]}>
            <Pressable style={s.scrimFill} onPress={closePicker} />
          </Animated.View>

          <Animated.View style={[s.card, { transform: [{ translateY: sheetY }] }]}>
            <Pressable onPress={(e) => e.stopPropagation()}>
              <View style={s.handle} />

              <View style={s.hdr}>
                <View>
                  <Text style={s.ttl}>{label}</Text>
                  <Text style={s.previewSub}>{previewText}</Text>
                </View>
                <Pressable onPress={closePicker} hitSlop={14} style={s.closeBtn}>
                  <Ionicons name="close" size={20} color={Colors.textSecondary} />
                </Pressable>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.yRowContent}
                style={s.yRow}
              >
                {years.map((y) => {
                  const active = y === year;
                  return (
                    <Pressable
                      key={y}
                      onPress={() => setYear(y)}
                      style={[s.yChip, active && s.yAct]}
                    >
                      <Text style={[s.yTxt, active && s.yTxtAct]}>{y}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={s.mBar}>
                <Pressable
                  onPress={goPrevMonth}
                  disabled={!canPrevMonth}
                  style={[s.nav, !canPrevMonth && s.navDis]}
                >
                  <Ionicons name="chevron-back" size={18} color={Colors.darkNavy} />
                </Pressable>
                <Text style={s.mLbl}>
                  {MONTHS_FULL[month]} {year}
                </Text>
                <Pressable
                  onPress={goNextMonth}
                  disabled={!canNextMonth}
                  style={[s.nav, !canNextMonth && s.navDis]}
                >
                  <Ionicons name="chevron-forward" size={18} color={Colors.darkNavy} />
                </Pressable>
              </View>

              <View style={s.weekRow}>
                {WEEKDAYS.map((w) => (
                  <Text key={w} style={s.weekLabel}>
                    {w}
                  </Text>
                ))}
              </View>

              <View style={s.grid}>
                {calendarCells.map((cell) => {
                  if (cell.day === null) {
                    return <View key={cell.key} style={s.cellSlot} />;
                  }
                  const d = cell.day;
                  const disabled = isDayDisabled(d);
                  const active = d === safeDay && !disabled;
                  const todayMark = isToday(d) && !active;
                  return (
                    <View key={cell.key} style={s.cellSlot}>
                      <Pressable
                        disabled={disabled}
                        onPress={() => setDay(d)}
                        style={[
                          s.cell,
                          todayMark && s.cellToday,
                          active && s.cellAct,
                          disabled && s.cellDis,
                        ]}
                      >
                        <Text
                          style={[
                            s.cTxt,
                            todayMark && s.cTxtToday,
                            active && s.cTxtAct,
                            disabled && s.cTxtDis,
                          ]}
                        >
                          {d}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>

              <Pressable
                disabled={selectedDisabled}
                onPress={async () => {
                  await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                  onChange(new Date(year, month, safeDay));
                  closePicker();
                }}
                style={[s.btn, selectedDisabled && s.btnDis]}
              >
                <Text style={s.btnTxt}>Pilih Tanggal</Text>
              </Pressable>
            </Pressable>
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    marginBottom: 4,
  },
  lbl: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.textMuted,
    marginBottom: 6,
  },
  trig: {
    height: 52,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    backgroundColor: Colors.surfaceWhite,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  trigLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  trigRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  clearBtn: {
    padding: 2,
  },
  trigTxt: {
    fontSize: FontSize.xl,
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  ph: {
    color: Colors.textSecondary,
  },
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
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.borderLight,
    marginBottom: 14,
  },
  hdr: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  ttl: {
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  previewSub: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yRow: {
    maxHeight: 38,
    marginBottom: 14,
  },
  yRowContent: {
    gap: 8,
  },
  yChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    backgroundColor: Colors.surfaceWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yAct: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primary,
  },
  yTxt: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
    color: Colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  yTxtAct: {
    color: Colors.primary,
    fontWeight: FontWeight.semibold,
  },
  mBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceMuted,
  },
  nav: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navDis: {
    opacity: 0.35,
  },
  mLbl: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    fontVariant: ['tabular-nums'],
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekLabel: {
    width: '14.28%',
    textAlign: 'center',
    fontSize: FontSize.xs,
    fontWeight: FontWeight.medium,
    color: Colors.textSecondary,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 18,
  },
  cellSlot: {
    width: '14.28%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cell: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellToday: {
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  cellAct: {
    backgroundColor: Colors.primary,
  },
  cellDis: {
    opacity: 0.3,
  },
  cTxt: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.medium,
    color: Colors.darkNavy,
    fontVariant: ['tabular-nums'],
  },
  cTxtToday: {
    color: Colors.primary,
    fontWeight: FontWeight.semibold,
  },
  cTxtAct: {
    color: Colors.surfaceWhite,
    fontWeight: FontWeight.semibold,
  },
  cTxtDis: {
    color: Colors.textSecondary,
  },
  btn: {
    height: 50,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDis: {
    opacity: 0.45,
  },
  btnTxt: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
  },
});
