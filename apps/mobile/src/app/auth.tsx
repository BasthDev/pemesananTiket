import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  findNodeHandle,
  Image,
  KeyboardAvoidingView,
  TextInput,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import MaskedViewRaw from '@react-native-masked-view/masked-view';
import { TextInput as PaperTextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthService } from '../services/auth.service';
import { PENDING_PROFILE_KEY, useAuth } from '../lib/auth';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import { calcAge, toIsoDateString } from '../lib/utils';
import {
  CustomDatePicker,
  GenderDropdown,
  MorphingLoadingButton,
  showPopup,
  type MorphButtonState,
} from '../components/app-ui';

// Types bawaan library masih class-component lawas — cast ke
// function component agar cocok dengan JSX transform React modern.
const MaskedView = MaskedViewRaw as unknown as React.ComponentType<{
  style?: object;
  maskElement: React.ReactElement;
  children?: React.ReactNode;
}>;

// Auto-scroll ke input yang sedang difocus supaya tidak ketutup
// keyboard — dipanggil dari onFocus tiap AuthInput.
function scrollFieldIntoView(
  ref: React.RefObject<React.ComponentRef<typeof ScrollView> | null>,
) {
  const input = TextInput.State.currentlyFocusedInput();
  const tag = input ? findNodeHandle(input) : null;
  if (tag == null) return;
  setTimeout(() => {
    (ref.current as unknown as {
      scrollResponderScrollNativeHandleToKeyboard?: (
        node: number,
        offset: number,
        preventNegative: boolean,
      ) => void;
    })?.scrollResponderScrollNativeHandleToKeyboard?.(tag, 120, true);
  }, 60);
}

function AuthInput({
  label,
  icon,
  secureTextEntry,
  ...props
}: {
  label: string;
  icon: string;
} & React.ComponentProps<typeof PaperTextInput>) {
  const [hidden, setHidden] = useState(true);

  return (
    <PaperTextInput
      mode="outlined"
      label={label}
      left={<PaperTextInput.Icon icon={icon} color={Colors.textSecondary} />}
      right={
        secureTextEntry ? (
          <PaperTextInput.Icon
            icon={hidden ? 'eye-off-outline' : 'eye-outline'}
            color={Colors.textSecondary}
            onPress={() => setHidden((h) => !h)}
          />
        ) : undefined
      }
      secureTextEntry={secureTextEntry ? hidden : undefined}
      outlineColor={Colors.borderLight}
      activeOutlineColor={Colors.primary}
      style={styles.input}
      {...props}
    />
  );
}

export default function AuthScreen() {
  const { ready, session } = useAuth();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [page, setPage] = useState<0 | 1>(0);
  const [btnStates, setBtnStates] = useState<
    Record<'login' | 'register', MorphButtonState>
  >({ login: 'idle', register: 'idle' });
  // Tinggi area pager diukur via onLayout — menyusut saat keyboard
  // membuka (KAV). Login: hero 50% + sheet 50%. Register: full white.
  const [pagerH, setPagerH] = useState(0);
  const pagerRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const loginScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const regScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const handleLoginFocus = useCallback(
    () => scrollFieldIntoView(loginScrollRef),
    [],
  );
  const handleRegFocus = useCallback(
    () => scrollFieldIntoView(regScrollRef),
    [],
  );

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [dob, setDob] = useState<Date | null>(null);
  const [gender, setGender] = useState('');
  const [phone, setPhone] = useState('');

  const isMountedRef = useRef(true);
  const submittingRef = useRef(false);
  const age = useMemo(() => calcAge(dob), [dob]);
  const isLoading =
    btnStates.login === 'loading' ||
    btnStates.login === 'success' ||
    btnStates.register === 'loading' ||
    btnStates.register === 'success';
  const mode: 'login' | 'register' = page === 1 ? 'register' : 'login';
  const setBtn = (m: 'login' | 'register', s: MorphButtonState) =>
    setBtnStates((prev) => ({ ...prev, [m]: s }));

  const goToPage = (idx: 0 | 1) => {
    pagerRef.current?.scrollTo({ x: idx * windowWidth, animated: true });
    setPage(idx);
  };

  const handlePageChange = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    setPage(Math.round(e.nativeEvent.contentOffset.x / windowWidth) === 1 ? 1 : 0);
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Hanya redirect ke home kalau screen auth sedang fokus — screen ini
  // tetap mounted di bawah forgot-password/verify-otp, jadi tanpa guard
  // session recovery OTP akan membajak navigasi ke dashboard.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (ready && session && isFocused && !submittingRef.current) {
      router.replace('/');
    }
  }, [ready, session, isFocused]);

  const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  useFocusEffect(
    useCallback(
      () => () => {
        submittingRef.current = false;
        setBtnStates({ login: 'idle', register: 'idle' });
      },
      [],
    ),
  );

  const handleSubmit = async () => {
    if (isLoading) return;
    const trimmedEmail = email.trim();

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      showPopup({ type: 'error', title: 'Email tidak valid', message: 'Masukkan alamat email yang benar.' });
      return;
    }
    if (password.length < 6) {
      showPopup({ type: 'error', title: 'Password terlalu pendek', message: 'Password minimal 6 karakter.' });
      return;
    }

    if (mode === 'login') {
      submittingRef.current = true;
      setBtn(mode, 'loading');
      try {
        await AuthService.signIn(trimmedEmail, password);
        if (!isMountedRef.current) return;
        setBtn(mode, 'success');
        await waitMs(950);
        if (!isMountedRef.current) return;
        showPopup({ type: 'success', title: 'Berhasil masuk', message: 'Selamat datang kembali di NYX' });
        router.replace('/');
      } catch (e) {
        submittingRef.current = false;
        const msg = e instanceof Error ? e.message : 'Login gagal';
        if (msg.toLowerCase().includes('belum diverifikasi')) {
          if (isMountedRef.current) setBtn(mode, 'idle');
          showPopup({
            type: 'info',
            title: 'Verifikasi diperlukan',
            message: 'Mengirim ulang kode OTP ke email Anda',
          });
          try {
            await AuthService.resendSignupOtp(trimmedEmail);
          } catch {
            // User can still resend on verify-otp screen
          }
          router.push({ pathname: '/verify-otp', params: { email: trimmedEmail } });
          return;
        }
        showPopup({ type: 'error', title: 'Gagal masuk', message: msg });
        if (isMountedRef.current) setBtn(mode, 'idle');
      }
      return;
    }

    // Register validation
    if (fullName.trim().length < 2) {
      showPopup({ type: 'error', title: 'Data belum lengkap', message: 'Nama lengkap minimal 2 karakter.' });
      return;
    }
    if (username.trim().length < 3) {
      showPopup({ type: 'error', title: 'Data belum lengkap', message: 'Username minimal 3 karakter.' });
      return;
    }
    if (password !== confirmPass) {
      showPopup({ type: 'error', title: 'Password tidak cocok', message: 'Konfirmasi password harus sama.' });
      return;
    }
    if (!dob || age === null) {
      showPopup({ type: 'error', title: 'Data belum lengkap', message: 'Silakan pilih tanggal lahir Anda.' });
      return;
    }
    if (age < 18) {
      showPopup({ type: 'error', title: 'Umur belum mencukupi', message: 'Minimal usia pendaftaran adalah 18 tahun.' });
      return;
    }
    if (!gender) {
      showPopup({ type: 'error', title: 'Data belum lengkap', message: 'Silakan pilih jenis kelamin Anda.' });
      return;
    }
    const phoneDigits = phone.replace(/\D/g, '');
    if (phoneDigits.length < 10 || phoneDigits.length > 15) {
      showPopup({ type: 'error', title: 'Data belum lengkap', message: 'Nomor HP aktif wajib diisi (10–15 digit).' });
      return;
    }

    submittingRef.current = true;
    setBtn(mode, 'loading');
    try {
      const data = await AuthService.signUp(trimmedEmail, password);
      const draft = {
        full_name: fullName.trim(),
        username: username.trim().toLowerCase().replace(/\s+/g, ''),
        birth_date: toIsoDateString(dob),
        age,
        gender,
        phone: phoneDigits,
      };
      await AsyncStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(draft));

      if (!isMountedRef.current) return;
      setBtn(mode, 'success');
      await waitMs(950);
      if (!isMountedRef.current) return;

      if (data.session) {
        showPopup({ type: 'success', title: 'Akun dibuat', message: 'Selamat datang di NYX' });
        router.replace('/');
      } else {
        submittingRef.current = false;
        showPopup({
          type: 'success',
          title: 'Kode OTP terkirim',
          message: `Cek email ${trimmedEmail} untuk verifikasi`,
        });
        router.push({ pathname: '/verify-otp', params: { email: trimmedEmail } });
      }
    } catch (e) {
      submittingRef.current = false;
      const msg = e instanceof Error ? e.message : 'Pendaftaran gagal';
      showPopup({ type: 'error', title: 'Gagal daftar', message: msg });
      if (isMountedRef.current) setBtn(mode, 'idle');
    }
  };

  // Login: hero + sheet yang overlap KE ATAS menutupi bagian bawah
  // hero (sheet lebih tinggi dari 50%). Register: full white.
  const pageH = pagerH > 0 ? pagerH : windowHeight;
  const heroH = Math.round(pageH * 0.55);
  const SHEET_OVERLAP = 70;
  const sheetH = pageH - heroH + SHEET_OVERLAP;

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.screen}>
      {/* Layar auth tanpa gradient header → icon status bar tetap dark. */}
      <StatusBar style="dark" />
      {/* Tekstur background asli (bg.png) full-screen di belakang hero —
          area di bawah hero tidak lagi putih polos */}
      <Image
        source={require('../../assets/images/bg.png')}
        style={styles.bgScreen}
        resizeMode="cover"
      />
      {/* Gambar Hero — crossfade murni hero2.jpg → bg.png.
          hero2.jpg dibungkus MaskedView dengan mask gradient:
          opaque di atas → transparan (opacity 0) di bawah,
          jadi fotonya benar-benar memudar dan bg.png di
          belakangnya menyambung mulus ke area form.
          Dirender di dalam page login (bukan level atas). */}
      {/* Dua halaman penuh dalam horizontal pager — transisi murni
          slide kiri-kanan (bisa di-swipe). Login = hero + sheet,
          register = full white. KAV level pager membuat kedua
          halaman naik saat keyboard muncul. */}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View
          style={styles.flex}
          onLayout={(e) => setPagerH(e.nativeEvent.layout.height)}
        >
          <ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={handlePageChange}
            keyboardShouldPersistTaps="handled"
            style={styles.flex}
          >
            {/* ===== Halaman Masuk — hero + sheet ===== */}
            <View style={{ width: windowWidth, height: pageH }}>
              {/* Gambar Hero — crossfade murni hero2.jpg → bg.png via
                  MaskedView (opacity foto turun ke 0 di bawah) */}
              <View style={[styles.heroContainer, { width: windowWidth, height: heroH }]}>
                <Image
                  source={require('../../assets/images/bg.png')}
                  style={[styles.bgImage, { opacity: 0.2 }]}
                  resizeMode="cover"
                />
                <MaskedView
                  style={StyleSheet.absoluteFill}
                  maskElement={
                    <LinearGradient
                      colors={[
                        'rgba(0, 0, 0, 1)',
                        'rgba(0, 0, 0, 1)',
                        'rgba(0, 0, 0, 0.4)',
                        'rgba(0, 0, 0, 0)',
                      ]}
                      locations={[0, 0.5, 0.8, 1]}
                      style={StyleSheet.absoluteFill}
                    />
                  }
                >
                  <Image
                    source={require('../../assets/hero2.png')}
                    style={styles.bgImage}
                    resizeMode="cover"
                  />
                </MaskedView>
              </View>

              {/* Sheet form login — menempel di bawah, setengah layar */}
              <View style={[styles.sheet, { height: sheetH }]}>
                <SafeAreaView edges={['bottom']} style={styles.flex}>
                  <ScrollView
                    ref={loginScrollRef}
                    contentContainerStyle={[
                      styles.pageScroll,
                      styles.pageScrollCenter,
                    ]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                    nestedScrollEnabled
                  >
                  {/* Satu judul display besar — logo badge disembunyikan,
                      kata NYX tetap jadi aksen brand */}
                  <Text style={styles.pageTitleBig}>
                    Selamat datang di <Text style={styles.pageTitleBrand}>NYX</Text>
                  </Text>

                  <View style={styles.form}>
                    <AuthInput
                      label="Email"
                      icon="email-outline"
                      value={email}
                      onChangeText={setEmail}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      onFocus={handleLoginFocus}
                    />

                    <AuthInput
                      label="Password"
                      icon="lock-outline"
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry
                      onFocus={handleLoginFocus}
                    />

                    <Pressable
                      onPress={() => router.push('/forgot-password')}
                      disabled={isLoading}
                      style={styles.forgotBtn}
                    >
                      <Text style={styles.forgotText}>Lupa password?</Text>
                    </Pressable>

                    <MorphingLoadingButton
                      state={btnStates.login}
                      idleText="Masuk"
                      successText="Sedang masuk"
                      onPress={handleSubmit}
                      style={{ marginTop: 8 }}
                    />
                  </View>

                  <Pressable
                    onPress={() => goToPage(1)}
                    disabled={isLoading}
                    style={styles.switchBtn}
                  >
                    <Text style={styles.switchText}>
                      Belum punya akun?{' '}
                      <Text style={styles.switchTextBold}>Daftar sekarang</Text>
                    </Text>
                  </Pressable>
                  </ScrollView>
                </SafeAreaView>
              </View>
            </View>

            {/* ===== Halaman Daftar — full white ===== */}
            <View
              style={{
                width: windowWidth,
                height: pageH,
                backgroundColor: Colors.surfaceWhite,
              }}
            >
              <SafeAreaView edges={['top', 'bottom']} style={styles.flex}>
                <ScrollView
                  ref={regScrollRef}
                  contentContainerStyle={styles.pageScroll}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  nestedScrollEnabled
                >
                  <Text style={styles.pageTitleBig}>
                    Buat akun di <Text style={styles.pageTitleBrand}>NYX</Text>
                  </Text>

                  <View style={styles.form}>
                    <AuthInput
                      label="Nama Lengkap"
                      icon="account-outline"
                      value={fullName}
                      onChangeText={setFullName}
                      autoCapitalize="words"
                      onFocus={handleRegFocus}
                    />
                    <AuthInput
                      label="Username"
                      icon="at"
                      value={username}
                      onChangeText={setUsername}
                      autoCapitalize="none"
                      onFocus={handleRegFocus}
                    />

                    <AuthInput
                      label="Email"
                      icon="email-outline"
                      value={email}
                      onChangeText={setEmail}
                      autoCapitalize="none"
                      keyboardType="email-address"
                      onFocus={handleRegFocus}
                    />

                    <AuthInput
                      label="Nomor HP Aktif"
                      icon="phone-outline"
                      value={phone}
                      onChangeText={setPhone}
                      keyboardType="phone-pad"
                      autoCapitalize="none"
                      onFocus={handleRegFocus}
                    />

                    <AuthInput
                      label="Password"
                      icon="lock-outline"
                      value={password}
                      onChangeText={setPassword}
                      secureTextEntry
                      onFocus={handleRegFocus}
                    />

                    <AuthInput
                      label="Konfirmasi Password"
                      icon="lock-check-outline"
                      value={confirmPass}
                      onChangeText={setConfirmPass}
                      secureTextEntry
                      onFocus={handleRegFocus}
                    />

                    <CustomDatePicker value={dob} onChange={setDob} />

                    <GenderDropdown value={gender} onChange={setGender} />

                    <MorphingLoadingButton
                      state={btnStates.register}
                      idleText="Daftar & Kirim OTP"
                      successText="OTP Terkirim"
                      onPress={handleSubmit}
                      style={{ marginTop: 8 }}
                    />
                  </View>

                  <Pressable
                    onPress={() => goToPage(0)}
                    disabled={isLoading}
                    style={styles.switchBtn}
                  >
                    <Text style={styles.switchText}>
                      Sudah punya akun?{' '}
                      <Text style={styles.switchTextBold}>Masuk</Text>
                    </Text>
                  </Pressable>
                </ScrollView>
              </SafeAreaView>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: Colors.surfaceWhite,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
    // Sedikit bayangan ke atas supaya sheet terpisah dari hero
    shadowColor: '#0B1B3F',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 12,
  },
  pageScroll: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 28,
  },
  pageScrollCenter: {
    justifyContent: 'center',
  },
  screen: {
    flex: 1,
    backgroundColor: Colors.surfaceWhite,
  },
  heroContainer: {
    position: 'absolute',
    top: -3,
    left: 0,
    overflow: 'hidden',
  },
  bgScreen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0.03
  },
  bgImage: {
    width: '100%',
    height: '100%',
  },
  pageHeader: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoBadge: {
    width: 72,
    height: 72,
    borderRadius: Radius.xl,
    backgroundColor: Colors.primaryDeep,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  pageTitle: {
    fontSize: FontSize.heading,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    textAlign: 'center',
  },
  pageTitleBig: {
    fontSize: 30,
    fontWeight: '700',
    color: Colors.darkNavy,
    textAlign: 'center',
    letterSpacing: -0.5,
    marginBottom: 28,
  },
  pageTitleBrand: {
    color: Colors.primary,
  },
  form: {
    gap: 12,
  },
  input: {
    backgroundColor: Colors.surfaceWhite,
  },
  forgotBtn: {
    alignSelf: 'flex-end',
    paddingVertical: 4,
    marginTop: -4,
  },
  forgotText: {
    fontSize: FontSize.md,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  switchBtn: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  switchText: {
    fontSize: FontSize.lg,
    color: Colors.textSecondary,
  },
  switchTextBold: {
    color: Colors.primary,
    fontWeight: FontWeight.semibold,
  },
});
