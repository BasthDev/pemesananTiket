import { resolveApiUrl } from './network';

export const ENV = {
  SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
  API_URL: resolveApiUrl(process.env.EXPO_PUBLIC_API_URL),
} as const;
