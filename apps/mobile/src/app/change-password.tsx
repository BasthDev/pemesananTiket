import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { TextInput as PaperTextInput } from 'react-native-paper';
import { AuthService } from '../services/auth.service';
import { useAuth } from '../lib/auth';
import { useHeader } from '../lib/header';
import { Colors, Radius } from '../lib/theme';
import {
  FadeSlideIn,
  HeaderBackButton,
  MorphingLoadingButton,
  showPopup,
  type MorphButtonState,
} from '../components/app-ui';

function PasswordInput({
  label,
  value,
  onChangeText,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
}) {
  const [hidden, setHidden] = useState(true);
  return (
    <PaperTextInput
      mode="outlined"
      label={label}
      value={value}
      onChangeText={onChangeText}
      secureTextEntry={hidden}
      left={<PaperTextInput.Icon icon="lock-outline" color={Colors.textSecondary} />}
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
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <FadeSlideIn beginY={14}>
            <View style={styles.card}>
              <PasswordInput
                label="Password Lama"
                value={oldPassword}
                onChangeText={setOldPassword}
              />
              <PasswordInput
                label="Password Baru"
                value={newPassword}
                onChangeText={setNewPassword}
              />
              <PasswordInput
                label="Konfirmasi Password Baru"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
              />

              <MorphingLoadingButton
                state={btnState}
                idleText="Simpan Password"
                successText="Tersimpan!"
                onPress={handleSave}
                style={{ marginTop: 12 }}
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
    padding: 20,
    paddingTop: 24,
  },
  card: {
    backgroundColor: Colors.surfaceWhite,
    borderRadius: Radius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.borderCard,
    gap: 12,
  },
  input: {
    backgroundColor: Colors.surfaceWhite,
  },
});
