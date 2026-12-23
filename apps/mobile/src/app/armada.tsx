import React, { useCallback, useEffect, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useAuth } from '../lib/auth';
import { useHeader } from '../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../lib/theme';
import { FadeSlideIn, HeaderBackButton, LoadingView, RefreshOverlay } from '../components/app-ui';
import { delay } from '../lib/utils';
import { ContentService, type Vessel, type VesselType } from '../services/content.service';

const TYPE_LABEL: Record<VesselType, string> = {
  fast_boat: 'Fast Boat',
  ro_ro: 'Ro-Ro',
  passenger: 'Kapal Penumpang',
  cargo: 'Kargo',
};

export default function FleetScreen() {
  const { ready, session } = useAuth();
  const [vessels, setVessels] = useState<Vessel[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pulling, setPulling] = useState(false);

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const p = e.nativeEvent.contentOffset.y < -10;
      setPulling((prev) => (prev === p ? prev : p));
    },
    [],
  );

  useHeader({
    title: 'Armada',
    subtitle: 'Kapal yang melayani rute kami',
    leading: <HeaderBackButton />,
  });

  useEffect(() => {
    if (ready && !session) {
      router.replace('/auth');
    }
  }, [ready, session]);

  const load = useCallback(async (force = false) => {
    try {
      setVessels(await ContentService.getVessels(force));
    } catch {
      setVessels((prev) => prev ?? []);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([load(true), delay(3000)]);
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  if (!ready || !session || vessels === null) {
    return <LoadingView />;
  }

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['transparent']}
            tintColor="transparent"
          />
        }
      >
        {vessels.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="boat-outline" size={30} color={Colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>Belum ada data armada</Text>
            <Text style={styles.emptySub}>
              Informasi kapal akan tampil di sini saat tersedia
            </Text>
          </View>
        ) : (
          vessels.map((v, i) => (
            <FadeSlideIn key={v.id} beginY={12} delay={Math.min(i, 8) * 40}>
              <View style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={styles.iconWrap}>
                    <Ionicons name="boat-outline" size={20} color={Colors.primary} />
                  </View>
                  <View style={styles.cardTitleWrap}>
                    <Text style={styles.vesselName}>{v.name}</Text>
                    <Text style={styles.vesselMeta}>
                      {TYPE_LABEL[v.vessel_type] ?? v.vessel_type}
                      {v.operator ? ` • ${v.operator}` : ''}
                    </Text>
                  </View>
                  <View style={styles.capacityBadge}>
                    <Text style={styles.capacityText}>
                      {v.capacity_total} kursi
                    </Text>
                  </View>
                </View>

                <View style={styles.infoRow}>
                  {v.year_built ? (
                    <Text style={styles.infoItem}>
                      <Ionicons name="calendar-outline" size={12} color={Colors.textSecondary} />{' '}
                      {v.year_built}
                    </Text>
                  ) : null}
                  <Text style={styles.infoItem}>
                    <Ionicons name="people-outline" size={12} color={Colors.textSecondary} />{' '}
                    Kapasitas {v.capacity_total}
                  </Text>
                </View>

                {v.facilities.length > 0 ? (
                  <View style={styles.facilityRow}>
                    {v.facilities.map((f) => (
                      <View key={f} style={styles.facilityChip}>
                        <Text style={styles.facilityText}>{f}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            </FadeSlideIn>
          ))
        )}
      </ScrollView>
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
    paddingTop: 60,
    paddingBottom: 120,
    gap: 12,
    paddingHorizontal: Spacing.xl,
  },
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: 14,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleWrap: {
    flex: 1,
    gap: 2,
  },
  vesselName: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  vesselMeta: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
  },
  capacityBadge: {
    backgroundColor: Colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.sm,
  },
  capacityText: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  infoRow: {
    flexDirection: 'row',
    gap: 16,
  },
  infoItem: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  facilityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  facilityChip: {
    backgroundColor: Colors.backgroundLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  facilityText: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 60,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: Radius.xl,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  emptySub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
});
