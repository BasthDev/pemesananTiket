import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../lib/theme';

export default function HeaderBackButton({ onPress }: { onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress ?? (() => router.back())}
      style={styles.btn}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Kembali"
    >
      <Ionicons name="chevron-back" size={24} color={Colors.surfaceWhite} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.onDarkFillStrong,
    borderWidth: 1.5,
    borderColor: Colors.onDarkBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
