import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { Colors } from '../lib/theme';

export function SketchSpinner({
    size = 32,
    color = '#10b981',
}: {
    size?: number;
    color?: string;
}) {
    const rotation = useSharedValue(0);

    useEffect(() => {
        rotation.value = withRepeat(
            withTiming(360, { duration: 900, easing: Easing.linear }),
            -1,
            false
        );
    }, [rotation]);

    const animStyle = useAnimatedStyle(() => ({
        transform: [{ rotate: `${rotation.value}deg` }],
    }));

    const strokeWidth = 3;
    const r = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * r;

    return (
        <Animated.View style={[{ width: size, height: size }, animStyle]}>
            <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                <Circle
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    stroke="#e2e8f0"
                    strokeWidth={strokeWidth}
                    fill="none"
                />
                <Circle
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={`${circumference * 0.28} ${circumference}`}
                    fill="none"
                />
            </Svg>
        </Animated.View>
    );
}

// LoadingView mengisi SELURUH parent (absoluteFill) lalu center spinner
// secara horizontal & vertical — spinner selalu di titik tengah layar
// berapapun tinggi konten di sekitarnya. Pakai sebagai root early-return
// atau elemen paling luar; jangan taruh di dalam ScrollView.
export function LoadingView({
    size = 36,
    color = Colors.primary,
    backgroundColor = Colors.backgroundLight,
}: {
    size?: number;
    color?: string;
    backgroundColor?: string;
}) {
    return (
        <View style={[styles.loadingWrap, { backgroundColor }]}>
            <SketchSpinner size={size} color={color} />
        </View>
    );
}

const styles = StyleSheet.create({
    loadingWrap: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
