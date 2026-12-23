import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SketchSpinner } from './LoadingIndicator';
import { Colors } from '../lib/theme';

// Spinner pull-to-refresh custom. Native RefreshControl sengaja dibuat
// transparan (tintColor/colors) karena posisinya di tepi atas ScrollView
// ketutup gradient header (stackWrap overlap -40). Komponen ini dirender
// tepat di bawah header selama `refreshing`.
export default function RefreshOverlay({ visible }: { visible: boolean }) {
  const insets = useSafeAreaInsets();
  if (!visible) return null;
  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, { top: Math.max(insets.top, 16) + 0 }]}
    >
      <SketchSpinner size={56} color={Colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
});
