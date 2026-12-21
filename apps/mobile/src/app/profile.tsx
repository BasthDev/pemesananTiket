import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { TextInput as PaperTextInput } from 'react-native-paper';
import { router } from 'expo-router';
import { launchImageLibrary } from '../lib/imagePicker';
import { useAuth } from '../lib/auth';
import { useHeader } from '../lib/header';
import { UserService } from '../services/user.service';
import { Colors, FontSize, FontWeight, Radius } from '../lib/theme';
import { calcAge, parseIsoDate, toIsoDateString } from '../lib/utils';
import {
  CustomDatePicker,
  FadeImage,
  FadeSlideIn,
  GenderDropdown,
  HeaderBackButton,
  MorphingLoadingButton,
  showPopup,
  type MorphButtonState,
} from '../components/app-ui';

export default function ProfileScreen() {
  const { session, profile, refreshProfile, setProfileLocal } = useAuth();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [dob, setDob] = useState<Date | null>(null);
  const [gender, setGender] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [btnState, setBtnState] = useState<MorphButtonState>('idle');

  const initializedRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (profile && !initializedRef.current) {
      initializedRef.current = true;
      setFullName(profile.full_name ?? '');
      setUsername(profile.username ?? '');
      setBio(profile.bio ?? '');
      setDob(parseIsoDate(profile.birth_date));
      setGender(profile.gender ?? '');
    }
  }, [profile]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const age = useMemo(() => calcAge(dob), [dob]);
  const displayName = profile?.full_name || session?.user.email?.split('@')[0] || 'NYX';
  const initials = displayName.trim().slice(0, 2).toUpperCase();

  useHeader({
    title: 'Profil',
    subtitle: displayName,
    leading: <HeaderBackButton />,
  });

  const isDirty = useMemo(() => {
    if (!profile) return true;
    const dobStr = dob ? toIsoDateString(dob) : null;
    return (
      fullName.trim() !== (profile.full_name ?? '') ||
      username.trim().toLowerCase() !== (profile.username ?? '') ||
      bio.trim() !== (profile.bio ?? '') ||
      dobStr !== (profile.birth_date ?? null) ||
      gender !== (profile.gender ?? '')
    );
  }, [profile, fullName, username, bio, dob, gender]);

  const pickAvatar = async () => {
    if (isUploading) return;
    let result;
    try {
      result = await launchImageLibrary({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal membuka galeri',
        message: e instanceof Error ? e.message : 'Coba beberapa saat lagi.',
      });
      return;
    }

    if (result.canceled || result.assets.length === 0) return;

    setIsUploading(true);
    try {
      const updated = await UserService.uploadAvatar(result.assets[0].uri);
      setProfileLocal(updated);
      showPopup({
        type: 'success',
        title: 'Foto diperbarui',
        message: 'Foto profil berhasil diunggah melalui server.',
      });
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Upload gagal',
        message: e instanceof Error ? e.message : 'Gagal mengunggah foto profil.',
      });
    } finally {
      if (isMountedRef.current) setIsUploading(false);
    }
  };

  const handleSave = async () => {
    if (btnState !== 'idle') return;
    if (fullName.trim().length < 2) {
      showPopup({ type: 'error', title: 'Nama tidak valid', message: 'Nama lengkap minimal 2 karakter.' });
      return;
    }
    if (age !== null && age < 18) {
      showPopup({ type: 'error', title: 'Usia tidak valid', message: 'Usia minimal adalah 18 tahun.' });
      return;
    }

    setBtnState('loading');
    try {
      const cleanUsername = username.trim().toLowerCase().replace(/\s+/g, '');
      const updated = await UserService.updateProfile({
        full_name: fullName.trim(),
        username: cleanUsername || null,
        bio: bio.trim(),
        birth_date: dob ? toIsoDateString(dob) : null,
        age,
        gender,
      });
      setProfileLocal(updated);
      if (!isMountedRef.current) return;
      setBtnState('success');
      showPopup({ type: 'success', title: 'Tersimpan', message: 'Profil berhasil diperbarui.' });
      await new Promise((resolve) => setTimeout(resolve, 900));
      if (isMountedRef.current) setBtnState('idle');
    } catch (e) {
      showPopup({
        type: 'error',
        title: 'Gagal menyimpan',
        message: e instanceof Error ? e.message : 'Gagal memperbarui profil.',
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
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <FadeSlideIn beginY={14}>
            <View style={styles.avatarSection}>
              <Pressable onPress={pickAvatar} style={styles.avatarPress} disabled={isUploading}>
                {profile?.avatar_url ? (
                  <FadeImage uri={profile.avatar_url} style={styles.bigAvatar} />
                ) : (
                  <LinearGradient
                    colors={[Colors.primary, Colors.primaryDark]}
                    style={styles.bigAvatar}
                  >
                    <Text style={styles.bigAvatarText}>{initials}</Text>
                  </LinearGradient>
                )}
                <View style={styles.cameraBadge}>
                  {isUploading ? (
                    <ActivityIndicator size={13} color={Colors.surfaceWhite} />
                  ) : (
                    <Ionicons name="camera" size={15} color={Colors.surfaceWhite} />
                  )}
                </View>
              </Pressable>
              <Text style={styles.avatarHint}>
                {isUploading ? 'Mengunggah foto...' : 'Ketuk untuk ganti foto profil'}
              </Text>
            </View>

            <View style={styles.card}>
              <PaperTextInput
                mode="outlined"
                label="Nama Lengkap"
                value={fullName}
                onChangeText={setFullName}
                left={<PaperTextInput.Icon icon="account-outline" color={Colors.textSecondary} />}
                outlineColor={Colors.borderLight}
                activeOutlineColor={Colors.primary}
                style={styles.input}
              />

              <PaperTextInput
                mode="outlined"
                label="Username"
                value={username}
                onChangeText={setUsername}
                autoCapitalize="none"
                left={<PaperTextInput.Icon icon="at" color={Colors.textSecondary} />}
                outlineColor={Colors.borderLight}
                activeOutlineColor={Colors.primary}
                style={styles.input}
              />

              <PaperTextInput
                mode="outlined"
                label="Bio"
                value={bio}
                onChangeText={setBio}
                multiline
                numberOfLines={3}
                left={<PaperTextInput.Icon icon="text-box-outline" color={Colors.textSecondary} />}
                outlineColor={Colors.borderLight}
                activeOutlineColor={Colors.primary}
                style={styles.input}
              />

              <CustomDatePicker value={dob} onChange={setDob} />

              <GenderDropdown value={gender} onChange={setGender} />

              <PaperTextInput
                mode="outlined"
                label="Email"
                value={session?.user.email ?? ''}
                editable={false}
                left={<PaperTextInput.Icon icon="email-outline" color={Colors.textSecondary} />}
                outlineColor={Colors.borderLight}
                style={[styles.input, styles.inputDisabled]}
              />

              <Text style={styles.emailNote}>
                Email tidak dapat diubah.
              </Text>

              <MorphingLoadingButton
                state={btnState}
                idleText="Simpan Perubahan"
                successText="Tersimpan!"
                onPress={handleSave}
                disabled={!isDirty || isUploading}
                style={{ marginTop: 10 }}
              />
            </View>

            <View style={styles.securitySection}>
              <Text style={styles.sectionTitle}>Keamanan</Text>
              <Pressable
                style={styles.outlineBtn}
                onPress={() => router.push('/change-password')}
              >
                <Ionicons name="key-outline" size={20} color={Colors.darkNavy} />
                <Text style={styles.outlineBtnText}>Ganti Password</Text>
                <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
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
    padding: 20,
    paddingTop: 24,
    paddingBottom: 40,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: 20,
  },
  avatarPress: {
    width: 100,
    height: 100,
  },
  bigAvatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: Colors.surfaceWhite,
  },
  bigAvatarText: {
    color: Colors.surfaceWhite,
    fontSize: FontSize.display,
    fontWeight: FontWeight.semibold,
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.primary,
    borderWidth: 2,
    borderColor: Colors.surfaceWhite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarHint: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 8,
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
  inputDisabled: {
    opacity: 0.65,
  },
  emailNote: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: -4,
  },
  securitySection: {
    marginTop: 24,
  },
  sectionTitle: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semibold,
    color: Colors.darkNavy,
    marginBottom: 10,
  },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    borderRadius: Radius.md,
    padding: 16,
    backgroundColor: Colors.surfaceWhite,
  },
  outlineBtnText: {
    flex: 1,
    fontSize: FontSize.lg,
    color: Colors.darkNavy,
    fontWeight: FontWeight.semibold,
  },
});
