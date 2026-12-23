import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../../lib/theme';
import {
  BannerCard,
  FadeSlideIn,
  HeaderBackButton,
  showPopup,
  LoadingView,
} from '../../components/app-ui';
import {
  PromotionService,
  type Promo,
} from '../../services/promotion.service';
import { PointsService } from '../../services/points.service';
import { getClasses } from '../../services/trip.service';

export default function PromoDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ready, session } = useAuth();
  const [promo, setPromo] = useState<Promo | null>(null);
  const [loading, setLoading] = useState(true);
  const [pointsBalance, setPointsBalance] = useState<number | null>(null);
  const [redeemClass, setRedeemClass] = useState<string | null>(null);
  const [redeeming, setRedeeming] = useState(false);
  const [allClasses, setAllClasses] = useState<string[]>([]);

  useHeader({
    title: 'Detail Promo',
    subtitle: promo?.tag ?? '',
    leading: <HeaderBackButton />,
  });

  useEffect(() => {
    if (ready && !session) {
      router.replace('/auth');
    }
  }, [ready, session]);

  useEffect(() => {
    if (!ready || !session || !id) return;
    let cancelled = false;
    PromotionService.getById(id)
      .then((p) => {
        if (cancelled) return;
        setPromo(p);
        const isClaim = p?.redeem_mode === 'claim';
        // Mode points: kelas = key point_costs (data promo).
        // Mode claim: kelas diisi nanti saat allClasses selesai dimuat.
        const first = isClaim
          ? null
          : Object.keys(p?.point_costs ?? {}).find(
              (c) => (p?.point_costs?.[c] ?? 0) > 0,
            ) ?? null;
        setRedeemClass(first);
      })
      .catch(() => {
        if (!cancelled) setPromo(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    getClasses()
      .then((c) => {
        if (!cancelled) setAllClasses(c);
      })
      .catch(() => {});
    PointsService.getMyPoints()
      .then((p) => {
        if (!cancelled) setPointsBalance(p.balance);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ready, session, id]);

  const isClaim = promo?.redeem_mode === 'claim';
  const soldOut = promo?.stock_remaining === 0;
  const redeemCosts = promo
    ? isClaim
      ? allClasses
      : Object.keys(promo.point_costs ?? {}).filter(
          (c) => (promo.point_costs?.[c] ?? 0) > 0,
        )
    : [];
  // Kelas efektif: pilihan user, atau default (claim → kelas pertama dari
  // API; points → sudah di-set saat promo load).
  const effectiveClass =
    redeemClass ?? (isClaim ? (allClasses[0] ?? null) : null);
  const redeemCost =
    promo && effectiveClass && !isClaim
      ? promo.point_costs[effectiveClass]
      : 0;
  const voucherDays = promo?.redeem_validity_days ?? 30;
  const benefitLabel = !promo
    ? ''
    : promo.benefit_type === 'discount' && promo.discount_value
      ? promo.discount_type === 'percent'
        ? `Diskon ${promo.discount_value}%`
        : `Diskon Rp${promo.discount_value.toLocaleString('id-ID')}`
      : 'Tiket gratis';
  const stockLabel =
    promo?.stock_remaining !== undefined
      ? promo.stock_remaining > 0
        ? `Sisa ${promo.stock_remaining} voucher`
        : 'Voucher telah habis'
      : 'Tanpa batas';

  const formatPeriod = (iso: string) =>
    new Date(iso).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  const campaignLabel = !promo
    ? ''
    : promo.valid_from || promo.valid_until
      ? `${promo.valid_from ? formatPeriod(promo.valid_from) : '…'} – ${
          promo.valid_until ? formatPeriod(promo.valid_until) : '…'
        }`
      : 'Sepanjang waktu';
  const tripLabel = !promo?.trip_types?.length
    ? 'Semua tipe'
    : promo.trip_types.length === 2
      ? 'Pergi & pulang-pergi'
      : promo.trip_types[0] === 'roundtrip'
        ? 'Pulang-pergi'
        : 'Pergi';
  const classLabel = redeemCosts.length > 0 ? redeemCosts.join(', ') : '—';

  const handleRedeem = async () => {
    if (!promo || !effectiveClass || (!isClaim && redeemCost <= 0) || redeeming || soldOut) return;
    setRedeeming(true);
    try {
      await PromotionService.redeem(promo.id, effectiveClass);
      const myPoints = await PointsService.getMyPoints();
      setPointsBalance(myPoints.balance);
      showPopup({
        type: 'success',
        title: isClaim ? 'Kupon Didapat' : 'Kupon Diterbitkan',
        message: isClaim
          ? `Kupon ${effectiveClass} berhasil diklaim dan berlaku ${voucherDays} hari. Gunakan saat memesan tiket di tab Pesan.`
          : `Tiket ${effectiveClass} gratis berlaku ${voucherDays} hari. Gunakan saat memesan tiket di tab Pesan.`,
      });
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Tukar Poin Gagal',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi.',
      });
    } finally {
      setRedeeming(false);
    }
  };

  if (!ready || !session || loading) {
    return (
      <LoadingView />
    );
  }

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {promo ? (
          <>
            <FadeSlideIn beginY={14}>
              <View style={styles.heroText}>
                <View style={styles.tag}>
                  <Text style={styles.tagText}>{promo.tag}</Text>
                </View>
                <Text style={styles.promoTitle}>{promo.title}</Text>
                <Text style={styles.promoSub}>{promo.sub}</Text>
              </View>
            </FadeSlideIn>

            <FadeSlideIn beginY={14} delay={60}>
              <View style={styles.heroBleed}>
                <BannerCard
                  tag={promo.tag}
                  title={promo.title}
                  sub={promo.sub}
                  image={promo.image}
                  height={220}
                  rounded={false}
                  bare
                />
              </View>
            </FadeSlideIn>

            {redeemCosts.length > 0 ? (
              <FadeSlideIn beginY={14} delay={80}>
                <Text style={styles.sectionTitle}>
                  {isClaim ? 'Klaim Kupon' : 'Tukar dengan Poin'}
                </Text>
                <View style={styles.card}>
                  <Text style={styles.redeemHint}>
                    {isClaim
                      ? `Klaim gratis untuk 1 voucher ${benefitLabel.toLowerCase()}. Voucher berlaku ${voucherDays} hari sejak diklaim.`
                      : `Tukar poin untuk 1 voucher ${benefitLabel.toLowerCase()}. Berlaku ${voucherDays} hari sejak ditukar.`}
                    {isClaim && promo.stock_remaining !== undefined
                      ? ` Stok: ${stockLabel}.`
                      : ''}
                    {!isClaim && pointsBalance !== null
                      ? ` Saldo Anda: ${pointsBalance.toLocaleString('id-ID')} poin.`
                      : ''}
                  </Text>
                  <View style={styles.classRow}>
                    {redeemCosts.map((c) => {
                      const cost = promo.point_costs[c] ?? 0;
                      const active = effectiveClass === c;
                      const affordable =
                        isClaim || pointsBalance === null || pointsBalance >= cost;
                      return (
                        <Pressable
                          key={c}
                          onPress={() => !soldOut && affordable && setRedeemClass(c)}
                          style={[
                            styles.classChip,
                            active && styles.classChipActive,
                            (!affordable || soldOut) && styles.classChipDisabled,
                          ]}
                        >
                          <Text
                            style={[
                              styles.classChipText,
                              active && styles.classChipTextActive,
                            ]}
                          >
                            {c}
                          </Text>
                          {!isClaim ? (
                            <Text
                              style={[
                                styles.classChipCost,
                                active && styles.classChipCostActive,
                              ]}
                            >
                              {cost.toLocaleString('id-ID')} poin
                            </Text>
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                  <Pressable
                    onPress={handleRedeem}
                    disabled={
                      redeeming ||
                      soldOut ||
                      !effectiveClass ||
                      (!isClaim &&
                        pointsBalance !== null &&
                        redeemCost > pointsBalance)
                    }
                    style={[
                      styles.cta,
                      (soldOut ||
                        effectiveClass === null ||
                        (!isClaim &&
                          pointsBalance !== null &&
                          redeemCost > pointsBalance)) &&
                        styles.ctaDisabled,
                    ]}
                  >
                    {redeeming ? (
                      <ActivityIndicator size="small" color={Colors.surfaceWhite} />
                    ) : (
                      <Text style={styles.ctaText}>
                        {soldOut
                          ? 'Voucher telah habis'
                          : isClaim
                            ? 'Ambil Kupon'
                            : `Tukar ${redeemCost > 0 ? `${redeemCost.toLocaleString('id-ID')} poin` : 'Poin'}`}
                      </Text>
                    )}
                  </Pressable>
                </View>
              </FadeSlideIn>
            ) : null}

            <FadeSlideIn beginY={14} delay={100}>
              <Text style={styles.sectionTitle}>Detail Penawaran</Text>
              <View style={styles.card}>
                <View style={styles.ruleRow}>
                  <Text style={styles.ruleLabel}>Benefit</Text>
                  <Text style={styles.ruleValue}>{benefitLabel}</Text>
                </View>
                <View style={styles.ruleRow}>
                  <Text style={styles.ruleLabel}>Cara dapat</Text>
                  <Text style={styles.ruleValue}>
                    {isClaim ? 'Klaim gratis' : 'Tukar poin'}
                  </Text>
                </View>
                <View style={styles.ruleRow}>
                  <Text style={styles.ruleLabel}>Stok voucher</Text>
                  <Text style={styles.ruleValue}>{stockLabel}</Text>
                </View>
                <View style={styles.ruleRow}>
                  <Text style={styles.ruleLabel}>Kelas</Text>
                  <Text style={styles.ruleValue}>{classLabel}</Text>
                </View>
                <View style={styles.ruleRow}>
                  <Text style={styles.ruleLabel}>Maks penumpang</Text>
                  <Text style={styles.ruleValue}>
                    {promo.max_passengers && promo.max_passengers > 0
                      ? `${promo.max_passengers} penumpang`
                      : 'Tanpa batas'}
                  </Text>
                </View>
                <View style={styles.ruleRow}>
                  <Text style={styles.ruleLabel}>Perjalanan</Text>
                  <Text style={styles.ruleValue}>{tripLabel}</Text>
                </View>
                <View style={styles.ruleRow}>
                  <Text style={styles.ruleLabel}>Masa berlaku</Text>
                  <Text style={styles.ruleValue}>{campaignLabel}</Text>
                </View>
                <View style={[styles.ruleRow, styles.ruleRowLast]}>
                  <Text style={styles.ruleLabel}>Voucher berlaku</Text>
                  <Text style={styles.ruleValue}>{voucherDays} hari</Text>
                </View>
              </View>
            </FadeSlideIn>

            <FadeSlideIn beginY={14} delay={120}>
              <Text style={styles.sectionTitle}>Ketentuan</Text>
              <View style={styles.card}>
                <Text style={styles.detailText}>{promo.detail}</Text>
              </View>
            </FadeSlideIn>
          </>
        ) : (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Promo tidak ditemukan</Text>
            <Text style={styles.emptyDesc}>Promo ini mungkin sudah berakhir atau tidak tersedia</Text>
          </View>
        )}
      </ScrollView>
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
    padding: 20,
    paddingTop: 24,
    paddingBottom: 40,
    gap: 12,
  },
  heroBleed: {
    marginHorizontal: -20,
  },
  heroText: {
    gap: 8,
  },
  tag: {
    alignSelf: 'flex-start',
    backgroundColor: Colors.primary,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagText: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semibold,
    color: Colors.surfaceWhite,
  },
  promoTitle: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  promoSub: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
  },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 8,
  },
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
  },
  redeemHint: {
    fontSize: FontSize.md,
    lineHeight: 20,
    color: Colors.textSecondary,
    marginBottom: 12,
  },
  classRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  classChip: {
    flex: 1,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.borderLight,
    borderRadius: Radius.md,
    paddingVertical: 10,
    gap: 2,
  },
  classChipActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primarySoft,
  },
  classChipDisabled: {
    opacity: 0.45,
  },
  classChipText: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  classChipTextActive: {
    color: Colors.primary,
  },
  classChipCost: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
  },
  classChipCostActive: {
    color: Colors.primary,
    fontWeight: FontWeight.semibold,
  },
  cta: {
    height: 52,
    borderRadius: Radius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaDisabled: {
    opacity: 0.5,
  },
  ctaText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
  },
  detailText: {
    fontSize: FontSize.lg,
    lineHeight: 22,
    color: Colors.textPrimary,
  },
  ruleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  ruleRowLast: {
    borderBottomWidth: 0,
    paddingBottom: 0,
  },
  ruleLabel: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
  },
  ruleValue: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    textAlign: 'right',
    flexShrink: 1,
  },
  empty: {
    alignItems: 'center',
    paddingTop: 80,
  },
  emptyTitle: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 6,
  },
  emptyDesc: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
});
