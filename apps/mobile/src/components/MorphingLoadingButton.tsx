import React, { useEffect } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';

export type MorphButtonState = 'idle' | 'loading' | 'success' | 'reset';

interface Props {
  state: MorphButtonState;
  idleText: string;
  successText?: string;
  onPress?: () => void;
  disabled?: boolean;
  height?: number;
  idleColor?: string;
  successColor?: string;
  style?: StyleProp<ViewStyle>;
}

const MORPH_EASING = Easing.bezier(0.4, 0, 0.2, 1);

export default function MorphingLoadingButton({
  state,
  idleText,
  successText = 'Selesai',
  onPress,
  disabled = false,
  height = 50,
  idleColor = Colors.primary,
  successColor = Colors.success,
  style,
}: Props) {
  const containerWidth = useSharedValue(0);
  const morphProgress = useSharedValue(0);
  const colorProgress = useSharedValue(0);
  const pressScale = useSharedValue(1);

  const idleOpacity = useSharedValue(1);
  const spinnerOpacity = useSharedValue(0);
  const successOpacity = useSharedValue(0);
  const spinDeg = useSharedValue(0);

  useEffect(() => {
    if (state === 'loading') {
      morphProgress.value = withTiming(1, { duration: 260, easing: MORPH_EASING });
      colorProgress.value = withTiming(0, { duration: 180 });

      idleOpacity.value = withTiming(0, { duration: 110 });
      successOpacity.value = withTiming(0, { duration: 110 });
      spinnerOpacity.value = withTiming(1, { duration: 180 });

      spinDeg.value = 0;
      spinDeg.value = withRepeat(
        withTiming(360, { duration: 820, easing: Easing.linear }),
        -1,
        false,
      );
    } else if (state === 'success') {
      morphProgress.value = withTiming(0, { duration: 300, easing: MORPH_EASING });
      colorProgress.value = withTiming(1, { duration: 260, easing: MORPH_EASING });

      idleOpacity.value = withTiming(0, { duration: 90 });
      spinnerOpacity.value = withTiming(0, { duration: 100 });
      successOpacity.value = withDelay(
        120,
        withTiming(1, { duration: 220, easing: MORPH_EASING }),
      );

      cancelAnimation(spinDeg);
    } else {
      // 'idle' and 'reset' share the same visuals: primary color + idle text
      morphProgress.value = withTiming(0, { duration: 260, easing: MORPH_EASING });
      colorProgress.value = withTiming(0, { duration: 220 });

      spinnerOpacity.value = withTiming(0, { duration: 110 });
      successOpacity.value = withTiming(0, { duration: 110 });
      idleOpacity.value = withTiming(1, { duration: 200 });

      cancelAnimation(spinDeg);
    }
  }, [state, morphProgress, colorProgress, idleOpacity, spinnerOpacity, successOpacity, spinDeg]);

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) {
      containerWidth.value = w;
    }
  };

  const buttonAnimatedStyle = useAnimatedStyle(() => {
    const targetWidth =
      containerWidth.value > 0
        ? interpolate(morphProgress.value, [0, 1], [containerWidth.value, height])
        : undefined;

    const borderRadius = interpolate(morphProgress.value, [0, 1], [Radius.md, height / 2]);
    const backgroundColor = interpolateColor(
      colorProgress.value,
      [0, 1],
      [idleColor, successColor],
    );

    return {
      width: targetWidth ?? '100%',
      height,
      borderRadius,
      backgroundColor,
      transform: [{ scale: pressScale.value }],
    };
  });

  const idleContentStyle = useAnimatedStyle(() => ({
    opacity: idleOpacity.value,
    transform: [{ scale: interpolate(idleOpacity.value, [0, 1], [0.92, 1]) }],
  }));

  const spinnerContentStyle = useAnimatedStyle(() => ({
    opacity: spinnerOpacity.value,
    transform: [{ rotate: `${spinDeg.value}deg` }],
  }));

  const successContentStyle = useAnimatedStyle(() => ({
    opacity: successOpacity.value,
    transform: [{ scale: interpolate(successOpacity.value, [0, 1], [0.9, 1]) }],
  }));

  const isInteractive = (state === 'idle' || state === 'reset') && !disabled;

  const handlePressIn = () => {
    if (!isInteractive) return;
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
    pressScale.value = withTiming(0.96, { duration: 100 });
  };

  const handlePressOut = () => {
    // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
    pressScale.value = withTiming(1, { duration: 110 });
  };

  return (
    <View style={[styles.wrapper, style]} onLayout={handleLayout}>
      <Pressable
        disabled={!isInteractive}
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={styles.pressable}
      >
        <Animated.View
          style={[
            styles.button,
            disabled && (state === 'idle' || state === 'reset') && styles.disabled,
            buttonAnimatedStyle,
          ]}
        >
          <Animated.View style={[styles.layer, idleContentStyle]} pointerEvents="none">
            <Text style={styles.label} numberOfLines={1}>
              {idleText}
            </Text>
          </Animated.View>

          <Animated.View style={[styles.layer, spinnerContentStyle]} pointerEvents="none">
            <View style={styles.spinnerRing} />
          </Animated.View>

          <Animated.View style={[styles.layer, successContentStyle]} pointerEvents="none">
            <Text style={styles.label} numberOfLines={1}>
              {successText}
            </Text>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    alignItems: 'center',
  },
  pressable: {
    width: '100%',
    alignItems: 'center',
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  disabled: {
    opacity: 0.5,
  },
  layer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  label: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    letterSpacing: 0.2,
  },
  spinnerRing: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2.5,
    borderColor: Colors.onAccentFill,
    borderTopColor: Colors.surfaceWhite,
  },
});
