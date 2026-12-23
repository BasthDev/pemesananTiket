import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { apiRequest } from '../lib/apiClient';

// Tampilkan notifikasi bahkan saat app di foreground.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let registeredToken: string | null = null;

async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Umum',
    importance: AndroidImportance.DEFAULT,
  });
}

// registerForSession dipanggil setiap ada session (login/app start).
// Semua error di-swallow — notifikasi adalah fitur opsional, tidak boleh
// mengganggu flow auth/booking. Butuh dev build (bukan Expo Go) untuk
// mendapatkan FCM token native.
export async function registerForSession(): Promise<void> {
  try {
    if (!Device.isDevice) return; // simulator/emulator tidak support FCM
    if (Platform.OS === 'web') return;

    await ensureAndroidChannel();

    const { status: existing } = await Notifications.getPermissionsAsync();
    let status = existing;
    if (existing !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      status = req.status;
    }
    if (status !== 'granted') return;

    const token = await Notifications.getDevicePushTokenAsync();
    const fcmToken = typeof token.data === 'string' ? token.data : null;
    if (!fcmToken || fcmToken === registeredToken) return;

    await apiRequest<{ status: string; enabled?: boolean }>(
      '/api/v1/notifications/devices',
      {
        method: 'POST',
        body: JSON.stringify({
          token: fcmToken,
          platform: Platform.OS,
        }),
      },
    );
    registeredToken = fcmToken;
    // res.enabled=false → backend belum diset Firebase; token tetap
    // tersimpan dan akan aktif otomatis begitu kredensial diisi.
  } catch {
    // non-fatal: skip notifikasi
  }
}

// unregisterForSession dipanggil saat logout.
export async function unregisterForSession(): Promise<void> {
  if (!registeredToken) return;
  try {
    await apiRequest('/api/v1/notifications/devices', {
      method: 'DELETE',
      body: JSON.stringify({ token: registeredToken }),
    });
  } catch {
    // abaikan — token akan dibersihkan server-side saat invalid
  } finally {
    registeredToken = null;
  }
}
