import React, { useRef, useState } from 'react';
import {
  findNodeHandle,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { TextInput as PaperTextInput } from 'react-native-paper';
import { router } from 'expo-router';
import { AuthService } from '../services/auth.service';
import { useAuth } from '../lib/auth';
import { useHeader } from '../lib/header';
import { Colors, FontSize } from '../lib/theme';
import {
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
  onFocus,
}: {
  label: string;
  icon: string;
  value: string;
  onChangeText: (v: string) => void;
  onFocus?: () => void;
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
      onFocus={onFocus}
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
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const isLoading = btnState !== 'idle';

  useHeader({
    title: 'Password Baru',
    subtitle: 'Buat password baru untuk akun Anda',
    leading: <HeaderBackButton />,
  });

  // Auto-scroll ke input yang difocus supaya tidak ketutup keyboard
  const scrollToFocused = () => {
    const input = TextInput.State.currentlyFocusedInput();
    const tag = input ? findNodeHandle(input) : null;
    if (tag == null) return;
    setTimeout(() => {
      (scrollRef.current as unknown as {
        scrollResponderScrollNativeHandleToKeyboard?: (
          node: number,
          offset: number,
          preventNegative: boolean,
        ) => void;
      })?.scrollResponderScrollNativeHandleToKeyboard?.(tag, 120, true);
    }, 60);
  };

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
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.iconCircle}>
            <Ionicons name="lock-closed-outline" size={28} color={Colors.primary} />
          </View>

          <Text style={styles.heading}>
            Buat password baru <Text style={styles.brand}>NYX</Text>
          </Text>
          <Text style={styles.desc}>
            Masukkan password baru Anda. Password lama tidak diperlukan.
          </Text>

          <View style={styles.form}>
            <PasswordInput
              label="Password Baru"
              icon="lock-outline"
              value={password}
              onChangeText={setPassword}
              onFocus={scrollToFocused}
            />
            <PasswordInput
              label="Konfirmasi Password Baru"
              icon="lock-check-outline"
              value={confirmPass}
              onChangeText={setConfirmPass}
              onFocus={scrollToFocused}
            />

            <MorphingLoadingButton
              state={btnState}
              idleText="Simpan Password"
              successText="Tersimpan"
              onPress={handleSubmit}
              disabled={password.length === 0 || confirmPass.length === 0}
              style={{ marginTop: 8 }}
            />
          </View>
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
    paddingHorizontal: 24,
    paddingVertical: 32,
    paddingTop: 72,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 16,
  },
  heading: {
    fontSize: 28,
    fontWeight: '700',
    color: Colors.darkNavy,
    textAlign: 'center',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  brand: {
    color: Colors.primary,
  },
  desc: {
    fontSize: FontSize.lg,
    lineHeight: 20,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: 28,
  },
  form: {
    gap: 12,
  },
  input: {
    backgroundColor: Colors.surfaceWhite,
  },
});
