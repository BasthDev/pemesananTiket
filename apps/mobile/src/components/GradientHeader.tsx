import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import FadeSlideIn from './FadeSlideIn';
import FadeImage from './FadeImage';

interface Props {
  title: string;
  subtitle?: string;
  avatarText?: string;
  avatarUrl?: string | null;
  onAvatarPress?: () => void;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  // Kunci animasi enter — default mengikuti title/subtitle. PersistentHeader
  // mengirim entry.id screen agar animasi hanya replay saat ganti screen,
  // bukan saat konten header berubah (mis. data async selesai load).
  animationKey?: React.Key;
}

export default function GradientHeader({
  title,
  subtitle,
  avatarText,
  avatarUrl,
  onAvatarPress,
  leading,
  trailing,
  animationKey,
}: Props) {
  const insets = useSafeAreaInsets();
  const initials = (avatarText || 'N').trim().slice(0, 2).toUpperCase();

  return (
    <View style={styles.clip}>
      {/* Gradient navy → icon status bar harus terang. */}
      <StatusBar style="light" />
      <LinearGradient
        colors={Colors.headerGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.gradient}
      >
        <Image
          source={require('../../assets/images/bg.png')}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          tintColor={Colors.onDarkImageTint}
        />
        <View style={[styles.content, { paddingTop: Math.max(insets.top, 16) + 12 }]}>
          <FadeSlideIn beginY={-8} duration={360} key={animationKey ?? `${title}|${subtitle ?? ''}`}>
            <View style={styles.row}>
              {leading ? (
                <View style={styles.leadingWrap}>{leading}</View>
              ) : avatarText ? (
                <Pressable
                  onPress={onAvatarPress ?? (() => router.push('/profile'))}
                  style={styles.avatarWrap}
                  hitSlop={6}
                >
                  {avatarUrl ? (
                    <FadeImage uri={avatarUrl} style={styles.avatar} />
                  ) : (
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>{initials}</Text>
                    </View>
                  )}
                </Pressable>
              ) : null}

              <View style={styles.titleWrap}>
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
                {subtitle ? (
                  <Text style={styles.subtitle} numberOfLines={1}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>

              {trailing ? <View style={styles.trailingWrap}>{trailing}</View> : null}
            </View>
          </FadeSlideIn>
        </View>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: {
    borderBottomLeftRadius: Radius.xxl,
    borderBottomRightRadius: Radius.xxl,
    overflow: 'hidden',
  },
  gradient: {
    width: '100%',
    position: 'relative',
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 22,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  leadingWrap: {
    marginRight: 12,
  },
  avatarWrap: {
    marginRight: 12,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.onDarkFillStrong,
    borderWidth: 1.5,
    borderColor: Colors.onDarkBorder,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarText: {
    color: Colors.surfaceWhite,
    fontWeight: FontWeight.semibold,
    fontSize: FontSize.xxl,
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.title,
    fontWeight: FontWeight.semibold,
  },
  subtitle: {
    color: Colors.onDarkText,
    fontSize: FontSize.md,
    marginTop: 2,
  },
  trailingWrap: {
    marginLeft: 12,
  },
});
