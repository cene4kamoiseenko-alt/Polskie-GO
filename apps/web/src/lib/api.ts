import { tg, startParam } from './telegram';
import { apiPlatform, isStandalone } from './platform';
import { bootMark } from './boot';

/** Адрес API. Пусто — тот же домен (один сервер). Для Cloudflare Pages задайте VITE_API_URL=https://api.ваш-домен */
export const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

let token: string | null = null;
let authPromise: Promise<void> | null = null;

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

/**
 * fetch з тайм-аутом: при поганому зв'язку запит не «висить» вічно, а завершується
 * зрозумілою помилкою network_timeout / network_error (екран показує «Спробувати ще»).
 */
async function timedFetch(url: string, init: RequestInit = {}, ms = 15_000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const abort = () => ctrl.abort();
  init.signal?.addEventListener('abort', abort, { once: true });
  if (init.signal?.aborted) ctrl.abort();
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new ApiError(0, 'network_timeout');
    throw new ApiError(0, 'network_error');
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', abort);
  }
}

/** Токен зберігається між запусками (7 днів) і прив'язаний до користувача Telegram — повторний вхід без зайвого запиту. */
const AUTH_KEY = 'pg_auth';
/** Чей это токен: игрок Telegram, устройство (вход вне Telegram) или тестовый пользователь. Чужой токен не используется. */
const authOwner = () => String(tg?.initDataUnsafe.user?.id ?? (isStandalone ? 'device' : `dev:${new URLSearchParams(location.search).get('devUser') ?? 100001}`));

/**
 * Ключ устройства (вход вне Telegram, docs/ANDROID_RU.md): выдаёт сервер при создании гостя или при вводе кода переноса. Без него токен после истечения
 * не обновить. Если хранилище недоступно, ключ живёт в памяти до закрытия приложения.
 */
const DEVICE_KEY = 'pg_device';
let memoryKey: string | null = null;
const deviceKey = (): string | null => {
  try {
    return localStorage.getItem(DEVICE_KEY) ?? memoryKey;
  } catch {
    return memoryKey;
  }
};
function saveDeviceKey(k: string) {
  memoryKey = k;
  try {
    localStorage.setItem(DEVICE_KEY, k);
  } catch {
    /* хранилище недоступно */
  }
}
/** Забыть этот аккаунт на устройстве (после удаления аккаунта или выхода). */
export function forgetDevice() {
  memoryKey = null;
  token = null;
  authPromise = null;
  try {
    localStorage.removeItem(DEVICE_KEY);
    localStorage.removeItem(AUTH_KEY);
  } catch {
    /* хранилище недоступно */
  }
}
function savedToken(): string | null {
  try {
    const s = JSON.parse(localStorage.getItem(AUTH_KEY) ?? 'null') as { token: string; owner: string; exp: number } | null;
    if (s && s.owner === authOwner() && s.exp > Date.now() + 3600_000) return s.token;
  } catch {
    /* сховище недоступне */
  }
  return null;
}
function saveToken(t: string) {
  try {
    localStorage.setItem(AUTH_KEY, JSON.stringify({ token: t, owner: authOwner(), exp: Date.now() + 6.5 * 86_400_000 }));
  } catch {
    /* сховище недоступне */
  }
}
token = typeof window !== 'undefined' ? savedToken() : null;
if (token) {
  authPromise = Promise.resolve();
  bootMark('auth');
}

/**
 * Відповіді, запитані з index.html ще до завантаження JS (той самий збережений токен): профіль і дані головної.
 * Кожна віддається один раз (це не кеш); будь-яка невдача (мережа, 401) — null, і застосунок іде звичайним шляхом.
 */
export function takeEarly<T>(path: string): Promise<T | null> | null {
  const w = window as Window & { __pgEarly?: { token: string; data: Record<string, Promise<T | null> | undefined> } };
  const early = w.__pgEarly;
  if (!early || early.token !== token) return null;
  const p = early.data[path];
  delete early.data[path];
  return p ?? null;
}
export const takeEarlyMe = <T,>(): Promise<T | null> | null => takeEarly<T>('/me');

/** Запит, перша відповідь якого могла прийти раніше з index.html (takeEarly). */
export async function apiEarly<T>(path: string): Promise<T> {
  return (await takeEarly<T>(path)) ?? api<T>(path);
}

const json = { 'content-type': 'application/json' };

/** Вход вне Telegram: ключ устройства → токен. Нет ключа — приложение показывает экран приветствия (гость или код из Telegram). */
async function authenticateDevice() {
  const key = deviceKey();
  if (!key) throw new ApiError(401, 'welcome_required');
  const res = await timedFetch(`${API_BASE}/api/auth/device`, { method: 'POST', headers: json, body: JSON.stringify({ deviceKey: key }) });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) {
    // Ключ неизвестен серверу (аккаунт удалён): начинаем сначала.
    forgetDevice();
    throw new ApiError(401, 'welcome_required');
  }
  if (!res.ok) throw new ApiError(res.status, body.error ?? 'auth_failed', body.message);
  token = body.token;
  saveToken(body.token);
  bootMark('auth');
}

/** Новый гость на этом устройстве. */
export async function signInAsGuest(language?: string) {
  const res = await timedFetch(`${API_BASE}/api/auth/guest`, { method: 'POST', headers: json, body: JSON.stringify({ platform: apiPlatform, language, startParam: startParam() ?? undefined }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? 'auth_failed', body.message);
  saveDeviceKey(body.deviceKey);
  token = body.token;
  saveToken(body.token);
  authPromise = Promise.resolve();
}

/** Вход по коду переноса из Telegram (или с другого устройства): устройство получает ключ и входит в тот же аккаунт. */
export async function signInWithCode(code: string) {
  const res = await timedFetch(`${API_BASE}/api/auth/link`, { method: 'POST', headers: json, body: JSON.stringify({ code, platform: apiPlatform }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? 'auth_failed', body.message);
  saveDeviceKey(body.deviceKey);
  token = body.token;
  saveToken(body.token);
  authPromise = Promise.resolve();
}

async function authenticate() {
  if (!tg && isStandalone) return authenticateDevice();
  const res = tg
    ? await timedFetch(`${API_BASE}/api/auth/telegram`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: tg.initData }) })
    : // Поза Telegram — режим розробки (на сервері вмикається DEV_AUTH=true).
      await timedFetch(`${API_BASE}/api/auth/dev`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: Number(new URLSearchParams(location.search).get('devUser') ?? 100001), firstName: new URLSearchParams(location.search).get('devName') ?? 'Podróżnik', startParam: startParam() }),
      });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? 'auth_failed', body.message);
  token = body.token;
  saveToken(body.token);
  bootMark('auth');
}

export function ensureAuth() {
  authPromise ??= authenticate().catch((e) => {
    authPromise = null;
    throw e;
  });
  return authPromise;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  await ensureAuth();
  const doFetch = () =>
    timedFetch(`${API_BASE}/api${path}`, {
      signal: opts.signal,
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${token}`, ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  let res = await doFetch();
  if (res.status === 401) {
    // Токен прострочено — повторна авторизація через initData.
    authPromise = null;
    await ensureAuth();
    res = await doFetch();
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.error ?? 'error', body?.message);
  return body as T;
}

/** Бінарна відповідь API (аудіо) з авторизацією. */
export async function apiBlob(path: string): Promise<Blob> {
  await ensureAuth();
  let res = await timedFetch(`${API_BASE}/api${path}`, { headers: { authorization: `Bearer ${token}` } }, 30_000);
  if (res.status === 401) {
    authPromise = null;
    await ensureAuth();
    res = await timedFetch(`${API_BASE}/api${path}`, { headers: { authorization: `Bearer ${token}` } }, 30_000);
  }
  if (!res.ok) throw new ApiError(res.status, 'blob_failed');
  return res.blob();
}

export async function downloadExport() {
  await ensureAuth();
  const res = await timedFetch(`${API_BASE}/api/me/export`, { headers: { authorization: `Bearer ${token}` } }, 45_000);
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'polski-go-data.json';
  a.click();
}

/** Полный адрес файла, загруженного в админке (/uploads/...), — он хранится на API-сервере. */
export const assetUrl = (u: string) => (u.startsWith('/uploads/') ? `${API_BASE}${u}` : u);

