import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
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
import { Ionicons } from '@expo/vector-icons';
import { TextInput as PaperTextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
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
  const { width: windowWidth } = useWindowDimensions();
  const [page, setPage] = useState<0 | 1>(0);
  const [btnStates, setBtnStates] = useState<
    Record<'login' | 'register', MorphButtonState>
  >({ login: 'idle', register: 'idle' });
  const [pagerHeight, setPagerHeight] = useState(0);
  const pagerRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [dob, setDob] = useState<Date | null>(null);
  const [gender, setGender] = useState('');

  const isMountedRef = useRef(true);
  const age = useMemo(() => calcAge(dob), [dob]);
  const isLoading = btnStates.login !== 'idle' || btnStates.register !== 'idle';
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

  useEffect(() => {
    if (ready && session) {
      router.replace('/');
    }
  }, [ready, session]);

  const waitMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
      setBtn(mode, 'loading');
      try {
        await AuthService.signIn(trimmedEmail, password);
        if (!isMountedRef.current) return;
        setBtn(mode, 'success');
        showPopup({ type: 'success', title: 'Berhasil masuk', message: 'Selamat datang kembali di NYX' });
        await waitMs(1000);
        if (isMountedRef.current) router.replace('/');
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Login gagal.';
        if (msg.toLowerCase().includes('belum diverifikasi')) {
          if (isMountedRef.current) setBtn(mode, 'idle');
          showPopup({
            type: 'info',
            title: 'Verifikasi Diperlukan',
            message: 'Mengirim ulang kode OTP ke email Anda...',
          });
          try {
            await AuthService.resendSignupOtp(trimmedEmail);
          } catch {
            // User can still resend on verify-otp screen
          }
          router.push({ pathname: '/verify-otp', params: { email: trimmedEmail } });
          return;
        }
        showPopup({ type: 'error', title: 'Gagal Masuk', message: msg });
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

    setBtn(mode, 'loading');
    try {
      const data = await AuthService.signUp(trimmedEmail, password);
      const draft = {
        full_name: fullName.trim(),
        username: username.trim().toLowerCase().replace(/\s+/g, ''),
        birth_date: toIsoDateString(dob),
        age,
        gender,
      };
      await AsyncStorage.setItem(PENDING_PROFILE_KEY, JSON.stringify(draft));

      if (!isMountedRef.current) return;
      setBtn(mode, 'success');
      await waitMs(1000);

      if (data.session) {
        showPopup({ type: 'success', title: 'Akun dibuat', message: 'Selamat datang di NYX' });
        if (isMountedRef.current) router.replace('/');
      } else {
        showPopup({
          type: 'success',
          title: 'Kode OTP Terkirim',
          message: `Silakan cek email ${trimmedEmail} untuk verifikasi.`,
        });
        if (isMountedRef.current) {
          setBtn(mode, 'idle');
          router.push({ pathname: '/verify-otp', params: { email: trimmedEmail } });
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Pendaftaran gagal.';
      showPopup({ type: 'error', title: 'Gagal Daftar', message: msg });
      if (isMountedRef.current) setBtn(mode, 'idle');
    }
  };

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.screen}>
      <Image
        source={require('../../assets/images/bg.png')}
        style={styles.bgImage}
        resizeMode="cover"
      />
      <LinearGradient
        colors={Colors.bgImageFade}
        locations={[0.1, 0.38, 0.62]}
        style={styles.bgFade}
        pointerEvents="none"
      />
      <SafeAreaView style={styles.flex} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            style={styles.pager}
            onLayout={(e) => setPagerHeight(e.nativeEvent.layout.height)}
          >
            <ScrollView
              ref={pagerRef}
              horizontal
              scrollEnabled={false}
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={handlePageChange}
              keyboardShouldPersistTaps="handled"
              style={{ height: pagerHeight }}
            >
              {/* Halaman Masuk */}
              <View style={{ width: windowWidth, height: pagerHeight }}>
                <ScrollView
                  contentContainerStyle={styles.pageScroll}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  nestedScrollEnabled
                >
                  <View style={styles.pageHeader}>
                    <View style={styles.logoBadge}>
                      <Ionicons name="boat" size={30} color={Colors.surfaceWhite} />
                    </View>
                    <Text style={styles.pageTitle}>Masuk ke NYX</Text>
                  </View>

                  <View style={styles.form}>
                      <AuthInput
                        label="Email"
                        icon="email-outline"
                        value={email}
                        onChangeText={setEmail}
                        autoCapitalize="none"
                        keyboardType="email-address"
                      />

                      <AuthInput
                        label="Password"
                        icon="lock-outline"
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry
                      />

                      <MorphingLoadingButton
                        state={btnStates.login}
                        idleText="Masuk"
                        successText="Berhasil"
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
              </View>

              {/* Halaman Daftar */}
              <View style={{ width: windowWidth, height: pagerHeight }}>
                <ScrollView
                  contentContainerStyle={styles.pageScroll}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  nestedScrollEnabled
                >
                  <View style={styles.pageHeader}>
                    <View style={styles.logoBadge}>
                      <Ionicons name="boat" size={30} color={Colors.surfaceWhite} />
                    </View>
                    <Text style={styles.pageTitle}>Daftar Akun NYX</Text>
                  </View>

                  <View style={styles.form}>
                      <AuthInput
                        label="Nama Lengkap"
                        icon="account-outline"
                        value={fullName}
                        onChangeText={setFullName}
                        autoCapitalize="words"
                      />
                      <AuthInput
                        label="Username"
                        icon="at"
                        value={username}
                        onChangeText={setUsername}
                        autoCapitalize="none"
                      />

                      <AuthInput
                        label="Email"
                        icon="email-outline"
                        value={email}
                        onChangeText={setEmail}
                        autoCapitalize="none"
                        keyboardType="email-address"
                      />

                      <AuthInput
                        label="Password"
                        icon="lock-outline"
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry
                      />

                      <AuthInput
                        label="Konfirmasi Password"
                        icon="lock-check-outline"
                        value={confirmPass}
                        onChangeText={setConfirmPass}
                        secureTextEntry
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
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  pager: {
    flex: 1,
  },
  pageScroll: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 28,
  },
  screen: {
    flex: 1,
    backgroundColor: Colors.surfaceWhite,
  },
  bgImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 340,
    opacity: 0.2,
  },
  bgFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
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
  form: {
    gap: 12,
  },
  input: {
    backgroundColor: Colors.surfaceWhite,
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
