import React, { useState } from 'react';
import {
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
  const init = value ?? minDate ?? new Date(2000, 0, 1);
  const [year, setYear] = useState(init.getFullYear());
  const [month, setMonth] = useState(init.getMonth());
  const [day, setDay] = useState(init.getDate());

  const curYear = new Date().getFullYear();
  const minYear = minDate ? minDate.getFullYear() : curYear - 90;
  const maxYear = maxDate
    ? maxDate.getFullYear()
    : minDate
      ? minYear + 2
      : curYear;
  const years = Array.from(
    { length: Math.max(1, maxYear - minYear + 1) },
    (_, i) => maxYear - i,
  );
  const maxDays = new Date(year, month + 1, 0).getDate();
  const safeDay = Math.min(day, maxDays);

  const isDayDisabled = (d: number) => {
    const dt = startOfDay(new Date(year, month, d));
    if (minDate && dt < startOfDay(minDate)) return true;
    if (maxDate && dt > startOfDay(maxDate)) return true;
    return false;
  };

  const formatted = value
    ? `${String(value.getDate()).padStart(2, '0')} ${MONTHS[value.getMonth()]} ${value.getFullYear()}`
    : placeholder;

  const openPicker = () => {
    const base = value ?? minDate ?? new Date(2000, 0, 1);
    setYear(Math.min(Math.max(base.getFullYear(), minYear), maxYear));
    setMonth(base.getMonth());
    setDay(base.getDate());
    setVisible(true);
  };

  return (
    <View style={[s.wrap, style]}>
      <Text style={s.lbl}>{label}</Text>
      <Pressable onPress={openPicker} style={s.trig}>
        <View style={s.trigLeft}>
          <Ionicons name="calendar-outline" size={20} color={Colors.textSecondary} />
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

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <Pressable style={s.bg} onPress={() => setVisible(false)}>
          <Pressable style={s.card} onPress={(e) => e.stopPropagation()}>
            <View style={s.handle} />
            <View style={s.hdr}>
              <Text style={s.ttl}>{label}</Text>
              <Pressable onPress={() => setVisible(false)} hitSlop={14}>
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </Pressable>
            </View>

            <View style={s.mBar}>
              <Pressable onPress={() => setMonth((m) => (m === 0 ? 11 : m - 1))} style={s.nav}>
                <Ionicons name="chevron-back" size={22} color={Colors.darkNavy} />
              </Pressable>
              <Text style={s.mLbl}>
                {MONTHS[month]} {year}
              </Text>
              <Pressable onPress={() => setMonth((m) => (m === 11 ? 0 : m + 1))} style={s.nav}>
                <Ionicons name="chevron-forward" size={22} color={Colors.darkNavy} />
              </Pressable>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.yRow}>
              {years.map((y) => (
                <Pressable
                  key={y}
                  onPress={() => setYear(y)}
                  style={[s.yChip, y === year && s.yAct]}
                >
                  <Text style={[s.yTxt, y === year && s.yTxtAct]}>{y}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={s.grid}>
              {Array.from({ length: maxDays }, (_, i) => i + 1).map((d) => {
                const disabled = isDayDisabled(d);
                const active = d === safeDay && !disabled;
                return (
                  <Pressable
                    key={d}
                    disabled={disabled}
                    onPress={() => setDay(d)}
                    style={[s.cell, active && s.cellAct, disabled && s.cellDis]}
                  >
                    <Text style={[s.cTxt, active && s.cTxtAct, disabled && s.cTxtDis]}>
                      {d}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={async () => {
                await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                onChange(new Date(year, month, safeDay));
                setVisible(false);
              }}
              style={s.btn}
            >
              <Text style={s.btnTxt}>Pilih Tanggal</Text>
            </Pressable>
          </Pressable>
        </Pressable>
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
  },
  ph: {
    color: Colors.textSecondary,
  },
  bg: {
    flex: 1,
    backgroundColor: Colors.scrim,
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderTopLeftRadius: Radius.xxl,
    borderTopRightRadius: Radius.xxl,
    padding: 20,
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
    alignItems: 'center',
    marginBottom: 14,
  },
  ttl: {
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  mBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  nav: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mLbl: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  yRow: {
    maxHeight: 48,
    marginBottom: 14,
  },
  yChip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surfaceMuted,
    marginRight: 8,
  },
  yAct: {
    backgroundColor: Colors.primary,
  },
  yTxt: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.textMuted,
  },
  yTxtAct: {
    color: Colors.surfaceWhite,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 16,
  },
  cell: {
    width: '14.28%',
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 23,
  },
  cellAct: {
    backgroundColor: Colors.primary,
  },
  cellDis: {
    opacity: 0.35,
  },
  cTxtDis: {
    color: Colors.textSecondary,
  },
  cTxt: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  cTxtAct: {
    color: Colors.surfaceWhite,
    fontWeight: FontWeight.semibold,
  },
  btn: {
    height: 52,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTxt: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
  },
});
