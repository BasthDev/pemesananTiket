import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius } from '../../lib/theme';
import { BookingCard, FadeSlideIn } from '../../components/app-ui';
import { BookingService, type Booking } from '../../services/booking.service';
import { TripService } from '../../services/trip.service';

export default function RiwayatScreen() {
  useHeader({
    title: 'Riwayat',
    subtitle: 'Pemesanan tiket Anda',
  });

  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [routeNames, setRouteNames] = useState<Record<string, string>>({});
  const isFocused = useIsFocused();

  const load = useCallback(async () => {
    try {
      const [res, routes] = await Promise.all([
        BookingService.listMine(),
        TripService.getRoutes().catch(() => []),
      ]);
      setBookings(res.bookings);
      setRouteNames(
        Object.fromEntries(routes.map((r) => [r.id, `${r.from} → ${r.to}`])),
      );
    } catch {
      setBookings([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {bookings === null ? (
          <ActivityIndicator size="large" color={Colors.primary} style={styles.loader} />
        ) : bookings.length === 0 ? (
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
                routeName={routeNames[b.route_id]}
                onPress={() =>
                  router.push({ pathname: '/booking/[id]', params: { id: b.id } })
                }
              />
            </FadeSlideIn>
          ))
        )}
      </ScrollView>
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
    paddingTop: 24,
    paddingBottom: 120,
    gap: 12,
  },
  loader: {
    marginTop: 60,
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
