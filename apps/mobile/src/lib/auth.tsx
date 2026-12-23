import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { AuthService } from '../services/auth.service';
import {
  UserService,
  type UpdateProfilePayload,
  type UserProfile,
} from '../services/user.service';
import {
  registerForSession as registerNotifications,
  unregisterForSession as unregisterNotifications,
} from '../services/notification.service';

export const PENDING_PROFILE_KEY = 'nyx_pending_profile';

interface AuthContextValue {
  ready: boolean;
  session: Session | null;
  profile: UserProfile | null;
  profileLoading: boolean;
  refreshProfile: () => Promise<UserProfile | null>;
  setProfileLocal: (next: UserProfile) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  ready: false,
  session: null,
  profile: null,
  profileLoading: false,
  refreshProfile: async () => null,
  setProfileLocal: () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const syncPendingProfileIfAny = useCallback(async () => {
    const raw = await AsyncStorage.getItem(PENDING_PROFILE_KEY);
    if (!raw) return;
    try {
      const draft = JSON.parse(raw) as UpdateProfilePayload;
      await UserService.updateProfile(draft);
      await AsyncStorage.removeItem(PENDING_PROFILE_KEY);
    } catch {
      // Keep draft so it can be retried on next refresh/session restore
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    setProfileLoading(true);
    try {
      await syncPendingProfileIfAny();
      const res = await UserService.getProfile();
      setProfile(res.profile);
      return res.profile;
    } catch {
      return null;
    } finally {
      setProfileLoading(false);
    }
  }, [syncPendingProfileIfAny]);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session) {
        await refreshProfile();
        void registerNotifications();
      }
      if (mounted) setReady(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      if (newSession) {
        void refreshProfile();
        void registerNotifications();
      } else {
        void unregisterNotifications();
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [refreshProfile]);

  const signOut = useCallback(async () => {
    await AuthService.signOut();
    await unregisterNotifications();
    setProfile(null);
    setSession(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        ready,
        session,
        profile,
        profileLoading,
        refreshProfile,
        setProfileLocal: setProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
