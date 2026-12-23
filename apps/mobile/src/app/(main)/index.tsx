import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useIsFocused, type Href } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../../lib/theme';
import { formatIDR } from '../../lib/trips';
import Animated, {
  runOnJS,
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import { tabBarOnScroll } from '../../lib/tabBarScroll';
import { delay } from '../../lib/utils';
import {
  BannerCard,
  BookingCard,
  ConfirmDialog,
  FadeSlideIn,
  formatTimeLeft,
  isHoldExpired,
  SectionTitle,
  showPopup,
  LoadingView,
  RefreshOverlay,
  ScrollFadeHint,
  SnapCardSlider,
} from '../../components/app-ui';
import {
  PromotionService,
  type Promo,
  type PromoRedemption,
} from '../../services/promotion.service';
import { PointsService } from '../../services/points.service';
import { BookingService, prewarmPayment, type Booking } from '../../services/booking.service';
import { TripService, type FerryRoute } from '../../services/trip.service';
import { ContentService, type Banner } from '../../services/content.service';

export default function HomeScreen() {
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

  const { ready, session, profile, refreshProfile, signOut } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [promos, setPromos] = useState<Promo[]>([]);
  const [banners, setBanners] = useState<Banner[]>([]);
  const [points, setPoints] = useState<number | null>(null);
  const [redemptions, setRedemptions] = useState<PromoRedemption[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [routes, setRoutes] = useState<FerryRoute[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const isFocused = useIsFocused();

  const loadHomeData = useCallback(async (force = false) => {
    const [promoRes, bannerRes, pointsRes, redRes, bookingRes, routeRes] = await Promise.allSettled([
      PromotionService.list(),
      ContentService.getBanners(force),
      PointsService.getMyPoints(),
      PromotionService.myRedemptions(),
      BookingService.listMine(),
      TripService.getRoutes({ force }),
    ]);

    if (promoRes.status === 'fulfilled') setPromos(promoRes.value);
    if (bannerRes.status === 'fulfilled') setBanners(bannerRes.value);
    if (pointsRes.status === 'fulfilled') setPoints(pointsRes.value.balance);
    if (redRes.status === 'fulfilled') {
      const current = Date.now();
      setRedemptions(
        redRes.value.redemptions.filter(
          (r) =>
            r.status === 'issued' &&
            (!r.expires_at || new Date(r.expires_at).getTime() > current),
        ),
      );
    }
    if (bookingRes.status === 'fulfilled') setBookings(bookingRes.value.bookings);
    if (routeRes.status === 'fulfilled') setRoutes(routeRes.value);
  }, []);

  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      void loadHomeData(false);
    }, [loadHomeData]),
  );

  useEffect(() => {
    if (ready && !session) {
      router.replace('/auth');
    }
  }, [ready, session]);

  const activeHold = useMemo(
    () =>
      bookings.find((b) => b.status === 'held' && !isHoldExpired(b, now)) ?? null,
    [bookings, now],
  );

  const latestPaid = useMemo(
    () => bookings.find((b) => b.status === 'paid') ?? null,
    [bookings],
  );

  const routeNames = useMemo(
    () => Object.fromEntries(routes.map((r) => [r.id, `${r.from} → ${r.to}`])),
    [routes],
  );

  const popularRoutes = useMemo(() => routes.slice(0, 6), [routes]);

  // Live 1s countdown when user has a pending payment hold
  useEffect(() => {
    if (!isFocused || !activeHold) return;
    const t = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (new Date(activeHold.payment_expires_at).getTime() <= current) {
        TripService.invalidate();
        void loadHomeData(true);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [isFocused, activeHold, loadHomeData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    PromotionService.invalidate();
    try {
      await Promise.all([
        (async () => {
          const next = await refreshProfile();
          await loadHomeData(true);
          setNow(Date.now());
          if (!next) {
            showPopup({
              type: 'error',
              title: 'Gagal memuat data',
              message: 'Tidak dapat menyegarkan profil dari server.',
            });
          }
        })(),
        delay(3000),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [refreshProfile, loadHomeData]);

  const handleLogout = async () => {
    setShowLogoutConfirm(false);
    await signOut();
    showPopup({ type: 'info', title: 'Keluar', message: 'Anda telah keluar dari akun.' });
    router.replace('/auth');
  };

  const bannerPressHandler = (b: Banner): (() => void) | undefined => {
    switch (b.link_type) {
      case 'promo':
        return b.link_target
          ? () => router.push({ pathname: '/promo/[id]', params: { id: b.link_target } })
          : undefined;
      case 'route':
        return b.link_target
          ? () => router.push({ pathname: '/pesan', params: { routeId: b.link_target } })
          : undefined;
      case 'url':
        return b.link_target
          ? () => void Linking.openURL(b.link_target)
          : undefined;
      default:
        return undefined;
    }
  };

  const displayName = profile?.full_name || session?.user.email?.split('@')[0] || 'NYX Member';
  const pointsLabel =
    points === null ? '' : ` • ${points.toLocaleString('id-ID')} poin`;
  const subtitle = profile?.username
    ? `@${profile.username}${pointsLabel}`
    : pointsLabel.replace(/^ • /, '') || 'Member NYX';
  const initials = displayName.trim().slice(0, 2).toUpperCase();

  const quickActions: {
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    sub: string;
    onPress: () => void;
  }[] = useMemo(
    () => [
      {
        icon: 'pricetag-outline',
        label: 'Promo',
        sub: 'Tukar poin',
        onPress: () => router.push('/promo' as Href),
      },
      {
        icon: 'help-circle-outline',
        label: 'FAQ',
        sub: 'Tanya jawab',
        onPress: () => router.push({ pathname: '/info/[slug]', params: { slug: 'qna' } }),
      },
      {
        icon: 'help-buoy-outline',
        label: 'Bantuan',
        sub: 'Panduan',
        onPress: () => router.push({ pathname: '/info/[slug]', params: { slug: 'bantuan' } }),
      },
      {
        icon: 'location-outline',
        label: 'Destinasi',
        sub: 'Pelabuhan',
        onPress: () => router.push('/destinasi' as Href),
      },
      {
        icon: 'boat-outline',
        label: 'Armada',
        sub: 'Kapal kami',
        onPress: () => router.push('/armada' as Href),
      },
    ],
    [],
  );

  useHeader(
    session
      ? {
          title: displayName,
          subtitle,
          avatarText: initials,
          avatarUrl: profile?.avatar_url || null,
          onAvatarPress: () => router.push('/profile'),
          trailing: (
            <Pressable onPress={() => setShowLogoutConfirm(true)} style={styles.logoutBtn} hitSlop={8}>
              <Ionicons name="log-out-outline" size={22} color={Colors.surfaceWhite} />
            </Pressable>
          ),
        }
      : null,
  );

  if (!ready || !session) {
    return (
      <LoadingView />
    );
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
        {activeHold ? (
          <FadeSlideIn beginY={10} active={isFocused}>
            <Pressable
              style={styles.holdBanner}
              onPress={() => {
                prewarmPayment(activeHold.id);
                router.push({ pathname: '/payment/[id]', params: { id: activeHold.id } });
              }}
            >
              <View style={styles.holdIcon}>
                <Ionicons name="time-outline" size={20} color={Colors.warning} />
              </View>
              <View style={styles.holdText}>
                <Text style={styles.holdTitle}>Menunggu pembayaran</Text>
                <Text style={styles.holdSub}>
                  {routeNames[activeHold.route_id] ?? activeHold.route_id} • Sisa{' '}
                  {formatTimeLeft(activeHold.payment_expires_at, now)}
                </Text>
              </View>
              <View style={styles.holdAction}>
                <Text style={styles.holdActionText}>Bayar</Text>
              </View>
            </Pressable>
          </FadeSlideIn>
        ) : null}

        {banners.length > 0 ? (
          <View style={styles.sliderWrap}>
            <SnapCardSlider
              active={isFocused}
              autoPlay
              showDots
              data={banners}
              keyExtractor={(b) => b.id}
              renderItem={(b) => (
                <BannerCard
                  tag=""
                  title={b.title}
                  sub={b.subtitle}
                  image={b.image_url ?? undefined}
                  onPress={bannerPressHandler(b)}
                />
              )}
            />
          </View>
        ) : null}

        {promos.length > 0 ? (
          <View>
            <View style={styles.sectionHeader}>
              <SectionTitle>Promo</SectionTitle>
              <Pressable onPress={() => router.push('/promo' as Href)} hitSlop={8}>
                <Text style={styles.seeAll}>Lihat semua</Text>
              </Pressable>
            </View>
            <View style={styles.sliderWrap}>
              <SnapCardSlider
                active={isFocused}
                showDots
                data={promos}
                keyExtractor={(promo) => promo.id}
                renderItem={(promo) => (
                  <BannerCard
                    tag={promo.tag}
                    title={promo.title}
                    sub={promo.sub}
                    image={promo.image}
                    onPress={() =>
                      router.push({ pathname: '/promo/[id]', params: { id: promo.id } })
                    }
                  />
                )}
              />
            </View>
          </View>
        ) : null}

        <FadeSlideIn beginY={12} active={isFocused} delay={40}>
          <View style={styles.statsRow}>
            <Pressable
              style={styles.statCard}
              onPress={() => router.push('/promo' as Href)}
            >
              <Text style={styles.statLabel}>Poin member</Text>
              <Text style={styles.statValue}>
                {points === null ? '-' : points.toLocaleString('id-ID')}
              </Text>
              <Text style={styles.statHint}>Tukar di promo</Text>
            </Pressable>

            <Pressable
              style={styles.statCard}
              onPress={() =>
                router.push({ pathname: '/info/[slug]', params: { slug: 'coupon' } })
              }
            >
              <Text style={styles.statLabel}>Kupon aktif</Text>
              <Text style={styles.statValue}>{redemptions.length}</Text>
              <Text style={styles.statHint}>
                {redemptions.length > 0 ? 'Siap dipakai' : 'Belum ada kupon'}
              </Text>
            </Pressable>
          </View>
        </FadeSlideIn>

        <FadeSlideIn beginY={12} active={isFocused} delay={80}>
          <View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickScroll}
              snapToInterval={148}
              decelerationRate="fast"
            >
            {quickActions.map((action) => (
              <Pressable
                key={action.label}
                style={({ pressed }) => [
                  styles.quickItem,
                  pressed && styles.quickItemPressed,
                ]}
                onPress={action.onPress}
              >
                <Ionicons
                  name={action.icon}
                  size={22}
                  color={Colors.textSecondary}
                  style={styles.quickIcon}
                />
                <Text style={styles.quickLabel} numberOfLines={1}>
                  {action.label}
                </Text>
                <Text style={styles.quickSub} numberOfLines={1}>
                  {action.sub}
                </Text>
              </Pressable>
            ))}
            </ScrollView>
            <ScrollFadeHint side="left" />
            <ScrollFadeHint />
          </View>
        </FadeSlideIn>

        {popularRoutes.length > 0 ? (
          <FadeSlideIn beginY={12} active={isFocused} delay={120}>
            <View style={styles.sectionHeader}>
              <SectionTitle>Rute Populer</SectionTitle>
              <Pressable onPress={() => router.push('/pesan')} hitSlop={8}>
                <Text style={styles.seeAll}>Lihat semua</Text>
              </Pressable>
            </View>

            <View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.routesScroll}
              >
              {popularRoutes.map((r) => {
                const minPrice = r.schedules.reduce(
                  (min, s) => Math.min(min, s.price),
                  r.schedules[0]?.price ?? 0,
                );
                const maxAvail = r.schedules.reduce((sum, s) => {
                  const vals = Object.values(s.available ?? {});
                  return sum + vals.reduce((a, b) => a + b, 0);
                }, 0);
                return (
                  <Pressable
                    key={r.id}
                    style={styles.routeCard}
                    onPress={() =>
                      router.push({ pathname: '/pesan', params: { routeId: r.id } })
                    }
                  >
                    <View style={styles.routeIconRow}>
                      <View style={styles.routeIcon}>
                        <Ionicons name="boat-outline" size={16} color={Colors.primary} />
                      </View>
                      <Text style={styles.routeScheduleCount}>
                        {r.schedules.length} jadwal
                      </Text>
                    </View>
                    <Text style={styles.routeName}>
                      {r.from} → {r.to}
                    </Text>
                    <View style={styles.routeFooter}>
                      <View>
                        <Text style={styles.routePriceLabel}>Mulai dari</Text>
                        <Text style={styles.routePrice}>{formatIDR(minPrice)}</Text>
                      </View>
                      <Text style={styles.routeSeats}>Sisa {maxAvail}</Text>
                    </View>
                  </Pressable>
                );
              })}
              </ScrollView>
              <ScrollFadeHint side="left" />
              <ScrollFadeHint />
            </View>
          </FadeSlideIn>
        ) : null}

        {latestPaid ? (
          <FadeSlideIn beginY={12} active={isFocused} delay={160}>
            <View style={styles.sectionHeader}>
              <SectionTitle>Tiket Lunas Terbaru</SectionTitle>
              <Pressable onPress={() => router.push('/riwayat')} hitSlop={8}>
                <Text style={styles.seeAll}>Semua tiket</Text>
              </Pressable>
            </View>
            <View style={styles.paddedBlock}>
              <BookingCard
                booking={latestPaid}
                now={now}
                routeName={routeNames[latestPaid.route_id]}
                onPress={() =>
                  router.push({ pathname: '/booking/[id]', params: { id: latestPaid.id } })
                }
              />
            </View>
          </FadeSlideIn>
        ) : null}
      </Animated.ScrollView>

      <ConfirmDialog
        visible={showLogoutConfirm}
        title="Keluar dari NYX?"
        message="Anda perlu login kembali untuk mengakses akun Anda."
        confirmText="Ya, Keluar"
        cancelText="Batal"
        destructive
        onConfirm={handleLogout}
        onCancel={() => setShowLogoutConfirm(false)}
      />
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
  logoutBtn: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    paddingTop: 60,
    paddingBottom: 120,
    gap: 20,
  },
  sliderWrap: {
    marginTop: -4,
  },
  holdBanner: {
    marginHorizontal: Spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: Radius.lg,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  holdIcon: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  holdText: {
    flex: 1,
  },
  holdTitle: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  holdSub: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  holdAction: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.sm,
  },
  holdActionText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  statsRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.xl,
    gap: 12,
  },
  statCard: {
    flex: 1,
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: 16,
    gap: 4,
  },
  statLabel: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
  statValue: {
    fontSize: FontSize.heading,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    fontVariant: ['tabular-nums'],
  },
  statHint: {
    fontSize: FontSize.xs,
    color: Colors.primary,
    fontWeight: FontWeight.medium,
  },
  quickScroll: {
    paddingHorizontal: Spacing.xl,
    gap: 12,
  },

  quickItem: {
    width: 136,
    alignItems: 'flex-start',
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: 12,
  },
  quickItemPressed: {
    backgroundColor: Colors.primarySoft,
    borderColor: Colors.primary,
  },
  quickIcon: {
    marginBottom: 10,
  },
  quickLabel: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  quickSub: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
    marginBottom: 10,
  },
  seeAll: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  routesScroll: {
    paddingHorizontal: Spacing.xl,
    gap: 12,
  },
  routeCard: {
    width: 210,
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: 14,
    gap: 10,
  },
  routeIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  routeIcon: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeScheduleCount: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    fontWeight: FontWeight.medium,
  },
  routeName: {
    fontSize: FontSize.lg,
    lineHeight: 20,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    minHeight: 40,
  },
  routeFooter: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  routePriceLabel: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
  },
  routePrice: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
    fontVariant: ['tabular-nums'],
  },
  routeSeats: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  paddedBlock: {
    paddingHorizontal: Spacing.xl,
  },
});
