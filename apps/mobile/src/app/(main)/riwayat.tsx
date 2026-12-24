import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius } from '../../lib/theme';
import Animated, {
  runOnJS,
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import { tabBarOnScroll } from '../../lib/tabBarScroll';
import { delay } from '../../lib/utils';
import { BookingCard, FadeSlideIn, LoadingView, RefreshOverlay } from '../../components/app-ui';
import { BookingService, type Booking } from '../../services/booking.service';
import { TripService } from '../../services/trip.service';

export default function RiwayatScreen() {
  const [pulling, setPulling] = useState(false);
  const pullingSV = useSharedValue(false);
  const tabScrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      tabBarOnScroll(e.contentOffset.y);
      const p = e.contentOffset.y < -10;
      if (p !== pullingSV.value) {
        pullingSV.value = p;
        runOnJS(setPulling)(p);
      }
    },
  });

  useHeader({
    title: 'Riwayat',
    subtitle: 'Pemesanan tiket Anda',
  });

  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [routeNames, setRouteNames] = useState<Record<string, string>>({});
  const [departures, setDepartures] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const isFocused = useIsFocused();

  const load = useCallback(async (forceRoutes = false) => {
    try {
      const [res, routes] = await Promise.all([
        BookingService.listMine(),
        TripService.getRoutes({ force: forceRoutes }).catch(() => []),
      ]);
      setBookings(res.bookings);
      setRouteNames(
        Object.fromEntries(routes.map((r) => [r.id, `${r.from} → ${r.to}`])),
      );
      setDepartures(
        Object.fromEntries(
          routes.flatMap((r) => r.schedules.map((s) => [s.id, s.depart])),
        ),
      );
    } catch {
      setBookings((prev) => prev ?? []);
    }
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([load(true), delay(3000)]);
      setNow(Date.now());
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      void load(false);
    }, [load]),
  );

  // Tick every second when any booking is 'held' so the countdown timer is live
  // and immediately flips to 'Kedaluwarsa' when the 10-minute window ends.
  useEffect(() => {
    if (!isFocused) return;
    const hasHeld = bookings?.some(
      (b) => b.status === 'held' && new Date(b.payment_expires_at).getTime() > Date.now(),
    );
    if (!hasHeld) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      const justExpired = bookings?.some(
        (b) =>
          b.status === 'held' &&
          new Date(b.payment_expires_at).getTime() <= current,
      );
      if (justExpired) {
        TripService.invalidate();
        void load(true);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [isFocused, bookings, load]);

  if (bookings === null) {
    return <LoadingView />;
  }

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <Animated.ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={tabScrollHandler}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['transparent']}
            tintColor="transparent"
          />
        }
      >
        {bookings.length === 0 ? (
          <FadeSlideIn beginY={14} active={isFocused} style={styles.emptyWrap}>
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons name="calendar-outline" size={30} color={Colors.primary} />
              </View>
              <Text style={styles.emptyTitle}>Belum ada riwayat</Text>
              <Text style={styles.emptyDesc}>
                Tiket yang Anda pesan akan tercatat di sini
              </Text>
            </View>
          </FadeSlideIn>
        ) : (
          bookings.map((b, i) => (
            <FadeSlideIn key={b.id} beginY={14} active={isFocused} delay={Math.min(i, 6) * 60}>
              <BookingCard
                booking={b}
                now={now}
                routeName={routeNames[b.route_id]}
                departures={departures}
                onPress={() =>
                  router.push({ pathname: '/booking/[id]', params: { id: b.id } })
                }
              />
            </FadeSlideIn>
          ))
        )}
      </Animated.ScrollView>
      <RefreshOverlay visible={refreshing || pulling} />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    padding: 20,
    paddingTop: 64,
    paddingBottom: 120,
    gap: 12,
  },
  loader: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyWrap: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  empty: {
    alignItems: 'center',
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: Radius.xl,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: FontSize.title,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 6,
  },
  emptyDesc: {
    fontSize: FontSize.lg,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
});
