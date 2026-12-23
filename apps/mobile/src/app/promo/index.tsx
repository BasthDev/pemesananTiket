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
import { useAuth } from '../../lib/auth';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../../lib/theme';
import {
  BannerCard,
  FadeSlideIn,
  HeaderBackButton,
  LoadingView,
  RefreshOverlay,
} from '../../components/app-ui';
import { PromotionService, type Promo } from '../../services/promotion.service';
import { delay } from '../../lib/utils';

// Ringkasan benefit + mode + stok dalam satu baris sub-judul kartu.
function promoBadge(p: Promo): string {
  const parts: string[] = [];
  if (p.benefit_type === 'discount' && p.discount_value) {
    parts.push(
      p.discount_type === 'percent'
        ? `Diskon ${p.discount_value}%`
        : `Diskon ${p.discount_value.toLocaleString('id-ID')}`,
    );
  } else {
    parts.push('Tiket gratis');
  }
  if (p.redeem_mode === 'claim') parts.push('Klaim gratis');
  else parts.push('Pakai poin');
  if (p.stock_remaining !== undefined) {
    parts.push(p.stock_remaining > 0 ? `Sisa ${p.stock_remaining}` : 'Habis');
  }
  return parts.join(' • ');
}

export default function PromoListScreen() {
  const { ready, session } = useAuth();
  const [promos, setPromos] = useState<Promo[] | null>(null);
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
    title: 'Promo',
    subtitle: 'Jelajahi promo menarik',
    leading: <HeaderBackButton />,
  });

  useEffect(() => {
    if (ready && !session) {
      router.replace('/auth');
    }
  }, [ready, session]);

  const load = useCallback(async (force = false) => {
    if (force) PromotionService.invalidate();
    try {
      const list = await PromotionService.list();
      setPromos(list);
    } catch {
      setPromos((prev) => prev ?? []);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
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

  if (!ready || !session || promos === null) {
    return (
      <LoadingView />
    );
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
        {promos.length === 0 ? (
          <FadeSlideIn beginY={14} style={styles.emptyWrap}>
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons name="pricetag-outline" size={30} color={Colors.primary} />
              </View>
              <Text style={styles.emptyTitle}>Belum ada promo</Text>
              <Text style={styles.emptySub}>
                Promo terbaru akan tampil di sini saat tersedia
              </Text>
            </View>
          </FadeSlideIn>
        ) : (
          promos.map((promo, i) => (
            <FadeSlideIn key={promo.id} beginY={12} delay={Math.min(i, 6) * 50}>
              <BannerCard
                tag={promo.tag}
                title={promo.title}
                sub={promoBadge(promo)}
                image={promo.image}
                onPress={() =>
                  router.push({ pathname: '/promo/[id]', params: { id: promo.id } })
                }
              />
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
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.backgroundLight,
  },
  scroll: {
    flexGrow: 1,
    padding: Spacing.xl,
    paddingTop: 64,
    paddingBottom: 40,
    gap: 16,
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
  emptySub: {
    fontSize: FontSize.lg,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
});
