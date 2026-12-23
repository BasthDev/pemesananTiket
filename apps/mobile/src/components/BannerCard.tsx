import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from 'react-native';
import { ImageBackground, type ImageSource } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';

const DEFAULT_BANNER_IMAGE = require('../../assets/images/bg.png');

interface Props {
  tag: string;
  title: string;
  sub: string;
  image?: ImageSourcePropType | string;
  height?: number;
  rounded?: boolean;
  bare?: boolean;
  onPress?: () => void;
}

export default function BannerCard({
  tag,
  title,
  sub,
  image,
  height = 176,
  rounded = true,
  bare = false,
  onPress,
}: Props) {
  const [imageFailed, setImageFailed] = useState(false);
  const custom = image;
  const source = (imageFailed || !custom
    ? DEFAULT_BANNER_IMAGE
    : custom) as ImageSource;

  if (bare) {
    return (
      <ImageBackground
        source={source}
        onError={() => setImageFailed(true)}
        style={[styles.card, { height }, !rounded && styles.cardSquare]}
        imageStyle={[styles.image, !rounded && styles.imageSquare]}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={200}
      />
    );
  }

  return (
    <ImageBackground
      source={source}
      onError={() => setImageFailed(true)}
      style={[styles.card, { height }, !rounded && styles.cardSquare]}
      imageStyle={[styles.image, !rounded && styles.imageSquare]}
      contentFit="cover"
      cachePolicy="memory-disk"
      transition={200}
    >
      <LinearGradient
        colors={['rgba(6, 14, 28, 0.72)', 'rgba(6, 14, 28, 0.35)', 'rgba(6, 14, 28, 0)']}
        locations={[0, 0.55, 1]}
        style={styles.overlay}
      />
      <View style={styles.content}>
        {tag ? (
          <View style={styles.tag}>
            <Text style={styles.tagText}>{tag}</Text>
          </View>
        ) : null}
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        <Text style={styles.sub} numberOfLines={2}>
          {sub}
        </Text>
      </View>
      <Pressable onPress={onPress} style={styles.infoBtn} hitSlop={8}>
        <Text style={styles.infoText}>Detail info</Text>
        <Ionicons name="arrow-forward" size={14} color={Colors.surfaceWhite} />
      </Pressable>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.xl,
    overflow: 'hidden',
    justifyContent: 'flex-start',
  },
  cardSquare: {
    borderRadius: 0,
  },
  image: {
    borderRadius: Radius.xl,
  },
  imageSquare: {
    borderRadius: 0,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  content: {
    padding: 16,
  },
  tag: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 10,
  },
  tagText: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semibold,
    color: Colors.surfaceWhite,
  },
  title: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.surfaceWhite,
    marginBottom: 4,
  },
  sub: {
    fontSize: FontSize.md,
    color: 'rgba(255, 255, 255, 0.8)',
  },
  infoBtn: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: Radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  infoText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.surfaceWhite,
  },
});
