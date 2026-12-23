import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useIsFocused } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { useHeader } from '../../lib/header';
import { formatDateDisplay } from '../../lib/utils';
import { Colors, FontSize, FontWeight, Radius } from '../../lib/theme';
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated';
import { tabBarOnScroll } from '../../lib/tabBarScroll';
import { ConfirmDialog, FadeImage, FadeSlideIn, showPopup } from '../../components/app-ui';

const GENDER_LABEL: Record<string, string> = {
  Male: 'Laki-laki',
  Female: 'Perempuan',
  'Prefer not to say': 'Lainnya',
};

const SETTINGS_ROWS: { icon: keyof typeof Ionicons.glyphMap; title: string; subtitle: string; slug: string }[] = [
  {
    icon: 'person-outline',
    title: 'Edit Profil & Foto',
    subtitle: 'Nama, bio, tanggal lahir & gender',
    slug: 'profile',
  },
  {
    icon: 'key-outline',
    title: 'Keamanan & Password',
    subtitle: 'Perbarui password akun',
    slug: 'change-password',
  },
  {
    icon: 'boat-outline',
    title: 'Layanan',
    subtitle: 'Fitur dan cara kerja NYX',
    slug: 'layanan',
  },
  {
    icon: 'help-buoy-outline',
    title: 'Pusat Bantuan',
    subtitle: 'Panduan pemesanan & dukungan',
    slug: 'bantuan',
  },
  {
    icon: 'document-text-outline',
    title: 'Syarat & Ketentuan',
    subtitle: 'Ketentuan penggunaan NYX',
    slug: 'terms',
  },
  {
    icon: 'help-circle-outline',
    title: 'Tanya Jawab',
    subtitle: 'Pertanyaan yang sering diajukan',
    slug: 'qna',
  },
  {
    icon: 'pricetag-outline',
    title: 'Kupon Saya',
    subtitle: 'Promo yang tersedia untuk akun Anda',
    slug: 'coupon',
  },
];

export default function PengaturanScreen() {
  const tabScrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      tabBarOnScroll(e.contentOffset.y);
    },
  });

  const { signOut, session, profile } = useAuth();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const isFocused = useIsFocused();

  const displayName =
    profile?.full_name || session?.user.email?.split('@')[0] || 'NYX Member';
  const initials = displayName.trim().slice(0, 2).toUpperCase();

  useHeader({
    title: 'Pengaturan',
    subtitle: 'Akun & preferensi',
  });

  const handleLogout = async () => {
    setShowLogoutConfirm(false);
    await signOut();
    showPopup({ type: 'info', title: 'Keluar', message: 'Anda telah keluar dari akun.' });
    router.replace('/auth');
  };

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <Animated.ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={tabScrollHandler}
      >
        <FadeSlideIn beginY={14} active={isFocused}>
          <View style={styles.profileCard}>
            <View style={styles.profileRow}>
              <Pressable onPress={() => router.push('/profile')}>
                {profile?.avatar_url ? (
                  <FadeImage uri={profile.avatar_url} style={styles.cardAvatar} />
                ) : (
                  <LinearGradient
                    colors={[Colors.primary, Colors.primaryDark]}
                    style={styles.cardAvatar}
                  >
                    <Text style={styles.cardAvatarText}>{initials}</Text>
                  </LinearGradient>
                )}
              </Pressable>

              <View style={styles.profileInfo}>
                <Text style={styles.profileName} numberOfLines={1}>
                  {displayName}
                </Text>
                <Text style={styles.profileUsername} numberOfLines={1}>
                  {profile?.username ? `@${profile.username}` : 'Username belum diatur'}
                </Text>
                <View style={styles.verifiedPill}>
                  <Ionicons name="shield-checkmark" size={13} color={Colors.success} />
                  <Text style={styles.verifiedText}>Akun Terverifikasi</Text>
                </View>
              </View>

              <Pressable
                onPress={() => router.push('/profile')}
                style={styles.editIconBtn}
                hitSlop={6}
              >
                <Ionicons name="create-outline" size={20} color={Colors.primary} />
              </Pressable>
            </View>

            <View style={styles.divider} />

            <Text style={styles.bioLabel}>Bio</Text>
            <Text style={[styles.bioText, !profile?.bio && styles.bioEmpty]}>
              {profile?.bio || 'Belum ada bio. Ketuk Edit Profil untuk menambahkan bio Anda.'}
            </Text>

            <View style={styles.metaGrid}>
              <View style={styles.metaItem}>
                <Text style={styles.metaLabel}>Usia</Text>
                <Text style={styles.metaValue}>
                  {profile?.age != null ? `${profile.age} th` : '-'}
                </Text>
              </View>
              <View style={styles.metaDivider} />
              <View style={styles.metaItem}>
                <Text style={styles.metaLabel}>Gender</Text>
                <Text style={styles.metaValue}>
                  {profile?.gender ? GENDER_LABEL[profile.gender] ?? profile.gender : '-'}
                </Text>
              </View>
              <View style={styles.metaDivider} />
              <View style={styles.metaItem}>
                <Text style={styles.metaLabel}>Lahir</Text>
                <Text style={styles.metaValue}>
                  {formatDateDisplay(profile?.birth_date)}
                </Text>
              </View>
            </View>
          </View>
        </FadeSlideIn>

        <FadeSlideIn beginY={14} active={isFocused} delay={120}>
        <View style={styles.actionList}>
          {SETTINGS_ROWS.map((row, i) => (
            <React.Fragment key={row.slug}>
              {i > 0 ? <View style={styles.rowDivider} /> : null}
              <Pressable
                style={styles.actionRow}
                onPress={() =>
                  router.push(
                    row.slug === 'profile'
                      ? '/profile'
                      : row.slug === 'change-password'
                        ? '/change-password'
                        : { pathname: '/info/[slug]', params: { slug: row.slug } },
                  )
                }
              >
                <View style={styles.actionIcon}>
                  <Ionicons name={row.icon} size={20} color={Colors.primary} />
                </View>
                <View style={styles.actionTextWrap}>
                  <Text style={styles.actionTitle}>{row.title}</Text>
                  <Text style={styles.actionSub}>{row.subtitle}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
              </Pressable>
            </React.Fragment>
          ))}
        </View>
        </FadeSlideIn>

        <FadeSlideIn beginY={14} active={isFocused} delay={200}>
        <Pressable
          style={styles.logoutRow}
          onPress={() => setShowLogoutConfirm(true)}
        >
          <View style={styles.logoutIcon}>
            <Ionicons name="log-out-outline" size={20} color={Colors.error} />
          </View>
          <Text style={styles.logoutText}>Keluar dari Akun</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </Pressable>
        </FadeSlideIn>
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
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scroll: {
    padding: 20,
    paddingTop: 64,
    paddingBottom: 120,
    gap: 20,
  },
  profileCard: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    shadowColor: Colors.textPrimary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  cardAvatarText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.heading,
    fontWeight: FontWeight.semibold,
  },
  profileInfo: {
    flex: 1,
    marginLeft: 14,
  },
  profileName: {
    fontSize: FontSize.xxxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  profileUsername: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: Colors.successSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    marginTop: 6,
  },
  verifiedText: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semibold,
    color: Colors.success,
  },
  editIconBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: Colors.borderLight,
    marginVertical: 14,
  },
  bioLabel: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  bioText: {
    fontSize: FontSize.lg,
    lineHeight: 20,
    color: Colors.textPrimary,
  },
  bioEmpty: {
    color: Colors.textSecondary,
  },
  metaGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundLight,
    borderRadius: Radius.md,
    paddingVertical: 12,
    marginTop: 16,
  },
  metaItem: {
    flex: 1,
    alignItems: 'center',
  },
  metaDivider: {
    width: 1,
    height: 28,
    backgroundColor: Colors.borderLight,
  },
  metaLabel: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  metaValue: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  actionList: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  actionTextWrap: {
    flex: 1,
  },
  actionTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  actionSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  rowDivider: {
    height: 1,
    backgroundColor: Colors.borderLight,
    marginLeft: 68,
  },
  logoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: 16,
  },
  logoutIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.errorSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  logoutText: {
    flex: 1,
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.error,
  },
});
