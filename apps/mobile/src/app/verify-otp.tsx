import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { AuthService } from '../services/auth.service';
import { useAuth } from '../lib/auth';
import { useHeader } from '../lib/header';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import {
  FadeSlideIn,
  HeaderBackButton,
  MorphingLoadingButton,
  OtpPinInput,
  showPopup,
  type MorphButtonState,
} from '../components/app-ui';

export default function VerifyOtpScreen() {
  const { email, mode } = useLocalSearchParams<{ email?: string; mode?: string }>();
  const { refreshProfile } = useAuth();
  const targetEmail = String(email ?? '').trim();
  const isRecovery = mode === 'recovery';

  const [otpCode, setOtpCode] = useState('');
  const [btnState, setBtnState] = useState<MorphButtonState>('idle');
  const [isResending, setIsResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(60);

  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isMountedRef = useRef(true);
  const isLoading = btnState !== 'idle' || isResending;

  useHeader({
    title: isRecovery ? 'Reset Password' : 'Verifikasi Email',
    subtitle: isRecovery
      ? 'Konfirmasi kode OTP untuk reset password'
      : 'Konfirmasi kode OTP 6 digit Anda',
    leading: <HeaderBackButton />,
  });

  const startCooldown = (seconds = 60) => {
    if (cooldownRef.current) clearInterval(cooldownRef.current);
    setResendCooldown(seconds);
    cooldownRef.current = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1 && cooldownRef.current) {
          clearInterval(cooldownRef.current);
          cooldownRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  useEffect(() => {
    isMountedRef.current = true;
    const t = setTimeout(() => startCooldown(60), 0);
    return () => {
      clearTimeout(t);
      isMountedRef.current = false;
      if (cooldownRef.current) clearInterval(cooldownRef.current);
    };
  }, []);

  const handleVerify = async (codeArg?: string) => {
    if (isLoading) return;
    if (!targetEmail) {
      showPopup({ type: 'error', title: 'Email tidak ditemukan', message: 'Silakan kembali dan daftar ulang.' });
      return;
    }

    const token = (codeArg ?? otpCode).trim();
    if (token.length < 6) {
      showPopup({ type: 'error', title: 'OTP tidak lengkap', message: 'Masukkan 6 digit kode OTP dari email Anda.' });
      return;
    }

    setBtnState('loading');
    try {
      if (isRecovery) {
        await AuthService.verifyRecoveryOtp(targetEmail, token);
        if (!isMountedRef.current) return;
        setBtnState('success');
        showPopup({ type: 'success', title: 'Terverifikasi', message: 'Lanjut buat password baru' });
        await new Promise((resolve) => setTimeout(resolve, 600));
        if (isMountedRef.current) router.replace('/reset-password');
        return;
      }
      await AuthService.verifySignupOtp(targetEmail, token);
      await refreshProfile();
      if (!isMountedRef.current) return;
      setBtnState('success');
      showPopup({ type: 'success', title: 'Email terverifikasi', message: 'Akun Anda siap digunakan' });
      await new Promise((resolve) => setTimeout(resolve, 950));
      if (isMountedRef.current) router.replace('/');
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Verifikasi Gagal',
        message: e instanceof Error ? e.message : 'Kode OTP salah atau sudah kedaluwarsa.',
      });
      if (isMountedRef.current) setBtnState('idle');
    }
  };

  const handleResend = async () => {
    if (isLoading || resendCooldown > 0 || !targetEmail) return;
    setIsResending(true);
    try {
      if (isRecovery) {
        await AuthService.sendPasswordResetOtp(targetEmail);
      } else {
        await AuthService.resendSignupOtp(targetEmail);
      }
      showPopup({
        type: 'success',
        title: 'OTP Dikirim Ulang',
        message: `Kode baru telah dikirim ke ${targetEmail}.`,
      });
      startCooldown(60);
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal Mengirim Ulang',
        message: e instanceof Error ? e.message : 'Tidak dapat mengirim ulang kode OTP.',
      });
      startCooldown(30);
    } finally {
      if (isMountedRef.current) setIsResending(false);
    }
  };

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <FadeSlideIn beginY={14}>
            <View style={styles.card}>
              <View style={styles.iconCircle}>
                <Ionicons name="mail-unread-outline" size={30} color={Colors.primary} />
              </View>

              <Text style={styles.heading}>Masukkan Kode OTP</Text>
              <Text style={styles.desc}>
                Kami telah mengirim 6 digit kode verifikasi ke{' '}
                <Text style={styles.emailHighlight}>{targetEmail || 'email Anda'}</Text>.
              </Text>

              <View style={styles.otpWrap}>
                <OtpPinInput
                  onChange={setOtpCode}
                  onComplete={(code) => {
                    setOtpCode(code);
                    void handleVerify(code);
                  }}
                />
              </View>

              <MorphingLoadingButton
                state={btnState}
                idleText="Verifikasi & Lanjutkan"
                successText="Terverifikasi"
                onPress={() => handleVerify()}
                disabled={isResending || otpCode.trim().length < 6}
              />

              <Pressable
                onPress={handleResend}
                disabled={isLoading || resendCooldown > 0}
                style={styles.resendBtn}
              >
                <Text
                  style={[
                    styles.resendText,
                    (isLoading || resendCooldown > 0) && styles.resendDisabled,
                  ]}
                >
                  {isResending
                    ? 'Mengirim ulang kode...'
                    : resendCooldown > 0
                      ? `Kirim ulang kode dalam ${resendCooldown}s`
                      : 'Kirim Ulang Kode OTP'}
                </Text>
              </Pressable>
            </View>
          </FadeSlideIn>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    paddingTop: 60,
  },
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xxl,
    padding: 24,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    shadowColor: Colors.textPrimary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 16,
    elevation: 3,
    alignItems: 'center',
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  heading: {
    fontSize: FontSize.title,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 6,
  },
  desc: {
    fontSize: FontSize.lg,
    lineHeight: 20,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
  },
  emailHighlight: {
    color: Colors.darkNavy,
    fontWeight: FontWeight.semibold,
  },
  otpWrap: {
    width: '100%',
    marginBottom: 24,
  },
  resendBtn: {
    marginTop: 16,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  resendText: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semibold,
    color: Colors.primary,
  },
  resendDisabled: {
    color: Colors.textSecondary,
  },
});
