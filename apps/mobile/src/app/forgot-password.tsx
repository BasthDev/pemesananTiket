import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { TextInput as PaperTextInput } from 'react-native-paper';
import { router } from 'expo-router';
import { AuthService } from '../services/auth.service';
import { useHeader } from '../lib/header';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import {
  FadeSlideIn,
  HeaderBackButton,
  MorphingLoadingButton,
  showPopup,
  type MorphButtonState,
} from '../components/app-ui';

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('');
  const [btnState, setBtnState] = useState<MorphButtonState>('idle');
  const submittingRef = useRef(false);
  const isLoading = btnState !== 'idle';

  useHeader({
    title: 'Lupa Password',
    subtitle: 'Reset password via kode OTP email',
    leading: <HeaderBackButton />,
  });

  const handleSubmit = async () => {
    if (isLoading || submittingRef.current) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      showPopup({ type: 'error', title: 'Email tidak valid', message: 'Masukkan alamat email yang benar.' });
      return;
    }

    submittingRef.current = true;
    setBtnState('loading');
    try {
      await AuthService.sendPasswordResetOtp(trimmedEmail);
      setBtnState('success');
      showPopup({
        type: 'success',
        title: 'Kode OTP terkirim',
        message: `Cek email ${trimmedEmail} untuk kode reset password`,
      });
      await new Promise((resolve) => setTimeout(resolve, 600));
      router.push({
        pathname: '/verify-otp',
        params: { email: trimmedEmail, mode: 'recovery' },
      });
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal mengirim OTP',
        message: e instanceof Error ? e.message : 'Terjadi kesalahan.',
      });
      setBtnState('idle');
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <LinearGradient colors={Colors.bgGradient} style={styles.flex}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <FadeSlideIn beginY={14}>
            <View style={styles.card}>
              <View style={styles.iconCircle}>
                <Ionicons name="key-outline" size={30} color={Colors.primary} />
              </View>

              <Text style={styles.heading}>Reset Password</Text>
              <Text style={styles.desc}>
                Masukkan email akun Anda. Kami akan mengirim kode OTP 6 digit
                untuk verifikasi reset password.
              </Text>

              <PaperTextInput
                mode="outlined"
                label="Email"
                left={<PaperTextInput.Icon icon="email-outline" color={Colors.textSecondary} />}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                outlineColor={Colors.borderLight}
                activeOutlineColor={Colors.primary}
                style={styles.input}
              />

              <MorphingLoadingButton
                state={btnState}
                idleText="Kirim Kode OTP"
                successText="OTP Terkirim"
                onPress={handleSubmit}
                disabled={email.trim().length === 0}
              />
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
  input: {
    width: '100%',
    backgroundColor: Colors.surfaceWhite,
    marginBottom: 20,
  },
});
