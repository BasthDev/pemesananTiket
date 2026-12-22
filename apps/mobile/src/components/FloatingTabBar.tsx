import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import { subscribeTabBar } from '../lib/tabBarScroll';

const TAB_META: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  index: { label: 'Beranda', icon: 'boat-outline' },
  pesan: { label: 'Pesan', icon: 'ticket-outline' },
  riwayat: { label: 'Riwayat', icon: 'calendar-outline' },
  pengaturan: { label: 'Pengaturan', icon: 'settings-outline' },
};

function TabItem({
  label,
  icon,
  isFocused,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  isFocused: boolean;
  onPress: () => void;
}) {
  const progress = useSharedValue(isFocused ? 1 : 0);
  const pressScale = useSharedValue(1);

  useEffect(() => {
    progress.value = withTiming(isFocused ? 1 : 0, {
      duration: 200,
      easing: Easing.out(Easing.cubic),
    });
  }, [isFocused, progress]);

  const activeIconStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: interpolate(progress.value, [0, 1], [0.85, 1]) }],
  }));

  const inactiveIconStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [{ scale: interpolate(progress.value, [0, 1], [1, 0.85]) }],
  }));

  const labelStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    maxHeight: interpolate(progress.value, [0, 1], [0, 20]),
    marginTop: interpolate(progress.value, [0, 1], [0, 3]),
    transform: [{ translateY: interpolate(progress.value, [0, 1], [4, 0]) }],
  }));

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => {
        // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
        pressScale.value = withTiming(0.92, { duration: 90 });
      }}
      onPressOut={() => {
        // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
        pressScale.value = withTiming(1, { duration: 140, easing: Easing.out(Easing.cubic) });
      }}
      style={styles.item}
      accessibilityRole="button"
      accessibilityState={{ selected: isFocused }}
      accessibilityLabel={label}
    >
      <Animated.View style={[styles.itemInner, pressStyle]}>
        <View style={styles.iconSlot}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.iconCenter, inactiveIconStyle]}>
            <Ionicons name={icon} size={22} color={Colors.textSecondary} />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, styles.iconCenter, activeIconStyle]}>
            <Ionicons name={icon} size={22} color={Colors.primary} />
          </Animated.View>
        </View>
        <Animated.Text
          style={[styles.label, labelStyle]}
          numberOfLines={1}
          pointerEvents="none"
        >
          {label}
        </Animated.Text>
      </Animated.View>

    </Pressable>
  );
}

export default function FloatingTabBar({ state, navigateToTab, insets }: BottomTabBarProps) {
  const [barHidden, setBarHidden] = useState(false);
  const hiddenSV = useSharedValue(0);

  useEffect(() => subscribeTabBar(setBarHidden), []);
  useEffect(() => {
    hiddenSV.value = withTiming(barHidden ? 1 : 0, {
      duration: 220,
      easing: Easing.out(Easing.cubic),
    });
  }, [barHidden, hiddenSV]);

  const barAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: hiddenSV.value * 120 }],
    opacity: interpolate(hiddenSV.value, [0, 1], [1, 0]),
  }));

  return (
    <Animated.View
      style={[
        styles.bar,
        barAnimStyle,
        { bottom: Math.max(insets.bottom, 12) + 6 },
      ]}
      pointerEvents={barHidden ? 'none' : 'box-none'}
    >
      {state.routes.map((route) => {
        const meta = TAB_META[route.name];
        if (!meta) return null;
        const isFocused = state.index === state.routes.indexOf(route);
        const onPress = () => {
          if (!isFocused) navigateToTab(route.key);
        };

        return (
          <TabItem
            key={route.key}
            label={meta.label}
            icon={meta.icon}
            isFocused={isFocused}
            onPress={onPress}
          />
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    paddingVertical: 8,
    paddingHorizontal: 6,
    shadowColor: Colors.textPrimary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 8,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemInner: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: 48,
    paddingHorizontal: 4,
    borderRadius: Radius.lg,
  },
  iconSlot: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: Colors.primary,
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    overflow: 'hidden',
  },
});
