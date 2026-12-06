import { bacaBersama, tulisCookie } from '@/lib/alamat';
const API_URL = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? 'http://localhost:7889' : '');
const BASE = `${API_URL}/api/v1`;

const TOKEN_KEY = 'bakeshop-token';
const DEVICE_ID_KEY = 'bakeshop-device-id';
const LEGACY_REFRESH_KEY = 'bakeshop-refresh-token';

localStorage.removeItem(LEGACY_REFRESH_KEY);

// Token + ID perangkat di cookie bersama `.tbksanti.id` (2 Des 2026), supaya
// login di tbksanti.id/masuk berlaku di <cabang>.tbksanti.id/kasir. Lihat
// src/lib/alamat.ts. Nama cookie SAMA dengan storefront.
const COOKIE_TOKEN = 'tbk_token';
const COOKIE_DEVICE = 'tbk_device';

export function getToken(): string | null {
  return bacaBersama(COOKIE_TOKEN, TOKEN_KEY, true);
}

export function setToken(token: string | null) {
  tulisCookie(COOKIE_TOKEN, token);
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* abaikan */ }
}

// Device fingerprint: random UUID generated once per browser profile.
// Sejak 2 Des 2026 disimpan di cookie bersama, jadi satu peramban = satu
// perangkat di semua cabang dan semua alamat. Nilai lama di localStorage
// dipindah sekali, jadi perangkat yang sudah disetujui tidak disetujui ulang.
export function getDeviceFingerprint(): string {
  let id = bacaBersama(COOKIE_DEVICE, DEVICE_ID_KEY, false);
  if (!id) {
    id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
    tulisCookie(COOKIE_DEVICE, id);
    try { localStorage.setItem(DEVICE_ID_KEY, id); } catch { /* abaikan */ }
  }
  return id;
}

export interface ApiRes<T = any> {
  code: number;
  message: string;
  body?: T;
  error?: any;
  meta?: { total: number; page: number; limit: number };
}

async function request<T = any>(method: string, path: string, body?: any, isFormData?: boolean): Promise<ApiRes<T>> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (!isFormData) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: isFormData ? body : body ? JSON.stringify(body) : undefined,
  });

  const data: ApiRes<T> = await res.json();

  if (!res.ok || data.code >= 400) {
    const msg = typeof data.error === 'string' ? data.error : data.message || 'Request failed';
    // Status ikut dibawa supaya pemanggil bisa membedakan "sesi ditolak"
    // (401/403) dari gangguan lain.
    throw Object.assign(new Error(msg), { status: res.status });
  }

  return data;
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: any) => request<T>('POST', path, body),
  put: <T = any>(path: string, body?: any) => request<T>('PUT', path, body),
  patch: <T = any>(path: string, body?: any) => request<T>('PATCH', path, body),
  del: <T = any>(path: string) => request<T>('DELETE', path),
  upload: <T = any>(path: string, formData: FormData) => request<T>('POST', path, formData, true),
};

/**
 * URL berkas unggahan (`/storage/...`). Di produksi backend satu domain
 * dengan POS, jadi path relatif cukup; saat pengembangan backend ada di port
 * lain.
 */
export function urlBerkas(path?: string | null): string {
  if (!path) return '';
  return path.startsWith('/') ? `${API_URL}${path}` : path;
}
