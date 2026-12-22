import React, { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withSequence,
    withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Colors } from '../lib/theme';

function buildWavePath(
    width: number,
    midY: number,
    amp: number,
    height: number,
    filled = false
) {
    const doubleWidth = width * 2;
    const base = `
        M 0 ${midY}
        Q ${width * 0.25} ${midY - amp}, ${width * 0.5} ${midY}
        T ${width} ${midY}
        T ${width * 1.5} ${midY}
        T ${doubleWidth} ${midY}
    `;
    return filled ? `${base} L ${doubleWidth} ${height} L 0 ${height} Z` : base;
}

function RoundedShip({ size, color }: { size: number; color: string }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 48 48">
            <Rect
                x="18.5"
                y="10"
                width="7"
                height="8"
                rx="3.5"
                fill={color}
                opacity={0.55}
            />
            <Path
                d="M14 25 C14 19, 17 16, 22 16 L27 16 C31.5 16, 34 19.5, 34.5 25 Z"
                fill={color}
                opacity={0.85}
            />
            <Path
                d="M6.5 26.5 C6.5 24.5, 8 23.5, 10 23.5 L38 23.5 C40.5 23.5, 42 25.2, 41 27.5 C38.5 33, 33.5 35.5, 24 35.5 C13.5 35.5, 7.5 32.5, 6.5 26.5 Z"
                fill={color}
            />
            <Circle cx="19" cy="20.5" r="2" fill="#ffffff" />
            <Circle cx="25" cy="20.5" r="2" fill="#ffffff" />
            <Circle cx="30.5" cy="20.5" r="1.6" fill="#ffffff" opacity={0.9} />
            <Rect
                x="11"
                y="29"
                width="24"
                height="2.2"
                rx="1.1"
                fill="#ffffff"
                opacity={0.35}
            />
        </Svg>
    );
}

function CloudShape({ width, color = '#ffffff' }: { width: number; color?: string }) {
    const height = Math.round(width * 0.45);
    return (
        <Svg width={width} height={height} viewBox="0 0 100 45">
            <Path
                d="M18 38 C9 38, 4 32, 4 25 C4 18, 10 13, 18 14 C21 6, 30 2, 40 4 C46 5, 51 9, 54 14 C58 11, 64 10, 70 12 C77 14, 81 19, 82 24 C89 24, 95 28, 95 32 C95 36, 90 38, 82 38 Z"
                fill={color}
            />
        </Svg>
    );
}

// ---------------------------------------------------------------------------
// TIER 1: Compact minimal single wave — for buttons & small inline rows
// ---------------------------------------------------------------------------
export function InlineWaveSpinner({
    size = 24,
    color = Colors.primary,
}: {
    size?: number;
    color?: string;
}) {
    const wave = useSharedValue(0);
    const width = size;
    const height = Math.max(12, Math.round(size * 0.55));
    const doubleWidth = width * 2;
    const midY = height / 2;

    const path = useMemo(
        () => buildWavePath(width, midY, height * 0.3, height),
        [width, midY, height]
    );

    useEffect(() => {
        wave.value = withRepeat(
            withTiming(-width, { duration: 900, easing: Easing.linear }),
            -1,
            false
        );
        return () => cancelAnimation(wave);
    }, [width, wave]);

    const waveStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: wave.value }],
    }));

    return (
        <View style={[styles.inlineWaveClip, { width, height }]}>
            <Animated.View
                renderToHardwareTextureAndroid
                shouldRasterizeIOS
                style={[styles.waveLayer, { width: doubleWidth, height }, waveStyle]}
            >
                <Svg width={doubleWidth} height={height}>
                    <Path
                        d={path}
                        stroke={color}
                        strokeWidth={2.4}
                        strokeLinecap="round"
                        fill="none"
                    />
                </Svg>
            </Animated.View>
        </View>
    );
}

// ---------------------------------------------------------------------------
// TIER 2: Everyday screen/tab loader — rounded ship + calm parallax waves
// ---------------------------------------------------------------------------
export function SketchSpinner({
    size = 84,
    color = Colors.primary,
}: {
    size?: number;
    color?: string;
}) {
    const wave1 = useSharedValue(0);
    const wave2 = useSharedValue(0);
    const bob = useSharedValue(0);
    const tilt = useSharedValue(0);

    const width = size;
    const waveHeight = Math.round(size * 0.36);
    const shipSize = Math.round(size * 0.46);
    const totalHeight = shipSize + Math.round(waveHeight * 0.62);
    const doubleWidth = width * 2;
    const midY = waveHeight / 2;

    const frontPath = useMemo(
        () => buildWavePath(width, midY, waveHeight * 0.26, waveHeight),
        [width, midY, waveHeight]
    );
    const backPath = useMemo(
        () => buildWavePath(width, midY + 2, waveHeight * 0.18, waveHeight),
        [width, midY, waveHeight]
    );

    useEffect(() => {
        wave1.value = withRepeat(
            withTiming(-width, { duration: 1200, easing: Easing.linear }),
            -1,
            false
        );
        wave2.value = withRepeat(
            withTiming(-width, { duration: 1900, easing: Easing.linear }),
            -1,
            false
        );
        bob.value = withRepeat(
            withSequence(
                withTiming(-2.5, { duration: 850, easing: Easing.inOut(Easing.sin) }),
                withTiming(2.5, { duration: 850, easing: Easing.inOut(Easing.sin) })
            ),
            -1,
            false
        );
        tilt.value = withRepeat(
            withSequence(
                withTiming(-5, { duration: 950, easing: Easing.inOut(Easing.sin) }),
                withTiming(5, { duration: 950, easing: Easing.inOut(Easing.sin) })
            ),
            -1,
            false
        );

        return () => {
            cancelAnimation(wave1);
            cancelAnimation(wave2);
            cancelAnimation(bob);
            cancelAnimation(tilt);
        };
    }, [width, wave1, wave2, bob, tilt]);

    const wave1Style = useAnimatedStyle(() => ({
        transform: [{ translateX: wave1.value }],
    }));
    const wave2Style = useAnimatedStyle(() => ({
        transform: [{ translateX: wave2.value }],
    }));
    const shipStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: bob.value }, { rotate: `${tilt.value}deg` }],
    }));

    return (
        <View style={[styles.inlineContainer, { width, height: totalHeight }]}>
            <Animated.View
                renderToHardwareTextureAndroid
                shouldRasterizeIOS
                style={[
                    styles.inlineShipWrap,
                    {
                        width: shipSize,
                        height: shipSize,
                        bottom: Math.round(waveHeight * 0.34),
                    },
                    shipStyle,
                ]}
            >
                <RoundedShip size={shipSize} color={color} />
            </Animated.View>

            <View style={[styles.inlineWaveClip, { width, height: waveHeight }]}>
                <Animated.View
                    renderToHardwareTextureAndroid
                    shouldRasterizeIOS
                    style={[
                        styles.waveLayer,
                        { width: doubleWidth, height: waveHeight, opacity: 0.3 },
                        wave2Style,
                    ]}
                >
                    <Svg width={doubleWidth} height={waveHeight}>
                        <Path
                            d={backPath}
                            stroke={color}
                            strokeWidth={2.5}
                            strokeLinecap="round"
                            fill="none"
                        />
                    </Svg>
                </Animated.View>
                <Animated.View
                    renderToHardwareTextureAndroid
                    shouldRasterizeIOS
                    style={[
                        styles.waveLayer,
                        { width: doubleWidth, height: waveHeight },
                        wave1Style,
                    ]}
                >
                    <Svg width={doubleWidth} height={waveHeight}>
                        <Path
                            d={frontPath}
                            stroke={color}
                            strokeWidth={3.2}
                            strokeLinecap="round"
                            fill="none"
                        />
                    </Svg>
                </Animated.View>
            </View>
        </View>
    );
}

export function LoadingView({
    size = 84,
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

// ---------------------------------------------------------------------------
// TIER 3: Full-screen branded scene — use ONLY for splash / long tasks
// ---------------------------------------------------------------------------
export function SplashOceanScene({
    size = 96,
    color = Colors.primary,
    backgroundColor = '#E0F2FE',
    sunColor = '#FBBF24',
}: {
    size?: number;
    color?: string;
    backgroundColor?: string;
    sunColor?: string;
}) {
    const { width: screenWidth, height: screenHeight } = useWindowDimensions();

    const wave1 = useSharedValue(0);
    const wave2 = useSharedValue(0);
    const bob = useSharedValue(0);
    const tilt = useSharedValue(0);
    const sunPulse = useSharedValue(1);
    const cloud1X = useSharedValue(-120);
    const cloud2X = useSharedValue(screenWidth * 0.35);

    const seaHeight = Math.round(screenHeight * 0.44);
    const waveSvgHeight = seaHeight + 36;
    const doubleWidth = screenWidth * 2;

    const backWavePath = useMemo(
        () => buildWavePath(screenWidth, 26, 14, waveSvgHeight, true),
        [screenWidth, waveSvgHeight]
    );
    const frontWavePath = useMemo(
        () => buildWavePath(screenWidth, 34, 18, waveSvgHeight, true),
        [screenWidth, waveSvgHeight]
    );

    useEffect(() => {
        wave1.value = withRepeat(
            withTiming(-screenWidth, { duration: 4200, easing: Easing.linear }),
            -1,
            false
        );
        wave2.value = withRepeat(
            withTiming(-screenWidth, { duration: 6800, easing: Easing.linear }),
            -1,
            false
        );
        bob.value = withRepeat(
            withSequence(
                withTiming(-7, { duration: 1200, easing: Easing.inOut(Easing.sin) }),
                withTiming(7, { duration: 1200, easing: Easing.inOut(Easing.sin) })
            ),
            -1,
            false
        );
        tilt.value = withRepeat(
            withSequence(
                withTiming(-5, { duration: 1350, easing: Easing.inOut(Easing.sin) }),
                withTiming(5, { duration: 1350, easing: Easing.inOut(Easing.sin) })
            ),
            -1,
            false
        );
        sunPulse.value = withRepeat(
            withSequence(
                withTiming(1.12, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
                withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin) })
            ),
            -1,
            false
        );
        cloud1X.value = withRepeat(
            withTiming(screenWidth + 120, { duration: 16000, easing: Easing.linear }),
            -1,
            false
        );
        cloud2X.value = withRepeat(
            withSequence(
                withTiming(screenWidth + 120, { duration: 14000, easing: Easing.linear }),
                withTiming(-120, { duration: 0 }),
                withTiming(screenWidth * 0.35, { duration: 9000, easing: Easing.linear })
            ),
            -1,
            false
        );

        return () => {
            cancelAnimation(wave1);
            cancelAnimation(wave2);
            cancelAnimation(bob);
            cancelAnimation(tilt);
            cancelAnimation(sunPulse);
            cancelAnimation(cloud1X);
            cancelAnimation(cloud2X);
        };
    }, [screenWidth, wave1, wave2, bob, tilt, sunPulse, cloud1X, cloud2X]);

    const wave1Style = useAnimatedStyle(() => ({
        transform: [{ translateX: wave1.value }],
    }));
    const wave2Style = useAnimatedStyle(() => ({
        transform: [{ translateX: wave2.value }],
    }));
    const shipStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: bob.value }, { rotate: `${tilt.value}deg` }],
    }));
    const sunHaloStyle = useAnimatedStyle(() => ({
        transform: [{ scale: sunPulse.value }],
    }));
    const cloud1Style = useAnimatedStyle(() => ({
        transform: [{ translateX: cloud1X.value }],
    }));
    const cloud2Style = useAnimatedStyle(() => ({
        transform: [{ translateX: cloud2X.value }],
    }));

    return (
        <View style={[styles.loadingWrap, { backgroundColor }]}>
            <View style={styles.sunWrap}>
                <Animated.View
                    style={[
                        styles.sunHalo,
                        { backgroundColor: sunColor, opacity: 0.22 },
                        sunHaloStyle,
                    ]}
                />
                <View style={[styles.sunCore, { backgroundColor: sunColor }]} />
            </View>

            <Animated.View
                renderToHardwareTextureAndroid
                shouldRasterizeIOS
                style={[styles.cloud, { top: screenHeight * 0.16, opacity: 0.9 }, cloud1Style]}
            >
                <CloudShape width={92} />
            </Animated.View>
            <Animated.View
                renderToHardwareTextureAndroid
                shouldRasterizeIOS
                style={[styles.cloud, { top: screenHeight * 0.26, opacity: 0.7 }, cloud2Style]}
            >
                <CloudShape width={68} />
            </Animated.View>

            <Animated.View
                renderToHardwareTextureAndroid
                shouldRasterizeIOS
                style={[
                    styles.fullShipWrap,
                    { bottom: seaHeight - Math.round(size * 0.26) },
                    shipStyle,
                ]}
            >
                <RoundedShip size={size} color={color} />
            </Animated.View>

            <Animated.View
                renderToHardwareTextureAndroid
                shouldRasterizeIOS
                style={[
                    styles.fullWaveLayer,
                    { width: doubleWidth, height: waveSvgHeight, opacity: 0.38 },
                    wave2Style,
                ]}
            >
                <Svg width={doubleWidth} height={waveSvgHeight}>
                    <Path d={backWavePath} fill={color} />
                </Svg>
            </Animated.View>

            <Animated.View
                renderToHardwareTextureAndroid
                shouldRasterizeIOS
                style={[
                    styles.fullWaveLayer,
                    { width: doubleWidth, height: waveSvgHeight, opacity: 0.92 },
                    wave1Style,
                ]}
            >
                <Svg width={doubleWidth} height={waveSvgHeight}>
                    <Path d={frontWavePath} fill={color} />
                </Svg>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    loadingWrap: {
        ...StyleSheet.absoluteFill,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
    },
    inlineContainer: {
        alignItems: 'center',
        justifyContent: 'flex-end',
        position: 'relative',
    },
    inlineShipWrap: {
        position: 'absolute',
        alignItems: 'center',
        justifyContent: 'flex-end',
        zIndex: 1,
    },
    inlineWaveClip: {
        overflow: 'hidden',
        position: 'relative',
        zIndex: 2,
    },
    waveLayer: {
        position: 'absolute',
        left: 0,
        top: 0,
    },
    sunWrap: {
        position: 'absolute',
        top: 72,
        right: 36,
        width: 84,
        height: 84,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sunHalo: {
        position: 'absolute',
        width: 84,
        height: 84,
        borderRadius: 42,
    },
    sunCore: {
        width: 48,
        height: 48,
        borderRadius: 24,
    },
    cloud: {
        position: 'absolute',
        left: 0,
    },
    fullShipWrap: {
        position: 'absolute',
        alignSelf: 'center',
        zIndex: 2,
    },
    fullWaveLayer: {
        position: 'absolute',
        left: 0,
        bottom: 0,
        zIndex: 3,
    },
});