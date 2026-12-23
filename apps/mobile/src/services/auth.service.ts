import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/utils';

export const AuthService = {
  async signIn(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      throw new Error(friendlyError(error, 'Login gagal. Silakan coba lagi.'));
    }
    return data;
  },

  async signUp(email: string, password: string) {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });
    if (error) {
      throw new Error(friendlyError(error, 'Pendaftaran gagal. Silakan coba lagi.'));
    }

    // Supabase returns a fake success with empty identities when email already exists
    const identities = data.user?.identities;
    if (identities && identities.length === 0) {
      throw new Error('Email ini sudah terdaftar. Silakan langsung masuk.');
    }

    return data;
  },

  async verifySignupOtp(email: string, token: string) {
    const { data, error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: token.trim(),
      type: 'signup',
    });
    if (error) {
      throw new Error(friendlyError(error, 'Kode OTP salah atau sudah kedaluwarsa.'));
    }
    return data;
  },

  async resendSignupOtp(email: string) {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: email.trim(),
    });
    if (error) {
      throw new Error(friendlyError(error, 'Gagal mengirim ulang kode OTP.'));
    }
  },

  async sendEmailOtp(email: string) {
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
    });
    if (error) {
      throw new Error(friendlyError(error, 'Gagal mengirim kode OTP ke email.'));
    }
  },

  async changePassword(params: {
    email: string;
    oldPassword: string;
    newPassword: string;
  }) {
    const { error: verifyErr } = await supabase.auth.signInWithPassword({
      email: params.email.trim(),
      password: params.oldPassword,
    });
    if (verifyErr) {
      throw new Error('Password lama tidak sesuai.');
    }

    const { error: updateErr } = await supabase.auth.updateUser({
      password: params.newPassword,
    });
    if (updateErr) {
      throw new Error(friendlyError(updateErr, 'Gagal mengganti password.'));
    }
  },

  async sendPasswordResetOtp(email: string) {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
    if (error) {
      throw new Error(friendlyError(error, 'Gagal mengirim kode OTP ke email.'));
    }
  },

  async verifyRecoveryOtp(email: string, token: string) {
    const { data, error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: token.trim(),
      type: 'recovery',
    });
    if (error) {
      throw new Error(friendlyError(error, 'Kode OTP salah atau sudah kedaluwarsa.'));
    }
    return data;
  },

  async updatePassword(newPassword: string) {
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });
    if (error) {
      throw new Error(friendlyError(error, 'Gagal mengganti password.'));
    }
  },

  async signOut() {
    try {
      await supabase.auth.signOut();
    } catch {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    }
  },

  async getAccessToken(): Promise<string | null> {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  },
};
