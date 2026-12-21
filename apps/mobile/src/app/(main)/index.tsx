import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { useHeader } from '../../lib/header';
import { Colors } from '../../lib/theme';
import {
  BannerCard,
  ConfirmDialog,
  showPopup,
  SnapCardSlider,
} from '../../components/app-ui';
import { PromotionService, type Promo } from '../../services/promotion.service';
import { PointsService } from '../../services/points.service';

export default function HomeScreen() {
  const { ready, session, profile, refreshProfile, signOut } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [promos, setPromos] = useState<Promo[]>([]);
  const [points, setPoints] = useState<number | null>(null);
  const isFocused = useIsFocused();

  const loadHomeData = useCallback(async () => {
    try {
      const [promoList, myPoints] = await Promise.all([
        PromotionService.list(),
        PointsService.getMyPoints(),
      ]);
      setPromos(promoList);
      setPoints(myPoints.balance);
    } catch {
      // keep last known data on transient failures
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadHomeData();
    }, [loadHomeData]),
  );

  useEffect(() => {
    if (ready && !session) {
      router.replace('/auth');
    }
  }, [ready, session]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    PromotionService.invalidate();
    try {
      const next = await refreshProfile();
      await loadHomeData();
      if (!next) {
        showPopup({
          type: 'error',
          title: 'Gagal memuat data',
          message: 'Tidak dapat menyegarkan profil dari server.',
        });
      }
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

  const displayName = profile?.full_name || session?.user.email?.split('@')[0] || 'NYX Member';
  const pointsLabel =
    points === null ? '' : ` • ${points.toLocaleString('id-ID')} poin`;
  const subtitle = profile?.username
    ? `@${profile.username}${pointsLabel}`
    : pointsLabel.replace(/^ • /, '') || 'Member NYX';
  const initials = displayName.trim().slice(0, 2).toUpperCase();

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
      <View style={styles.center}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[Colors.primary]}
            tintColor={Colors.primary}
          />
        }
      >
        <SnapCardSlider
          active={isFocused}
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
      </ScrollView>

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
    paddingTop: 24,
    paddingBottom: 120,
  },
});
