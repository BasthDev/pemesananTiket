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
import { ContentService, type Port } from '../services/content.service';

export default function DestinationsScreen() {
  const { ready, session } = useAuth();
  const [ports, setPorts] = useState<Port[] | null>(null);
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
    title: 'Destinasi',
    subtitle: 'Pelabuhan tujuan kami',
    leading: <HeaderBackButton />,
  });

  useEffect(() => {
    if (ready && !session) {
      router.replace('/auth');
    }
  }, [ready, session]);

  const load = useCallback(async (force = false) => {
    try {
      setPorts(await ContentService.getPorts(force));
    } catch {
      setPorts((prev) => prev ?? []);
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

  if (!ready || !session || ports === null) {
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
        {ports.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="location-outline" size={30} color={Colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>Belum ada destinasi</Text>
            <Text style={styles.emptySub}>
              Data pelabuhan akan tampil di sini saat tersedia
            </Text>
          </View>
        ) : (
          ports.map((p, i) => (
            <FadeSlideIn key={p.id} beginY={12} delay={Math.min(i, 8) * 40}>
              <View style={styles.card}>
                <View style={styles.iconWrap}>
                  <Ionicons name="boat-outline" size={20} color={Colors.primary} />
                </View>
                <View style={styles.cardBody}>
                  <Text style={styles.portName}>{p.name}</Text>
                  <Text style={styles.portMeta}>
                    {p.city}
                    {p.province ? `, ${p.province}` : ''}
                  </Text>
                  {p.description ? (
                    <Text style={styles.portDesc} numberOfLines={2}>
                      {p.description}
                    </Text>
                  ) : null}
                </View>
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
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: 14,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBody: {
    flex: 1,
    gap: 2,
  },
  portName: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  portMeta: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
  portDesc: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 4,
    lineHeight: 16,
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
