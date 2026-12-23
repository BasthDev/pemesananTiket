import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Colors, Radius } from '../lib/theme';

const SIDE_PADDING = 20;
const CARD_GAP = 12;
const NEXT_CARD_PEEK = 40;
const ENTRANCE_DISTANCE = 90;
const ENTRANCE_STAGGER = 90;
const ENTRANCE_DURATION = 420;
const AUTOPLAY_MS = 3000;

let hasAnimatedEntrance = false;

function CardEntrance({
  index,
  animate,
  children,
}: {
  index: number;
  animate: boolean;
  children: React.ReactNode;
}) {
  const [progress] = useState(() => new Animated.Value(animate ? 0 : 1));

  useEffect(() => {
    if (!animate) return;
    Animated.timing(progress, {
      toValue: 1,
      duration: ENTRANCE_DURATION,
      delay: index * ENTRANCE_STAGGER,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Animated.View
      style={{
        opacity: progress,
        transform: [
          {
            translateX: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [ENTRANCE_DISTANCE, 0],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

interface Props<T> {
  data: T[];
  renderItem: (item: T, index: number) => React.ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  /** When provided, replays the card entrance animation on every focus. */
  active?: boolean;
  /** Auto-maju ke kartu berikutnya tiap AUTOPLAY_MS (berhenti saat drag). */
  autoPlay?: boolean;
  /** Tampilkan dot indicator di bawah slider (hanya jika >1 item). */
  showDots?: boolean;
}

export default function SnapCardSlider<T>({
  data = [],
  renderItem,
  keyExtractor,
  active,
  autoPlay = false,
  showDots = false,
}: Props<T>) {
  const { width } = useWindowDimensions();
  const cardWidth = width - SIDE_PADDING * 2 - CARD_GAP - NEXT_CARD_PEEK;
  const step = cardWidth + CARD_GAP;
  const contentWidth =
    SIDE_PADDING + data.length * cardWidth + (data.length - 1) * CARD_GAP + SIDE_PADDING;
  const maxOffset = Math.max(0, contentWidth - width);
  const snapOffsets = data.map((_, i) => Math.min(i * step, maxOffset));

  const [animateEntrance] = useState(() => !hasAnimatedEntrance);
  const [run, setRun] = useState(0);
  const wasActive = useRef(active);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [index, setIndex] = useState(0);
  const dragging = useRef(false);

  useEffect(() => {
    hasAnimatedEntrance = true;
  }, []);

  useEffect(() => {
    if (active !== undefined && active && wasActive.current === false) {
      setRun((r) => r + 1);
    }
    wasActive.current = active;
  }, [active]);

  const goTo = (i: number) => {
    const clamped = Math.max(0, Math.min(i, snapOffsets.length - 1));
    setIndex(clamped);
    scrollRef.current?.scrollTo({ x: snapOffsets[clamped] ?? 0, animated: true });
  };

  // goTo di-ref agar interval tidak menangkap closure basi —
  // di-update via effect (bukan langsung saat render, dilarang react-hooks/refs).
  const goToRef = useRef(goTo);
  useEffect(() => {
    goToRef.current = goTo;
  });

  // Autoplay: maju tiap 3 detik, tapi jeda selama user sedang drag.
  // Interval di-reset setiap index berubah → jeda penuh 3s per slide.
  useEffect(() => {
    if (!autoPlay || !showDots || data.length < 2 || active === false) return;
    const t = setInterval(() => {
      if (!dragging.current) goToRef.current((index + 1) % data.length);
    }, AUTOPLAY_MS);
    return () => clearInterval(t);
  }, [autoPlay, showDots, data.length, active, index]);

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = e.nativeEvent.contentOffset.x;
    let nearest = 0;
    let best = Infinity;
    snapOffsets.forEach((o, i) => {
      const d = Math.abs(o - x);
      if (d < best) {
        best = d;
        nearest = i;
      }
    });
    setIndex(nearest);
  };

  const showIndicator = showDots && data.length > 1;

  return (
    <View>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToOffsets={snapOffsets}
        decelerationRate="fast"
        nestedScrollEnabled
        contentContainerStyle={styles.content}
        scrollEventThrottle={100}
        onScroll={onScroll}
        onScrollBeginDrag={() => {
          dragging.current = true;
        }}
        onScrollEndDrag={() => {
          dragging.current = false;
        }}
        onMomentumScrollEnd={onScroll}
      >
        {data.map((item, i) => (
          <View
            key={keyExtractor ? keyExtractor(item, i) : i}
            style={[
              styles.cardSlot,
              { width: cardWidth },
              i < data.length - 1 && { marginRight: CARD_GAP },
            ]}
          >
            <CardEntrance
              key={`${i}-${run}`}
              index={i}
              animate={animateEntrance || run > 0}
            >
              {renderItem(item, i)}
            </CardEntrance>
          </View>
        ))}
      </ScrollView>

      {showIndicator ? (
        <View style={styles.dots} pointerEvents="none">
          {data.map((_, i) => (
            <View
              key={i}
              style={[styles.dot, i === index && styles.dotActive]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: SIDE_PADDING,
  },
  cardSlot: {},
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: Radius.pill,
    backgroundColor: Colors.borderLight,
  },
  dotActive: {
    width: 18,
    backgroundColor: Colors.primary,
  },
});
