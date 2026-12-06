/**
 * Аудит безопасности 2026-12 (docs/SECURITY_AUDIT_2026-12.md): ни один закрытый маршрут API нельзя открыть без входа.
 *  • перебираются ВСЕ маршруты приложения (`app.routes`), а не выбранные вручную: новый маршрут попадает под проверку сам;
 *  • открытые без входа маршруты перечислены явно — новый открытый маршрут роняет тест, пока его не внесут сюда осознанно;
 *  • каждый закрытый маршрут проверяется и с закодированным переводом строки в параметрах (%0A, %0D, U+2028, U+2029):
 *    в Hono до 4.13.16 маршрутизатор RegExpRouter для таких путей мог пропустить middleware с «*» (GHSA-h7mg-cq63-vhpq) —
 *    обработчик выполнился бы без проверки входа.
 * Допустимый ответ: отказ проверки входа (401 `unauthorized`) или «такого адреса нет» самого Hono (404 `404 Not Found`, ни
 * один маршрут не совпал). Любой другой ответ значит, что до обработчика дошли без входа.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { resetRateLimits } from '../src/hono';
import { disposeEnv, getEnv, login } from './helpers';

afterAll(disposeEnv);

/** Открытые без входа маршруты игрока (вход, проверка выкладки, готовые MP3, отчёты об ошибках). */
const PUBLIC_API = new Set([
  'GET /api/health',
  'GET /api/audio/:fp/:file',
  'POST /api/client-errors',
  'POST /api/csp-report',
  'POST /api/auth/telegram',
  'POST /api/auth/dev',
  'POST /api/auth/guest',
  'POST /api/auth/device',
  'POST /api/auth/link',
]);
/** Открытые без входа маршруты админки. */
const PUBLIC_ADMIN = new Set(['POST /api/admin/login']);

/** Закодированные переводы строки: LF, CR, LINE SEPARATOR, PARAGRAPH SEPARATOR. */
const TERMINATORS = ['%0A', '%0D', '%E2%80%A8', '%E2%80%A9'];

type Route = { method: string; path: string };

async function apiRoutes(): Promise<Route[]> {
  const { app } = await getEnv();
  const seen = new Set<string>();
  const out: Route[] = [];
  for (const r of app.routes) {
    // Middleware (`use`) и «прочее → 404» — маршруты с «*»; проверяются обработчики конкретных адресов.
    if (r.method === 'ALL' || !r.path.startsWith('/api/') || r.path.includes('*')) continue;
    const key = `${r.method} ${r.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ method: r.method, path: r.path });
  }
  return out;
}

/** Подставить значение во все параметры шаблона (`:id`, `:id{…}`). */
const fill = (path: string, value: string) => path.replace(/:[A-Za-z0-9_]+(\{[^}]*\})?/g, value);

async function hit(method: string, url: string, headers: Record<string, string> = {}) {
  const { app, env } = await getEnv();
  // Перебор шлёт сотни запросов: счётчик в памяти сбрасывается, чтобы ответом была проверка входа, а не 429.
  resetRateLimits();
  const init: RequestInit = { method, headers: { ...headers } };
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = '{}';
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
  }
  const res = await app.request(url, init, env);
  return { status: res.status, text: await res.text() };
}

/** Ответ проверки входа или «адреса нет» от самого Hono — обработчик маршрута не выполнялся. */
function guarded(r: { status: number; text: string }, codes: string[]) {
  if (r.status === 404 && r.text === '404 Not Found') return true;
  if (r.status !== 401 && r.status !== 403) return false;
  try {
    return codes.includes((JSON.parse(r.text) as { error?: string }).error ?? '');
  } catch {
    return false;
  }
}

describe('закрытые маршруты API: без входа обработчик не выполняется', () => {
  it('открытые маршруты — только перечисленные; все остальные без токена отвечают 401', async () => {
    const routes = await apiRoutes();
    expect(routes.length).toBeGreaterThan(100);
    const open: string[] = [];
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      if (PUBLIC_API.has(key) || PUBLIC_ADMIN.has(key)) continue;
      const res = await hit(r.method, fill(r.path, 'x'));
      if (!(res.status === 401 && guarded(res, ['unauthorized']))) open.push(`${key} → ${res.status} ${res.text.slice(0, 80)}`);
    }
    expect(open).toEqual([]);
  });

  it('перевод строки в параметрах (%0A, %0D, U+2028, U+2029) не обходит проверку входа', async () => {
    const routes = (await apiRoutes()).filter((r) => r.path.includes('/:') && !PUBLIC_API.has(`${r.method} ${r.path}`) && !PUBLIC_ADMIN.has(`${r.method} ${r.path}`));
    expect(routes.length).toBeGreaterThan(20);
    const bypass: string[] = [];
    for (const r of routes)
      for (const t of TERMINATORS) {
        for (const value of [`x${t}`, `${t}x`, `x${t}y`]) {
          const res = await hit(r.method, fill(r.path, value));
          if (!guarded(res, ['unauthorized'])) bypass.push(`${r.method} ${fill(r.path, value)} → ${res.status} ${res.text.slice(0, 80)}`);
        }
      }
    expect(bypass).toEqual([]);
  });

  it('перевод строки в конце пути без параметров тоже не открывает обработчик', async () => {
    const routes = (await apiRoutes()).filter((r) => !r.path.includes('/:') && !PUBLIC_API.has(`${r.method} ${r.path}`) && !PUBLIC_ADMIN.has(`${r.method} ${r.path}`));
    const bypass: string[] = [];
    for (const r of routes)
      for (const t of TERMINATORS) {
        const res = await hit(r.method, `${r.path}${t}`);
        if (!guarded(res, ['unauthorized'])) bypass.push(`${r.method} ${r.path}${t} → ${res.status} ${res.text.slice(0, 80)}`);
      }
    expect(bypass).toEqual([]);
  });

  it('токен игрока не открывает админку — ни обычным путём, ни с переводом строки', async () => {
    const { token } = await login();
    const auth = { authorization: `Bearer ${token}` };
    const routes = (await apiRoutes()).filter((r) => r.path.startsWith('/api/admin/') && !PUBLIC_ADMIN.has(`${r.method} ${r.path}`));
    expect(routes.length).toBeGreaterThan(30);
    const open: string[] = [];
    for (const r of routes)
      for (const value of ['x', ...TERMINATORS.map((t) => `x${t}`)]) {
        if (value !== 'x' && !r.path.includes('/:')) continue;
        const res = await hit(r.method, fill(r.path, value), auth);
        if (!guarded(res, ['unauthorized', 'forbidden'])) open.push(`${r.method} ${fill(r.path, value)} → ${res.status} ${res.text.slice(0, 80)}`);
      }
    expect(open).toEqual([]);
  });
});
