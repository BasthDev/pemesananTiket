import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../../lib/theme';
import { setPendingRedemption } from '../../lib/pendingRedemption';
import {
  FadeSlideIn,
  HeaderBackButton,
  LoadingView,
} from '../../components/app-ui';
import {
  PromotionService,
  type Promo,
  type PromoRedemption,
} from '../../services/promotion.service';

interface InfoBlock {
  heading?: string;
  text: string;
}

interface FaqItem {
  q: string;
  a: string;
}

interface InfoPage {
  title: string;
  subtitle: string;
  blocks?: InfoBlock[];
  faq?: FaqItem[];
  empty?: { icon: keyof typeof Ionicons.glyphMap; title: string; desc: string };
}

const INFO_PAGES: Record<string, InfoPage> = {
  layanan: {
    title: 'Layanan',
    subtitle: 'Apa yang bisa dilakukan di NYX',
    blocks: [
      {
        heading: 'Pemesanan Tiket Kapal',
        text: 'Cari dan pesan tiket fast boat maupun kapal expedit untuk rute-rute antar pelabuhan. Pilih jadwal keberangkatan, data penumpang, kelas, dan tipe tiket pergi atau pulang dalam satu alur.',
      },
      {
        heading: 'E-Tiket',
        text: 'Setelah pembayaran dikonfirmasi, e-tiket dikirim ke riwayat pemesanan Anda dan dapat ditunjukkan saat check-in di pelabuhan.',
      },
      {
        heading: 'Poin Member',
        text: 'Setiap pembelian tiket memberi 1 poin per Rp1.000 yang dibayar. Poin dapat ditukar menjadi tiket ferry gratis melalui promo di Beranda.',
      },
    ],
  },
  bantuan: {
    title: 'Pusat Bantuan',
    subtitle: 'Panduan dan dukungan NYX',
    blocks: [
      {
        heading: 'Cara Pemesanan',
        text: 'Buka tab Pesan, pilih rute keberangkatan, tanggal, dan jadwal kapal. Isi data setiap penumpang, pilih kelas dan tipe tiket, lalu lanjut ke pembayaran.',
      },
      {
        heading: 'Pembayaran',
        text: 'Pembayaran diproses melalui mitra pembayaran terdaftar. Simpan bukti pembayaran hingga e-tiket diterima.',
      },
      {
        heading: 'Kontak',
        text: 'Tim NYX siap membantu melalui halaman ini atau email dukungan yang tercantum di Pengaturan akun.',
      },
    ],
  },
  terms: {
    title: 'Syarat & Ketentuan',
    subtitle: 'Ketentuan penggunaan NYX',
    blocks: [
      {
        heading: 'Pemesanan',
        text: 'Tiket yang dipesan berlaku untuk jadwal dan kelas yang dipilih. Perubahan jadwal atau rute mengikuti ketersediaan armada dan kebijakan operator pelayaran.',
      },
      {
        heading: 'Penumpang',
        text: 'Data penumpang harus sesuai identitas resmi. Penumpang di bawah umur didampingi penanggung jawab yang sah.',
      },
      {
        heading: 'Pembatalan & Refund',
        text: 'Kebijakan pembatalan dan pengembalian dana mengikuti ketentuan masing-masing operator pelayaran dan akan diinformasikan sebelum pembayaran.',
      },
      {
        heading: 'Force Majeure',
        text: 'Keterlambatan atau pembatalan akibat cuaca, kondisi laut, atau kebijakan pelabuhan menjadi tanggung jawab operator sesuai regulasi yang berlaku.',
      },
    ],
  },
  qna: {
    title: 'Tanya Jawab',
    subtitle: 'Pertanyaan yang sering diajukan',
    faq: [
      {
        q: 'Bagaimana cara memesan tiket?',
        a: 'Buka tab Pesan, pilih rute, tanggal, dan jadwal kapal, lalu lengkapi data penumpang dan pilih kelas tiket.',
      },
      {
        q: 'Apakah tiket bisa diubah setelah dipesan?',
        a: 'Perubahan jadwal atau rute bergantung pada ketersediaan dan kebijakan operator. Hubungi pusat bantuan untuk bantuan lebih lanjut.',
      },
      {
        q: 'Bagaimana cara menggunakan poin member?',
        a: 'Poin yang terkumpul otomatis ditambahkan setelah tiket lunas. Buka Detail Promo untuk menukar poin menjadi kupon tiket gratis, lalu gunakan kupon saat memesan di tab Pesan.',
      },
      {
        q: 'Apa yang harus dibawa saat check-in?',
        a: 'Bawa e-tiket dan identitas resmi yang sesuai dengan data penumpang yang dipesan.',
      },
    ],
  },
  coupon: {
    title: 'Kupon Saya',
    subtitle: 'Tukar poin menjadi kupon tiket',
  },
};

const REDEMPTION_STATUS: Record<PromoRedemption['status'], { label: string; color: string }> = {
  issued: { label: 'Siap dipakai', color: Colors.success },
  used: { label: 'Terpakai', color: Colors.textSecondary },
  expired: { label: 'Kedaluwarsa', color: Colors.textSecondary },
  revoked: { label: 'Dibatalkan', color: Colors.error },
};

function isUsable(r: PromoRedemption): boolean {
  return (
    r.status === 'issued' &&
    (!r.expires_at || new Date(r.expires_at).getTime() > Date.now())
  );
}

// Halaman "Kupon Saya" — daftar redemption asli dari server, dengan
// tombol Pakai yang membawa kupon ke tab Pesan (auto-terpilih saat
// booking → total 0 → bayar langsung lunas tanpa gateway).
function CouponScreen() {
  const [items, setItems] = useState<
    { red: PromoRedemption; promo?: Promo }[] | null
  >(null);

  const load = useCallback(async () => {
    try {
      const [res, promos] = await Promise.all([
        PromotionService.myRedemptions(),
        PromotionService.list().catch(() => [] as Promo[]),
      ]);
      const map = new Map(promos.map((p) => [p.id, p]));
      setItems(
        [...res.redemptions]
          .sort((a, b) => Number(isUsable(b)) - Number(isUsable(a)))
          .map((red) => ({ red, promo: map.get(red.promo_id) })),
      );
    } catch {
      setItems([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (items === null) {
    return <LoadingView />;
  }

  const usableCount = items.filter((i) => isUsable(i.red)).length;

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {items.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="pricetag-outline" size={30} color={Colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>Belum ada kupon</Text>
            <Text style={styles.emptyDesc}>
              Tukar poin member menjadi kupon tiket gratis lewat halaman Promo
            </Text>
          </View>
        ) : (
          <>
            {usableCount > 0 ? (
              <Text style={styles.sectionHint}>
                {usableCount} kupon siap dipakai — pilih lalu pesan tiket di tab Pesan
              </Text>
            ) : null}
            {items.map(({ red, promo }, i) => {
              const usable = isUsable(red);
              const status = REDEMPTION_STATUS[red.status];
              return (
                <FadeSlideIn key={red.id} beginY={14} delay={Math.min(i, 6) * 50}>
                  <View style={[styles.card, !usable && styles.cardMuted]}>
                    <View style={styles.cardTop}>
                      <View style={styles.cardIcon}>
                        <Ionicons
                          name="ticket-outline"
                          size={20}
                          color={usable ? Colors.primary : Colors.textSecondary}
                        />
                      </View>
                      <View style={styles.cardInfo}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {promo?.title ?? 'Kupon Promo'}
                        </Text>
                        <Text style={styles.cardSub}>
                          Kelas {red.class}
                          {promo?.tag ? ` • ${promo.tag}` : ''}
                        </Text>
                      </View>
                      <Text style={[styles.cardStatus, { color: status.color }]}>
                        {status.label}
                      </Text>
                    </View>
                    {red.expires_at ? (
                      <Text style={styles.cardExpiry}>
                        Berlaku sampai{' '}
                        {new Date(red.expires_at).toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        })}
                      </Text>
                    ) : null}
                    {usable ? (
                      <Pressable
                        style={styles.useBtn}
                        onPress={() => {
                          setPendingRedemption(red.id);
                          router.push('/pesan');
                        }}
                      >
                        <Text style={styles.useBtnText}>Pakai</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </FadeSlideIn>
              );
            })}
          </>
        )}
      </ScrollView>
    </LinearGradient>
  );
}

export default function InfoScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { ready, session } = useAuth();
  const page = INFO_PAGES[slug ?? ''] ?? null;

  useHeader({
    title: page?.title ?? 'Informasi',
    subtitle: page?.subtitle,
    leading: <HeaderBackButton />,
  });

  React.useEffect(() => {
    if (ready && !session) {
      router.replace('/auth');
    }
  }, [ready, session]);

  if (!ready || !session) {
    return (
      <LoadingView />
    );
  }

  if (slug === 'coupon') {
    return <CouponScreen />;
  }

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {!page ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>Halaman tidak ditemukan</Text>
          </View>
        ) : page.empty ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name={page.empty.icon} size={30} color={Colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>{page.empty.title}</Text>
            <Text style={styles.emptyDesc}>{page.empty.desc}</Text>
          </View>
        ) : (
          <>
            {page.blocks?.map((block, i) => (
              <FadeSlideIn key={i} beginY={14} delay={i * 60}>
                <View style={styles.card}>
                  {block.heading ? (
                    <Text style={styles.cardHeading}>{block.heading}</Text>
                  ) : null}
                  <Text style={styles.cardText}>{block.text}</Text>
                </View>
              </FadeSlideIn>
            ))}
            {page.faq?.map((item, i) => (
              <FadeSlideIn key={`faq-${i}`} beginY={14} delay={i * 60}>
                <View style={styles.card}>
                  <Text style={styles.cardHeading}>{item.q}</Text>
                  <Text style={styles.cardText}>{item.a}</Text>
                </View>
              </FadeSlideIn>
            ))}
          </>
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
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
  },
  cardHeading: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 6,
  },
  cardText: {
    fontSize: FontSize.md,
    lineHeight: 22,
    color: Colors.textPrimary,
  },
  empty: {
    alignItems: 'center',
    paddingTop: 80,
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
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 6,
  },
  emptyDesc: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  sectionHint: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  cardMuted: {
    opacity: 0.55,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.lg,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: {
    flex: 1,
  },
  cardTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  cardSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  cardStatus: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
  },
  cardExpiry: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 10,
  },
  useBtn: {
    marginTop: 12,
    backgroundColor: Colors.primary,
    borderRadius: Radius.lg,
    paddingVertical: 10,
    alignItems: 'center',
  },
  useBtnText: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.surfaceWhite,
  },
});
