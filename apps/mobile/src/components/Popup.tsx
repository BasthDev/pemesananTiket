import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';

export type PopupType = 'success' | 'error' | 'info';

interface PopupItem {
  id: number;
  type: PopupType;
  title: string;
  message: string;
  durationMs: number;
}

let pushPopup: ((item: Omit<PopupItem, 'id'>) => void) | null = null;
let nextId = 1;

/** Display a floating toast notification at the top of the screen. */
export function showPopup(opts: {
  type?: PopupType;
  title?: string;
  message: string;
  durationMs?: number;
}) {
  pushPopup?.({
    type: opts.type ?? 'info',
    title: opts.title ?? '',
    message: opts.message,
    durationMs: opts.durationMs ?? 2800,
  });
}

const TYPE_STYLE: Record<PopupType, { icon: keyof typeof Ionicons.glyphMap; bg: string }> = {
  success: { icon: 'checkmark-circle', bg: Colors.success },
  error: { icon: 'alert-circle', bg: Colors.error },
  info: { icon: 'information-circle', bg: Colors.darkNavy },
};

function PopupToast({ item, onDone }: { item: PopupItem; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(-16));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();

    timer.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
        Animated.timing(translateY, { toValue: -12, duration: 200, useNativeDriver: true }),
      ]).start(() => onDone());
    }, item.durationMs);

    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tone = TYPE_STYLE[item.type];

  return (
    <Animated.View
      style={[
        styles.toast,
        {
          backgroundColor: tone.bg,
          top: Math.max(insets.top, 12) + 8,
          opacity,
          transform: [{ translateY }],
        },
      ]}
      pointerEvents="none"
    >
      <Ionicons name={tone.icon} size={22} color={Colors.surfaceWhite} />
      <View style={styles.textWrap}>
        {item.title ? <Text style={styles.title}>{item.title}</Text> : null}
        <Text style={styles.message}>{item.message}</Text>
      </View>
    </Animated.View>
  );
}

/** Toast host — mount once in root layout. */
export default function PopupHost() {
  const [items, setItems] = useState<PopupItem[]>([]);

  useEffect(() => {
    pushPopup = (item) => {
      const id = nextId++;
      setItems((prev) => [...prev.slice(-2), { ...item, id }]);
    };
    return () => {
      pushPopup = null;
    };
  }, []);

  return (
    <View style={[StyleSheet.absoluteFill, styles.host]} pointerEvents="box-none">
      {items.map((item) => (
        <PopupToast
          key={item.id}
          item={item}
          onDone={() => setItems((prev) => prev.filter((p) => p.id !== item.id))}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    zIndex: 9999,
    elevation: 9999,
  },
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: Radius.lg,
    paddingVertical: 13,
    paddingHorizontal: 16,
    shadowColor: Colors.textPrimary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 10,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
  },
  message: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.md,
    lineHeight: 18,
    marginTop: 1,
  },
});
