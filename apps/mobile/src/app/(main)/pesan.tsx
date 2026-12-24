import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useHeader } from '../../lib/header';
import { Colors, FontSize, FontWeight, Radius, Spacing } from '../../lib/theme';
import {
  ConfirmDialog,
  CustomDatePicker,
  FadeSlideIn,
  PickerModal,
  SectionTitle,
  showPopup,
  type PickerOption,
} from '../../components/app-ui';
import SchedulePickerModal from '../../components/SchedulePickerModal';
import { formatIDR } from '../../lib/trips';
import {
  TripService,
  classesOfSchedules,
  type FerryRoute,
  type SailingSlot,
} from '../../services/trip.service';
import { BookingService, prewarmPayment } from '../../services/booking.service';
import { consumeBookingFormReset } from '../../lib/bookingFormReset';
import { consumePendingRedemption } from '../../lib/pendingRedemption';
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated';
import { tabBarOnScroll } from '../../lib/tabBarScroll';
import {
  PromotionService,
  type Promo,
  type PromoRedemption,
} from '../../services/promotion.service';

const TITLES = ['Tuan', 'Nyonya'] as const;
const COUNTRIES = [
  'Indonesia',
  'Malaysia',
  'Singapura',
  'Australia',
  'Timor Leste',
  'Papua Nugini',
  'Filipina',
  'Thailand',
  'Vietnam',
  'China',
  'Jepang',
  'Korea Selatan',
  'India',
  'Arab Saudi',
  'Uni Emirat Arab',
  'Amerika Serikat',
  'Belanda',
  'Lainnya',
];

type Title = (typeof TITLES)[number];
type SchedulePickerTarget = 'dep' | 'ret';

interface Passenger {
  title: Title;
  name: string;
  nationality: string;
  passport: string;
}

const newAdult = (): Passenger => ({
  title: 'Tuan',
  name: '',
  nationality: 'Indonesia',
  passport: '',
});
const newChild = (): Passenger => ({
  title: 'Nyonya',
  name: '',
  nationality: 'Indonesia',
  passport: '',
});

function Chip({
  label,
  sub,
  active,
  onPress,
}: {
  label: string;
  sub?: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]} numberOfLines={1}>
        {label}
      </Text>
      {sub ? (
        <Text style={[styles.chipSub, active && styles.chipSubActive]} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}

function DropdownField({
  label,
  value,
  onPress,
}: {
  label: string;
  value: string;
  onPress: () => void;
}) {
  return (
    <View>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable onPress={onPress} style={styles.dropdown}>
        <Text style={styles.dropdownValue} numberOfLines={1}>
          {value}
        </Text>
        <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
      </Pressable>
    </View>
  );
}

function PassengerForm({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Passenger;
  onChange: (patch: Partial<Passenger>) => void;
}) {
  const [picker, setPicker] = useState<'title' | 'nationality' | null>(null);
  const showPassport = value.nationality !== 'Indonesia';

  const pickerConfig = {
    title: {
      title: 'Panggilan',
      options: TITLES.map((t) => ({ id: t, label: t })),
      selectedId: value.title,
      onSelect: (o: PickerOption) => onChange({ title: o.id as Title }),
      searchable: false,
      presentation: 'sheet' as const,
    },
    nationality: {
      title: 'Kewarganegaraan',
      options: COUNTRIES.map((c) => ({ id: c, label: c })),
      selectedId: value.nationality,
      onSelect: (o: PickerOption) => onChange({ nationality: o.id }),
      searchable: true,
      searchPlaceholder: 'Cari negara',
      presentation: 'screen' as const,
    },
  } as const;

  const active = picker ? pickerConfig[picker] : null;

  return (
    <View style={styles.paxCard}>
      <View style={styles.paxHeader}>
        <Ionicons name="person-outline" size={16} color={Colors.primary} />
        <Text style={styles.paxTitle}>{label}</Text>
      </View>

      <DropdownField
        label="Panggilan"
        value={value.title}
        onPress={() => setPicker('title')}
      />
      <DropdownField
        label="Kewarganegaraan"
        value={value.nationality}
        onPress={() => setPicker('nationality')}
      />

      <Text style={styles.fieldLabel}>Nama Lengkap</Text>
      <TextInput
        style={styles.input}
        value={value.name}
        onChangeText={(name) => onChange({ name })}
        placeholder="Nama sesuai identitas"
        placeholderTextColor={Colors.textSecondary}
      />

      {showPassport ? (
        <>
          <Text style={styles.fieldLabel}>No. Passport</Text>
          <TextInput
            style={styles.input}
            value={value.passport}
            onChangeText={(passport) => onChange({ passport })}
            placeholder="Nomor passport"
            placeholderTextColor={Colors.textSecondary}
            autoCapitalize="characters"
          />
        </>
      ) : null}

      {active ? (
        <PickerModal
          visible={picker !== null}
          title={active.title}
          options={active.options}
          selectedId={active.selectedId}
          onSelect={active.onSelect}
          onClose={() => setPicker(null)}
          searchPlaceholder={
            'searchPlaceholder' in active ? active.searchPlaceholder : 'Cari'
          }
          searchable={active.searchable}
          presentation={active.presentation}
        />
      ) : null}
    </View>
  );
}

export default function PesanScreen() {
  const tabScrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      tabBarOnScroll(e.contentOffset.y);
    },
  });

  useHeader({
    title: 'Pesan Tiket',
    subtitle: 'Pilih rute, jadwal, dan penumpang',
  });

  const params = useLocalSearchParams<{ routeId?: string }>();
  const [routeId, setRouteId] = useState<string | null>(null);
  const [routePickerVisible, setRoutePickerVisible] = useState(false);
  const [routes, setRoutes] = useState<FerryRoute[]>([]);
  const [routesLoading, setRoutesLoading] = useState(true);
  const [depDate, setDepDate] = useState<Date | null>(null);
  const [retDate, setRetDate] = useState<Date | null>(null);
  const [depSchedule, setDepSchedule] = useState<SailingSlot | null>(null);
  const [retSchedule, setRetSchedule] = useState<SailingSlot | null>(null);
  const [schedPicker, setSchedPicker] = useState<SchedulePickerTarget | null>(null);
  const [adults, setAdults] = useState<Passenger[]>([newAdult()]);
  const [kids, setKids] = useState<Passenger[]>([]);
  const [cabinClass, setCabinClass] = useState('');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [promoTitles, setPromoTitles] = useState<Record<string, string>>({});
  const [promoRules, setPromoRules] = useState<Record<string, Promo>>({});
  const [redemptions, setRedemptions] = useState<PromoRedemption[]>([]);
  const [redemptionsReady, setRedemptionsReady] = useState(false);
  const [redemptionId, setRedemptionId] = useState<string | null>(null);
  const [couponPicker, setCouponPicker] = useState(false);
  const [booking, setBooking] = useState(false);
  const isFocused = useIsFocused();

  const refreshRedemptions = useCallback(async () => {
    try {
      const res = await PromotionService.myRedemptions();
      const now = Date.now();
      setRedemptions(
        res.redemptions.filter(
          (r) =>
            r.status === 'issued' &&
            (!r.expires_at || new Date(r.expires_at).getTime() > now),
        ),
      );
    } catch {
      // keep last known redemptions on transient failure
    } finally {
      setRedemptionsReady(true);
    }
  }, []);

  const refreshRoutes = useCallback(async (force = false) => {
    try {
      const r = await TripService.getRoutes({ force });
      setRoutes(r);
      const all = r.flatMap((rt) => rt.schedules);
      setDepSchedule((cur) => (cur ? all.find((s) => s.id === cur.id) ?? null : null));
      setRetSchedule((cur) => (cur ? all.find((s) => s.id === cur.id) ?? null : null));
    } catch {
      // keep last known routes on transient failure
    } finally {
      setRoutesLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => refreshRoutes(false));
    void Promise.resolve().then(refreshRedemptions);
    PromotionService.list()
      .then((list: Promo[]) => {
        if (cancelled) return;
        setPromoTitles(Object.fromEntries(list.map((p) => [p.id, p.title])));
        setPromoRules(Object.fromEntries(list.map((p) => [p.id, p])));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [refreshRoutes, refreshRedemptions]);

  useEffect(() => {
    const incoming = params.routeId;
    if (!incoming) return;
    if (routes.length > 0 && !routes.some((r) => r.id === incoming)) return;
    void Promise.resolve().then(() => {
      setRouteId((prev) => {
        if (prev === incoming) return prev;
        setDepSchedule(null);
        setRetSchedule(null);
        return incoming;
      });
    });
  }, [params.routeId, routes]);

  const routeOptions: PickerOption[] = useMemo(
    () =>
      routes.map((r) => ({
        id: r.id,
        label: `${r.from} → ${r.to}`,
        sub: r.schedules[0]
          ? `Mulai ${formatIDR(r.schedules[0].price)} • ${r.schedules.length} jadwal`
          : undefined,
      })),
    [routes],
  );

  const route: FerryRoute | null = routes.find((r) => r.id === routeId) ?? null;
  const reverseRoute =
    route != null
      ? routes.find((r) => r.from === route.to && r.to === route.from) ?? null
      : null;
  const schedulesFor = useCallback(
    (r: FerryRoute | null, date: Date | null): SailingSlot[] => {
      if (!r || !date) return [];
      const dow = date.getDay();
      return r.schedules.filter(
        (s) =>
          !s.days_of_week ||
          s.days_of_week.length === 0 ||
          s.days_of_week.includes(dow),
      );
    },
    [],
  );
  const depSchedules = schedulesFor(route, depDate);
  const retSchedules = schedulesFor(reverseRoute ?? route, retDate);
  // Kelas = data dari class_prices/capacity jadwal terpilih. Untuk
  // roundtrip, kelas harus ada di KEDUA leg (server juga menolak kalau
  // salah satu leg tidak punya kelas itu).
  const classOptions = useMemo(() => {
    const pick = (list: SailingSlot[]) => classesOfSchedules(list);
    let list: string[];
    if (depSchedule && retSchedule) {
      const dep = new Set(pick([depSchedule]));
      list = pick([retSchedule]).filter((c) => dep.has(c));
    } else if (depSchedule) {
      list = pick([depSchedule]);
    } else {
      const src = route
        ? [...route.schedules, ...(reverseRoute?.schedules ?? [])]
        : routes.flatMap((r) => r.schedules);
      list = pick(src);
    }
    return list.length > 0 ? list : ['Ekonomi'];
  }, [depSchedule, retSchedule, route, reverseRoute, routes]);
  // Kelas efektif: kalau pilihan user tidak ada di opsi (ganti rute/jadwal),
  // fallback ke opsi pertama — tanpa effect setState. Harus dideklarasikan
  // SEBELUM unitPrice/legTotal di bawah (const TDZ).
  const activeClass = classOptions.includes(cabinClass)
    ? cabinClass
    : (classOptions[0] ?? '');
  const totalPax = adults.length + kids.length;
  const unitPrice = (s: SailingSlot | null) =>
    s ? s.class_prices?.[activeClass] || s.price : 0;
  const legTotal = unitPrice(depSchedule) + (retDate ? unitPrice(retSchedule) : 0);
  const total = legTotal * totalPax;
  const isRoundtrip = retDate !== null;

  const selectRoute = (option: PickerOption) => {
    setRouteId(option.id);
    setDepSchedule(null);
    setRetSchedule(null);
  };

  const patchPassenger = (
    kind: 'adult' | 'kid',
    idx: number,
    patch: Partial<Passenger>,
  ) => {
    const setter = kind === 'adult' ? setAdults : setKids;
    setter((list) => list.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const canBook =
    route !== null &&
    depDate !== null &&
    depSchedule !== null &&
    (!retDate || retSchedule !== null);
  // Diskon kupon dihitung dari snapshot di redemption (server tetap
  // menghitung ulang total authoritative saat hold).
  const selectedRedemption = redemptionId
    ? redemptions.find((r) => r.id === redemptionId)
    : undefined;
  const couponDiscount = (() => {
    const red = selectedRedemption;
    if (
      !red ||
      red.benefit_type !== 'discount' ||
      !red.discount_type ||
      red.discount_value == null
    ) {
      return 0;
    }
    const d =
      red.discount_type === 'percent'
        ? (total * red.discount_value) / 100
        : red.discount_value;
    return Math.min(Math.max(d, 0), total);
  })();
  const effectiveTotal = redemptionId
    ? selectedRedemption?.benefit_type === 'discount'
      ? Math.max(0, Math.round(total - couponDiscount))
      : 0
    : total;

  const resetBooking = useCallback((opts?: { silent?: boolean }) => {
    setShowResetConfirm(false);
    setRouteId(null);
    setDepDate(null);
    setRetDate(null);
    setDepSchedule(null);
    setRetSchedule(null);
    setSchedPicker(null);
    setAdults([newAdult()]);
    setKids([]);
    setCabinClass(''); // activeClass fallback ke classOptions[0]
    setRedemptionId(null);
    if (!opts?.silent) {
      showPopup({
        type: 'info',
        title: 'Form Direset',
        message: 'Semua pilihan rute, jadwal, dan penumpang telah dikosongkan.',
      });
    }
  }, []);

  // Harga per kelas ditampilkan di chip — total kedua leg per penumpang,
  // supaya perbedaan harga antar kelas terlihat sebelum dipilih.
  const classPriceLabel = (c: string): string | undefined => {
    const legs = [depSchedule, retDate ? retSchedule : null].filter(
      (s): s is SailingSlot => s !== null,
    );
    if (legs.length === 0) return undefined;
    const sum = legs.reduce(
      (t, s) => t + (s.class_prices?.[c] || s.price),
      0,
    );
    return `${formatIDR(sum)} / pax`;
  };

  // Kupon dipilih di halaman "Kupon Saya" → bawa ke sini dan auto-apply:
  // kelas ikut disesuaikan agar redemption langsung valid saat hold.
  useEffect(() => {
    if (!redemptionsReady) return;
    const pendingId = consumePendingRedemption();
    if (!pendingId) return;
    const red = redemptions.find((r) => r.id === pendingId);
    if (!red) return;
    void Promise.resolve().then(() => {
      if (classOptions.includes(red.class)) {
        setCabinClass(red.class);
        setRedemptionId(red.id);
      } else {
        showPopup({
          type: 'info',
          title: 'Kelas Tidak Cocok',
          message: `Kupon ini hanya berlaku untuk kelas ${red.class}.`,
        });
      }
    });
  }, [redemptionsReady, redemptions, classOptions]);

  useFocusEffect(
    useCallback(() => {
      void refreshRedemptions();
      if (consumeBookingFormReset()) {
        resetBooking({ silent: true });
      }
      // Always refresh remaining seat counts when returning to Pesan screen
      void refreshRoutes(true);
    }, [resetBooking, refreshRedemptions, refreshRoutes]),
  );

  const isPassengerComplete = (p: Passenger) =>
    p.name.trim().length > 0 &&
    (p.nationality === 'Indonesia' || p.passport.trim().length > 0);

  const toISODate = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;

  const formatDateLabel = (d: Date | null) =>
    d
      ? d.toLocaleDateString('id-ID', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : '-';

  const handleBook = async () => {
    if (!canBook || !route || !depSchedule || !depDate || booking) return;

    const incomplete: string[] = [];
    adults.forEach((p, i) => {
      if (!isPassengerComplete(p)) incomplete.push(`Dewasa ${i + 1}`);
    });
    kids.forEach((p, i) => {
      if (!isPassengerComplete(p)) incomplete.push(`Anak ${i + 1}`);
    });

    if (incomplete.length > 0) {
      showPopup({
        type: 'error',
        title: 'Data Belum Lengkap',
        message: `Lengkapi data untuk: ${incomplete.join(', ')}`,
      });
      return;
    }

    const passengers = [...adults, ...kids].map((p) => ({
      title: p.title,
      name: p.name.trim(),
      nationality: p.nationality,
      passport:
        p.nationality === 'Indonesia' ? '' : p.passport.trim(),
    }));

    // Validasi cepat aturan promo di client — server tetap mengecek ulang
    // saat hold (promo bisa di-cut setelah halaman ini dibuka).
    if (redemptionId) {
      const red = redemptions.find((r) => r.id === redemptionId);
      const promo = red ? promoRules[red.promo_id] : undefined;
      const maxPax = promo?.max_passengers ?? 0;
      const allowedTrips = promo?.trip_types ?? [];
      if (maxPax > 0 && passengers.length > maxPax) {
        showPopup({
          type: 'error',
          title: 'Kupon Tidak Mencukupi',
          message: `Kupon ini maksimal untuk ${maxPax} penumpang. Kurangi jumlah penumpang atau lepas kupon.`,
        });
        return;
      }
      if (
        allowedTrips.length > 0 &&
        !allowedTrips.includes(isRoundtrip ? 'roundtrip' : 'oneway')
      ) {
        showPopup({
          type: 'error',
          title: 'Kupon Tidak Berlaku',
          message: 'Kupon ini tidak berlaku untuk tipe perjalanan yang dipilih. Lepas kupon untuk melanjutkan.',
        });
        return;
      }
    }

    setBooking(true);
    try {
      const held = await BookingService.hold({
        sailing_id: depSchedule.id,
        departure_date: toISODate(depDate),
        trip_type: isRoundtrip ? 'roundtrip' : 'oneway',
        class: activeClass,
        passengers,
        ...(redemptionId ? { redemption_id: redemptionId } : {}),
        ...(retDate && retSchedule
          ? {
              return_sailing_id: retSchedule.id,
              return_departure_date: toISODate(retDate),
            }
          : {}),
      });
      void refreshRedemptions();
      resetBooking({ silent: true });
      void refreshRoutes(true);
      showPopup({
        type: 'info',
        title: 'Pemesanan tersimpan',
        message: 'Lanjutkan pembayaran atau cek tab Riwayat (batas 30 menit)',
      });
      prewarmPayment(held.id);
      router.push({ pathname: '/payment/[id]', params: { id: held.id } });
    } catch (e) {
      // Refresh seat counts immediately on hold failure (e.g. sold out race)
      void refreshRoutes(true);
      showPopup({
        type: 'error',
        title: 'Pemesanan Gagal',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi.',
      });
    } finally {
      setBooking(false);
    }
  };

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={tabScrollHandler}
          keyboardShouldPersistTaps="handled"
        >
          <FadeSlideIn beginY={14} active={isFocused}>
            <SectionTitle>Rute</SectionTitle>
            <Pressable
              onPress={() => setRoutePickerVisible(true)}
              style={styles.routeField}
            >
              <View style={styles.routeFieldIcon}>
                <Ionicons name="boat-outline" size={18} color={Colors.primary} />
              </View>
              <View style={styles.routeFieldText}>
                {route ? (
                  <>
                    <Text style={styles.routeFieldTitle} numberOfLines={1}>
                      {route.from} → {route.to}
                    </Text>
                    <Text style={styles.routeFieldSub}>
                      Mulai {formatIDR(route.schedules[0]?.price ?? 0)} per penumpang
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.routeFieldTitleMuted}>
                      {routesLoading ? 'Memuat rute…' : 'Pilih rute keberangkatan'}
                    </Text>
                    <Text style={styles.routeFieldSub}>Dari pelabuhan asal ke tujuan</Text>
                  </>
                )}
              </View>
              <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
            </Pressable>
          </FadeSlideIn>

          <FadeSlideIn beginY={14} active={isFocused} delay={60}>
            <SectionTitle>Tanggal</SectionTitle>
            <View style={styles.fieldStack}>
              <CustomDatePicker
                label="Keberangkatan"
                placeholder="Pilih tanggal berangkat"
                value={depDate}
                minDate={new Date()}
                style={styles.pickerFlush}
                onChange={(d) => {
                  setDepDate(d);
                  setDepSchedule(null);
                  if (retDate && d > retDate) {
                    setRetDate(null);
                    setRetSchedule(null);
                  }
                }}
              />
              <CustomDatePicker
                label="Kepulangan (opsional)"
                placeholder="Tambah tanggal pulang"
                value={retDate}
                minDate={depDate ?? new Date()}
                style={styles.pickerFlush}
                onChange={(d) => {
                  setRetDate(d);
                  setRetSchedule(null);
                }}
                onClear={
                  retDate
                    ? () => {
                        setRetDate(null);
                        setRetSchedule(null);
                      }
                    : undefined
                }
              />
            </View>
          </FadeSlideIn>

          <FadeSlideIn beginY={14} active={isFocused} delay={120}>
            <SectionTitle>Jadwal</SectionTitle>
            <View style={styles.card}>
              <Pressable
                onPress={() => depDate && setSchedPicker('dep')}
                disabled={!depDate}
                style={[styles.schedRow, !depDate && styles.schedRowDisabled]}
              >
                <View style={styles.schedText}>
                  <Text style={styles.schedLabel}>Keberangkatan</Text>
                  {depSchedule ? (
                    <>
                      <Text style={styles.schedValue}>
                        {depSchedule.depart} – {depSchedule.arrive}
                      </Text>
                      <Text style={styles.schedSub} numberOfLines={1}>
                        {[depSchedule.carrier, depSchedule.duration]
                          .filter(Boolean)
                          .join(' • ')}
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.schedPlaceholder}>
                      {depDate ? 'Pilih jam berangkat' : 'Pilih tanggal dulu'}
                    </Text>
                  )}
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
              </Pressable>
              {retDate ? (
                <>
                  <View style={styles.schedDivider} />
                  <Pressable
                    onPress={() => setSchedPicker('ret')}
                    style={styles.schedRow}
                  >
                    <View style={styles.schedText}>
                      <Text style={styles.schedLabel}>Kepulangan</Text>
                      {retSchedule ? (
                        <>
                          <Text style={styles.schedValue}>
                            {retSchedule.depart} – {retSchedule.arrive}
                          </Text>
                          <Text style={styles.schedSub} numberOfLines={1}>
                            {[retSchedule.carrier, retSchedule.duration]
                              .filter(Boolean)
                              .join(' • ')}
                          </Text>
                        </>
                      ) : (
                        <Text style={styles.schedPlaceholder}>
                          Pilih jam pulang
                        </Text>
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
                  </Pressable>
                </>
              ) : null}
            </View>
            {depDate && depSchedules.length === 0 ? (
              <Text style={styles.scheduleEmpty}>
                Tidak ada jadwal untuk tanggal ini
              </Text>
            ) : null}
            {retDate && retSchedules.length === 0 ? (
              <Text style={styles.scheduleEmpty}>
                Tidak ada jadwal pulang untuk tanggal ini
              </Text>
            ) : null}
          </FadeSlideIn>

          <FadeSlideIn beginY={14} active={isFocused} delay={180}>
            <SectionTitle>Penumpang</SectionTitle>
            <View style={styles.card}>
              <View style={styles.stepperRow}>
                <View>
                  <Text style={styles.stepperLabel}>Dewasa</Text>
                  <Text style={styles.stepperSub}>Usia 12 tahun ke atas</Text>
                </View>
                <View style={styles.stepper}>
                  <Pressable
                    onPress={() => setAdults((l) => (l.length > 1 ? l.slice(0, -1) : l))}
                    style={[styles.stepBtn, adults.length <= 1 && styles.stepBtnDisabled]}
                    disabled={adults.length <= 1}
                  >
                    <Ionicons name="remove" size={18} color={Colors.darkNavy} />
                  </Pressable>
                  <Text style={styles.stepCount}>{adults.length}</Text>
                  <Pressable onPress={() => setAdults((l) => [...l, newAdult()])} style={styles.stepBtn}>
                    <Ionicons name="add" size={18} color={Colors.darkNavy} />
                  </Pressable>
                </View>
              </View>
            </View>
            {adults.map((p, i) => (
              <PassengerForm
                key={`adult-${i}`}
                label={`Dewasa ${i + 1}`}
                value={p}
                onChange={(patch) => patchPassenger('adult', i, patch)}
              />
            ))}

            <View style={styles.card}>
              <View style={styles.stepperRow}>
                <View>
                  <Text style={styles.stepperLabel}>Anak-anak</Text>
                  <Text style={styles.stepperSub}>Usia 3 – 11 tahun</Text>
                </View>
                <View style={styles.stepper}>
                  <Pressable
                    onPress={() => setKids((l) => (l.length > 0 ? l.slice(0, -1) : l))}
                    style={[styles.stepBtn, kids.length <= 0 && styles.stepBtnDisabled]}
                    disabled={kids.length <= 0}
                  >
                    <Ionicons name="remove" size={18} color={Colors.darkNavy} />
                  </Pressable>
                  <Text style={styles.stepCount}>{kids.length}</Text>
                  <Pressable onPress={() => setKids((l) => [...l, newChild()])} style={styles.stepBtn}>
                    <Ionicons name="add" size={18} color={Colors.darkNavy} />
                  </Pressable>
                </View>
              </View>
            </View>
            {kids.map((p, i) => (
              <PassengerForm
                key={`kid-${i}`}
                label={`Anak ${i + 1}`}
                value={p}
                onChange={(patch) => patchPassenger('kid', i, patch)}
              />
            ))}
          </FadeSlideIn>

          <FadeSlideIn beginY={14} active={isFocused} delay={240}>
            <SectionTitle>Kelas</SectionTitle>
            <View style={styles.chipRowWrap}>
              {classOptions.map((c) => (
                <Chip
                  key={c}
                  label={c}
                  sub={classPriceLabel(c)}
                  active={activeClass === c}
                  onPress={() => {
                    // Kupon terikat ke satu kelas — ganti kelas berarti
                    // kupon dilepas supaya tidak nyangkut mismatch.
                    if (redemptionId && c !== activeClass) {
                      setRedemptionId(null);
                      showPopup({
                        type: 'info',
                        title: 'Kupon Dilepas',
                        message: 'Kupon hanya berlaku untuk satu kelas. Pilih lagi kupon yang sesuai setelah mengganti kelas.',
                      });
                    }
                    setCabinClass(c);
                  }}
                />
              ))}
            </View>
          </FadeSlideIn>

          {redemptions.length > 0 ? (
            <FadeSlideIn beginY={14} active={isFocused} delay={360}>
              <SectionTitle>Kupon Promo</SectionTitle>
              <Pressable
                style={styles.dropdown}
                onPress={() => setCouponPicker(true)}
              >
                <Ionicons
                  name="ticket-outline"
                  size={18}
                  color={selectedRedemption ? Colors.primary : Colors.textSecondary}
                  style={{ marginRight: 10 }}
                />
                <Text
                  style={[
                    styles.dropdownValue,
                    !selectedRedemption && { color: Colors.textSecondary },
                  ]}
                  numberOfLines={1}
                >
                  {selectedRedemption
                    ? `${promoTitles[selectedRedemption.promo_id] ?? 'Kupon'} • ${selectedRedemption.class}`
                    : 'Pilih kupon (opsional)'}
                </Text>
                <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
              </Pressable>
              <PickerModal
                visible={couponPicker}
                title="Pilih Kupon"
                presentation="screen"
                searchable={false}
                options={[
                  { id: '', label: 'Tanpa kupon' },
                  ...redemptions.map((red) => ({
                    id: red.id,
                    label: promoTitles[red.promo_id] ?? 'Kupon',
                    sub: `Kelas ${red.class}${red.class !== activeClass ? ' — tidak cocok dengan kelas terpilih' : ''}`,
                  })),
                ]}
                selectedId={redemptionId ?? ''}
                onSelect={(opt) => {
                  setCouponPicker(false);
                  if (!opt.id) {
                    setRedemptionId(null);
                    return;
                  }
                  const red = redemptions.find((r) => r.id === opt.id);
                  if (red && red.class !== activeClass) {
                    showPopup({
                      type: 'info',
                      title: 'Kelas Tidak Cocok',
                      message: `Kupon ini hanya berlaku untuk kelas ${red.class}.`,
                    });
                    return;
                  }
                  setRedemptionId(opt.id);
                }}
                onClose={() => setCouponPicker(false)}
              />
            </FadeSlideIn>
          ) : null}

          <FadeSlideIn beginY={14} active={isFocused} delay={420}>
            <SectionTitle>Ringkasan</SectionTitle>
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Rute</Text>
                <Text style={styles.summaryValue}>
                  {route ? `${route.from} → ${route.to}` : 'Belum dipilih'}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Tanggal</Text>
                <Text style={styles.summaryValue}>
                  {depDate ? formatDateLabel(depDate) : '-'}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Jadwal</Text>
                <Text style={styles.summaryValue}>
                  {depSchedule
                    ? `${depSchedule.depart} – ${depSchedule.arrive}`
                    : '--:--'}
                </Text>
              </View>
              {retDate ? (
                <>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Pulang</Text>
                    <Text style={styles.summaryValue}>
                      {formatDateLabel(retDate)}
                    </Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Jadwal pulang</Text>
                    <Text style={styles.summaryValue}>
                      {retSchedule
                        ? `${retSchedule.depart} – ${retSchedule.arrive}`
                        : '--:--'}
                    </Text>
                  </View>
                </>
              ) : null}
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Penumpang</Text>
                <Text style={styles.summaryValue}>
                  {totalPax > 0
                    ? `${adults.length} dewasa${kids.length > 0 ? `, ${kids.length} anak` : ''}`
                    : '-'}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Kelas</Text>
                <Text style={styles.summaryValue}>{activeClass}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Tipe</Text>
                <Text style={styles.summaryValue}>
                  {isRoundtrip ? 'Pergi – pulang' : 'Pergi saja'}
                </Text>
              </View>
              {couponDiscount > 0 ? (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>Diskon kupon</Text>
                  <Text style={[styles.summaryValue, { color: Colors.success }]}>
                    -{formatIDR(Math.round(couponDiscount))}
                  </Text>
                </View>
              ) : null}
              <View style={styles.summaryDivider} />
              <View style={styles.summaryRow}>
                <Text style={styles.summaryTotalLabel}>Estimasi Total</Text>
                <Text style={styles.summaryTotalValue}>
                  {redemptionId && selectedRedemption?.benefit_type !== 'discount'
                    ? 'Gratis (poin)'
                    : formatIDR(effectiveTotal)}
                </Text>
              </View>
            </View>

            <View style={styles.ctaRow}>
              <Pressable
                onPress={() => setShowResetConfirm(true)}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelText}>Batal</Text>
              </Pressable>
              <Pressable
                onPress={handleBook}
                disabled={!canBook || booking}
                style={[styles.cta, styles.ctaFlex, (!canBook || booking) && styles.ctaDisabled]}
              >
                <Text style={styles.ctaText}>
                  {booking ? 'Memproses…' : 'Lanjut ke Pembayaran'}
                </Text>
              </Pressable>
            </View>
            {!canBook ? (
              <Text style={styles.ctaHint}>
                {!route
                  ? 'Pilih rute untuk melanjutkan pemesanan'
                  : !depDate || !depSchedule || (retDate && !retSchedule)
                    ? 'Pilih tanggal & jadwal kapal'
                    : 'Lengkapi data penumpang'}
              </Text>
            ) : null}
          </FadeSlideIn>
        </Animated.ScrollView>
      </KeyboardAvoidingView>

      <ConfirmDialog
        visible={showResetConfirm}
        title="Reset Pilihan?"
        message="Semua rute, jadwal, data penumpang, dan preferensi akan dikosongkan."
        confirmText="Ya, Reset"
        cancelText="Kembali"
        onConfirm={() => resetBooking()}
        onCancel={() => setShowResetConfirm(false)}
      />

      <PickerModal
        visible={routePickerVisible}
        title="Pilih Rute"
        options={routeOptions}
        selectedId={routeId}
        onSelect={selectRoute}
        onClose={() => setRoutePickerVisible(false)}
        searchPlaceholder="Cari pelabuhan, mis. Balohan"
      />

      <SchedulePickerModal
        visible={schedPicker === 'dep'}
        title="Pilih Jadwal Keberangkatan"
        date={depDate}
        schedules={depSchedules}
        cabinClass={activeClass}
        minQty={Math.max(totalPax, 1)}
        selectedId={depSchedule?.id ?? null}
        onSelect={setDepSchedule}
        onClose={() => setSchedPicker(null)}
      />
      <SchedulePickerModal
        visible={schedPicker === 'ret'}
        title="Pilih Jadwal Kepulangan"
        date={retDate}
        schedules={retSchedules}
        cabinClass={activeClass}
        minQty={Math.max(totalPax, 1)}
        selectedId={retSchedule?.id ?? null}
        onSelect={setRetSchedule}
        onClose={() => setSchedPicker(null)}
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
    gap: 12,
  },
  routeField: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
    gap: 12,
  },
  routeFieldIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeFieldText: {
    flex: 1,
  },
  routeFieldTitle: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  routeFieldTitleMuted: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
    color: Colors.textSecondary,
  },
  routeFieldSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  chipRowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
  },
  chipActive: {
    backgroundColor: Colors.primary,
  },
  chipLabel: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.textMuted,
  },
  chipLabelActive: {
    color: Colors.surfaceWhite,
  },
  chipSub: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  chipSubActive: {
    color: Colors.surfaceWhite,
  },
  fieldStack: {
    gap: 16,
  },
  pickerFlush: {
    marginBottom: 0,
  },
  schedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  schedRowDisabled: {
    opacity: 0.5,
  },
  schedText: {
    flex: 1,
  },
  schedLabel: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.textMuted,
    marginBottom: 4,
  },
  schedValue: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  schedSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  schedPlaceholder: {
    fontSize: FontSize.lg,
    color: Colors.textSecondary,
  },
  schedDivider: {
    height: 1,
    backgroundColor: Colors.borderLight,
  },
  scheduleEmpty: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingVertical: 12,
  },
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
    marginBottom: 10,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperLabel: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  stepperSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnDisabled: {
    opacity: 0.4,
  },
  stepCount: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    minWidth: 24,
    textAlign: 'center',
  },
  paxCard: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
    marginBottom: 10,
  },
  paxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  paxTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  fieldLabel: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.semibold,
    color: Colors.textMuted,
    marginBottom: 6,
    marginTop: 12,
  },
  dropdown: {
    height: 48,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceWhite,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownValue: {
    flex: 1,
    fontSize: FontSize.lg,
    color: Colors.textPrimary,
  },
  input: {
    height: 48,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    borderRadius: Radius.md,
    backgroundColor: Colors.surfaceWhite,
    paddingHorizontal: 16,
    fontSize: FontSize.lg,
    color: Colors.textPrimary,
  },
  summaryCard: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    padding: Spacing.lg,
    marginBottom: 14,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  summaryLabel: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
  },
  summaryValue: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    flexShrink: 1,
    textAlign: 'right',
    marginLeft: 12,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: Colors.borderLight,
    marginVertical: 8,
  },
  summaryTotalLabel: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
  },
  summaryTotalValue: {
    fontSize: FontSize.xxl,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  ctaRow: {
    flexDirection: 'row',
    gap: 10,
  },
  ctaFlex: {
    flex: 1,
  },
  cancelBtn: {
    height: 52,
    paddingHorizontal: 20,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    backgroundColor: Colors.surfaceWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: Colors.textPrimary,
    fontSize: FontSize.xl,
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
  ctaHint: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 10,
  },
});
