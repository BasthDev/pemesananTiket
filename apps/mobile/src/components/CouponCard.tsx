import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../lib/theme';
import type { PromoRedemption } from '../services/promotion.service';

export function isCouponUsable(r: PromoRedemption): boolean {
  return (
    r.status === 'issued' &&
    (!r.expires_at || new Date(r.expires_at).getTime() > Date.now())
  );
}

function benefitLabel(red: PromoRedemption): string {
  if (red.benefit_type === 'discount' && red.discount_value != null) {
    return red.discount_type === 'percent'
      ? `Diskon ${red.discount_value}%`
      : `Diskon Rp${red.discount_value.toLocaleString('id-ID')}`;
  }
  return 'Tiket gratis';
}

const STATUS_META: Record<
  PromoRedemption['status'],
  { label: string; color: string }
> = {
  issued: { label: 'Siap dipakai', color: Colors.success },
  used: { label: 'Terpakai', color: Colors.textSecondary },
  expired: { label: 'Kedaluwarsa', color: Colors.textSecondary },
  revoked: { label: 'Dibatalkan', color: Colors.error },
};

interface CouponCardProps {
  redemption: PromoRedemption;
  /** Judul promo dari PromotionService.list() — fallback "Kupon Promo". */
  promoTitle?: string;
  promoTag?: string;
  mode: 'detail' | 'minimal';
  /** Mode minimal: apakah kupon sedang terpilih. */
  active?: boolean;
  /** Mode minimal: kelas kupon ≠ kelas yang sedang dipilih di form. */
  mismatch?: boolean;
  onPress?: () => void;
  /** Mode detail: label + handler tombol aksi (mis. "Pakai"). */
  actionLabel?: string;
  onAction?: () => void;
}

// Satu komponen untuk dua konteks: kartu penuh di halaman Kupon Saya
// (mode="detail") dan baris ringkas pemilih kupon di tab Pesan
// (mode="minimal").
export default function CouponCard({
  redemption: red,
  promoTitle,
  promoTag,
  mode,
  active = false,
  mismatch = false,
  onPress,
  actionLabel,
  onAction,
}: CouponCardProps) {
  const usable = isCouponUsable(red);
  const title = promoTitle ?? 'Kupon Promo';

  if (mode === 'minimal') {
    return (
      <Pressable
        onPress={onPress}
        style={[
          styles.minimal,
          active && styles.minimalActive,
          mismatch && !active && styles.minimalMismatch,
        ]}
      >
        <View style={[styles.minIcon, active && styles.minIconActive]}>
          <Ionicons
            name={active ? 'checkmark' : 'ticket-outline'}
            size={16}
            color={active ? Colors.surfaceWhite : Colors.primary}
          />
        </View>
        <View style={styles.minInfo}>
          <Text
            style={[styles.minTitle, active && styles.minTitleActive]}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text
            style={[styles.minSub, active && styles.minSubActive]}
            numberOfLines={1}
          >
            {mismatch
              ? `Ubah kelas ke ${red.class}`
              : `Kelas ${red.class} • ${benefitLabel(red)}`}
          </Text>
        </View>
      </Pressable>
    );
  }

  const status = STATUS_META[red.status];

  return (
    <View style={[styles.detail, !usable && styles.detailMuted]}>
      <View style={styles.detailTop}>
        <View style={styles.detailIcon}>
          <Ionicons
            name="ticket-outline"
            size={20}
            color={usable ? Colors.primary : Colors.textSecondary}
          />
        </View>
        <View style={styles.detailInfo}>
          <Text style={styles.detailTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={styles.detailSub} numberOfLines={1}>
            Kelas {red.class} • {benefitLabel(red)}
            {promoTag ? ` • ${promoTag}` : ''}
          </Text>
        </View>
        <Text style={[styles.detailStatus, { color: status.color }]}>
          {status.label}
        </Text>
      </View>
      {red.expires_at ? (
        <Text style={styles.detailExpiry}>
          Berlaku sampai{' '}
          {new Date(red.expires_at).toLocaleDateString('id-ID', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </Text>
      ) : null}
      {usable && actionLabel && onAction ? (
        <Pressable style={styles.actionBtn} onPress={onAction}>
          <Text style={styles.actionBtnText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // --- minimal (tab Pesan) ---
  minimal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surfaceWhite,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 52,
  },
  minimalActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primarySoft,
  },
  minimalMismatch: {
    borderStyle: 'dashed',
  },
  minIcon: {
    width: 28,
    height: 28,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  minIconActive: {
    backgroundColor: Colors.primary,
  },
  minInfo: {
    flex: 1,
  },
  minTitle: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  minTitleActive: {
    color: Colors.primary,
  },
  minSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  minSubActive: {
    color: Colors.primary,
  },
  // --- detail (halaman Kupon Saya) ---
  detail: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
  },
  detailMuted: {
    opacity: 0.55,
  },
  detailTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.lg,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailInfo: {
    flex: 1,
  },
  detailTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  detailSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  detailStatus: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  detailExpiry: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 10,
  },
  actionBtn: {
    marginTop: 12,
    backgroundColor: Colors.primary,
    borderRadius: Radius.lg,
    paddingVertical: 10,
    alignItems: 'center',
  },
  actionBtnText: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.surfaceWhite,
  },
});
