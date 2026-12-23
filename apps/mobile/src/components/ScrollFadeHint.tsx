import React from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

interface Props {
  /** 'right' = selalu tampil statis; 'left' = muncul saat user sudah scroll. */
  side?: 'left' | 'right';
  /** Scroll offset horizontal — wajib untuk side='left' (UI-thread driven). */
  scrollX?: SharedValue<number>;
}

// Petunjuk scroll horizontal: fade gradient selebar padding halaman (20px)
// di tepi slider. Sisi kanan statis; sisi kiri opacity-nya mengikuti
// scrollX via Reanimated worklet — muncul/hilang mulus di UI thread.
export default function ScrollFadeHint({ side = 'right', scrollX }: Props) {
  const animStyle = useAnimatedStyle(() => {
    if (side === 'right' || !scrollX) {
      return { opacity: 1 };
    }
    // Muncul bertahap dalam 24px pertama scroll — bukan pop 0/1.
    const o = interpolate(scrollX.value, [0, 24], [0, 1], Extrapolation.CLAMP);
    return {
      opacity: o,
      transform: [
        {
          translateX: interpolate(
            scrollX.value,
            [0, 24],
            [-10, 0],
            Extrapolation.CLAMP,
          ),
        },
      ],
    };
  });

  const isLeft = side === 'left';
  return (
    <Animated.View
      style={[styles.hint, isLeft ? styles.left : styles.right, animStyle]}
      pointerEvents="none"
    >
      <LinearGradient
        colors={
          isLeft
            ? ['#EDF0F9', 'rgba(237,240,249,0)']
            : ['rgba(237,240,249,0)', '#EDF0F9']
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  hint: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 20,
  },
  right: {
    right: 0,
  },
  left: {
    left: 0,
  },
});
