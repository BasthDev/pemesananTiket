import { ENV } from '../config/env';
import { AuthService } from '../services/auth.service';
import { friendlyError } from './utils';

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return `Request gagal (${res.status})`;
    const json = JSON.parse(text) as { error?: string; message?: string };
    return json.error ?? json.message ?? text;
  } catch {
    return `Request gagal (${res.status})`;
  }
}

// Timeout fetch — tanpa ini request yang hang membuat loading state
// menggantung selamanya di jaringan tidak stabil.
const REQUEST_TIMEOUT_MS = 20_000;

async function fetchWithTimeout(url: string, options: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } catch (e) {
    if (ctrl.signal.aborted) {
      throw new Error('Koneksi timeout — periksa internet Anda lalu coba lagi');
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await AuthService.getAccessToken();
  const res = await fetchWithTimeout(`${ENV.API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!res.ok) {
    const rawMsg = await parseErrorMessage(res);
    throw new Error(friendlyError(new Error(rawMsg), `API Error (${res.status})`));
  }

  return (await res.json()) as T;
}

export async function apiUpload<T>(path: string, formData: FormData): Promise<T> {
  const token = await AuthService.getAccessToken();
  const res = await fetchWithTimeout(`${ENV.API_URL}${path}`, {
    method: 'POST',
    body: formData,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (!res.ok) {
    const rawMsg = await parseErrorMessage(res);
    throw new Error(friendlyError(new Error(rawMsg), `Upload gagal (${res.status})`));
  }

  return (await res.json()) as T;
}
