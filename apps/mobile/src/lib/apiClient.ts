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

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await AuthService.getAccessToken();
  const res = await fetch(`${ENV.API_URL}${path}`, {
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
  const res = await fetch(`${ENV.API_URL}${path}`, {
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
