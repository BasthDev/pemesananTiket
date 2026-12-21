import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Menu } from 'react-native-paper';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, FontWeight, Radius } from '../../lib/theme';

const OPTIONS = ['Male', 'Female', 'Prefer not to say'] as const;

const LABELS: Record<string, string> = {
  Male: 'Laki-laki',
  Female: 'Perempuan',
  'Prefer not to say': 'Lainnya / Tidak disebutkan',
};

export function GenderDropdown({
  value,
  onChange,
  label = 'Jenis Kelamin',
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <View style={s.wrap}>
      <Text style={s.lbl}>{label}</Text>
      <Menu
        visible={visible}
        onDismiss={() => setVisible(false)}
        contentStyle={s.menu}
        anchor={
          <Pressable onPress={() => setVisible(true)} style={s.trig}>
            <View style={s.trigLeft}>
              <Ionicons
                name="male-female-outline"
                size={20}
                color={Colors.textSecondary}
              />
              <Text style={[s.trigTxt, !value && s.ph]}>
                {value ? LABELS[value] ?? value : 'Pilih jenis kelamin'}
              </Text>
            </View>
            <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
          </Pressable>
        }
      >
        {OPTIONS.map((opt) => (
          <Menu.Item
            key={opt}
            title={LABELS[opt] ?? opt}
            onPress={() => {
              onChange(opt);
              setVisible(false);
            }}
          />
        ))}
      </Menu>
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
  trigTxt: {
    fontSize: FontSize.xl,
    color: Colors.textPrimary,
  },
  ph: {
    color: Colors.textSecondary,
  },
  menu: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.md,
  },
});
