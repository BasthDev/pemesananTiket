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
import { useAuth } from '../lib/auth';
import { useHeader } from '../lib/header';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import {
  FadeSlideIn,
  HeaderBackButton,
  MorphingLoadingButton,
  showPopup,
  type MorphButtonState,
} from '../components/app-ui';

function PasswordInput({
  label,
  icon,
  value,
  onChangeText,
}: {
  label: string;
  icon: string;
  value: string;
  onChangeText: (v: string) => void;
}) {
  const [hidden, setHidden] = useState(true);
  return (
    <PaperTextInput
      mode="outlined"
      label={label}
      left={<PaperTextInput.Icon icon={icon} color={Colors.textSecondary} />}
      right={
        <PaperTextInput.Icon
          icon={hidden ? 'eye-off-outline' : 'eye-outline'}
          color={Colors.textSecondary}
          onPress={() => setHidden((h) => !h)}
        />
      }
      value={value}
      onChangeText={onChangeText}
      secureTextEntry={hidden}
      autoCapitalize="none"
      outlineColor={Colors.borderLight}
      activeOutlineColor={Colors.primary}
      style={styles.input}
    />
  );
}

export default function ResetPasswordScreen() {
  const { session } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [btnState, setBtnState] = useState<MorphButtonState>('idle');
  const submittingRef = useRef(false);
  const isLoading = btnState !== 'idle';

  useHeader({
    title: 'Password Baru',
    subtitle: 'Buat password baru untuk akun Anda',
    leading: <HeaderBackButton />,
  });

  const handleSubmit = async () => {
    if (isLoading || submittingRef.current) return;
    if (!session) {
      showPopup({
        type: 'error',
        title: 'Sesi tidak valid',
        message: 'Verifikasi OTP ulang untuk melanjutkan.',
      });
      router.replace('/forgot-password');
      return;
    }
    if (password.length < 6) {
      showPopup({ type: 'error', title: 'Password terlalu pendek', message: 'Password minimal 6 karakter.' });
      return;
    }
    if (password !== confirmPass) {
      showPopup({ type: 'error', title: 'Password tidak cocok', message: 'Konfirmasi password harus sama.' });
      return;
    }

    submittingRef.current = true;
    setBtnState('loading');
    try {
      await AuthService.updatePassword(password);
      setBtnState('success');
      showPopup({ type: 'success', title: 'Password diperbarui', message: 'Password baru Anda sudah aktif' });
      await new Promise((resolve) => setTimeout(resolve, 800));
      router.replace('/');
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal mengganti password',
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
                <Ionicons name="lock-closed-outline" size={30} color={Colors.primary} />
              </View>

              <Text style={styles.heading}>Buat Password Baru</Text>
              <Text style={styles.desc}>
                Masukkan password baru Anda. Password lama tidak diperlukan.
              </Text>

              <PasswordInput
                label="Password Baru"
                icon="lock-outline"
                value={password}
                onChangeText={setPassword}
              />
              <PasswordInput
                label="Konfirmasi Password Baru"
                icon="lock-check-outline"
                value={confirmPass}
                onChangeText={setConfirmPass}
              />

              <MorphingLoadingButton
                state={btnState}
                idleText="Simpan Password"
                successText="Tersimpan"
                onPress={handleSubmit}
                disabled={password.length === 0 || confirmPass.length === 0}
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
    marginBottom: 16,
  },
});
