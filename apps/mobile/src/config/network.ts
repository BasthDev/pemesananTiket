import Constants from 'expo-constants';
import { Platform } from 'react-native';

export function getLocalServerHost(): string {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants as unknown as { manifest2?: { extra?: { expoGo?: { debuggerHost?: string } } } })
      .manifest2?.extra?.expoGo?.debuggerHost;
  if (hostUri) return hostUri.split(':')[0];
  if (Platform.OS === 'android') return '10.0.2.2';
  return 'localhost';
}

export function resolveApiUrl(envUrl?: string, port = 8080, prefix = '/api/v1'): string {
  if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    return envUrl.replace(/\/+$/, '');
  }
  return `http://${getLocalServerHost()}:${port}${prefix}`;
}
