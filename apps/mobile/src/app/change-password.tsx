import React, { useEffect, useRef, useState } from 'react';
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
  onChangeText: (t: string) => void;
  onFocus?: () => void;
}) {
  const [hidden, setHidden] = useState(true);
  return (
    <PaperTextInput
      mode="outlined"
      label={label}
      value={value}
      onChangeText={onChangeText}
      onFocus={onFocus}
      secureTextEntry={hidden}
      autoCapitalize="none"
      left={<PaperTextInput.Icon icon={icon} color={Colors.textSecondary} />}
      right={
        <PaperTextInput.Icon
          icon={hidden ? 'eye-off-outline' : 'eye-outline'}
          color={Colors.textSecondary}
          onPress={() => setHidden((h) => !h)}
        />
      }
      outlineColor={Colors.borderLight}
      activeOutlineColor={Colors.primary}
      style={styles.input}
    />
  );
}

export default function ChangePasswordScreen() {
  const { session } = useAuth();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [btnState, setBtnState] = useState<MorphButtonState>('idle');
  const isMountedRef = useRef(true);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useHeader({
    title: 'Ganti Password',
    subtitle: 'Verifikasi password lama Anda terlebih dahulu',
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

  const handleSave = async () => {
    const email = session?.user.email;
    if (btnState !== 'idle' || !email) return;

    if (!oldPassword) {
      showPopup({ type: 'error', title: 'Data belum lengkap', message: 'Masukkan password lama Anda.' });
      return;
    }
    if (newPassword.length < 6) {
      showPopup({ type: 'error', title: 'Password terlalu pendek', message: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      showPopup({ type: 'error', title: 'Password tidak cocok', message: 'Konfirmasi password baru tidak sama.' });
      return;
    }
    if (newPassword === oldPassword) {
      showPopup({
        type: 'error',
        title: 'Password sama',
        message: 'Password baru harus berbeda dari password lama.',
      });
      return;
    }

    setBtnState('loading');
    try {
      await AuthService.changePassword({ email, oldPassword, newPassword });
      if (!isMountedRef.current) return;
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setBtnState('success');
      showPopup({ type: 'success', title: 'Berhasil', message: 'Password berhasil diperbarui.' });
      await new Promise((resolve) => setTimeout(resolve, 900));
      if (isMountedRef.current) setBtnState('idle');
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal mengganti password',
        message: e instanceof Error ? e.message : 'Silakan coba lagi.',
      });
      if (isMountedRef.current) setBtnState('idle');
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
            Ganti password <Text style={styles.brand}>NYX</Text>
          </Text>
          <Text style={styles.desc}>
            Verifikasi password lama Anda, lalu buat password baru.
          </Text>

          <View style={styles.form}>
            <PasswordInput
              label="Password Lama"
              icon="lock-outline"
              value={oldPassword}
              onChangeText={setOldPassword}
              onFocus={scrollToFocused}
            />
            <PasswordInput
              label="Password Baru"
              icon="lock-plus-outline"
              value={newPassword}
              onChangeText={setNewPassword}
              onFocus={scrollToFocused}
            />
            <PasswordInput
              label="Konfirmasi Password Baru"
              icon="lock-check-outline"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              onFocus={scrollToFocused}
            />

            <MorphingLoadingButton
              state={btnState}
              idleText="Simpan Password"
              successText="Tersimpan"
              onPress={handleSave}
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
