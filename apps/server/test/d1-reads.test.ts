/**
 * Лимит чтения D1 (2026-11-23): Cloudflare предупредил, что к утру потрачено 75 % суточного бесплатного лимита (5 млн прочитанных
 * строк), — после него база отвечает ошибками до полуночи UTC. Причины: очистки в cron перебирали целые таблицы (telegram_updates,
 * раунды викторины, журнал действий) на каждом запуске; напоминания и приглашения перебирали настройки всех игроков каждые 15 минут;
 * очередь озвучки на каждом шаге пересчитывала все фразы задания. Тест — страж: на реалистичных объёмах запуск cron и шаг озвучки
 * читают ограниченное число строк (meta.rows_read самого D1).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { audioNorm } from '@polski-go/shared';
import { bindDb } from '../src/db';
import { runScheduled } from '../src/jobs';
import { audioId } from '../src/services/audio-catalog';
import { createAudioJob, tickAudioJob } from '../src/services/audio-jobs';
import { disposeEnv, getEnv } from './helpers';
import { fakeTelegram } from './tg-fake';
import { runDailyQuizTick } from '../src/bot/daily/send';
import { writeDailyState } from '../src/bot/daily/state';
import { writeEngageState } from '../src/bot/engage/state';

afterAll(disposeEnv);

let d1: D1Database;
const log: { sql: string; read: number }[] = [];
/** Обёртка D1: каждый запрос — SQL и meta.rows_read. */
function wrap(db: D1Database): D1Database {
  const rec = (q: string, r: { meta?: { rows_read?: number } } | null) => log.push({ sql: q.replace(/\s+/g, ' ').slice(0, 200), read: r?.meta?.rows_read ?? 0 });
  const stmt = (s: D1PreparedStatement, q: string): D1PreparedStatement =>
    new Proxy(s, {
      get(t, p) {
        const v = Reflect.get(t, p) as (...a: unknown[]) => unknown;
        if (p === 'bind') return (...a: unknown[]) => stmt(v.apply(t, a) as D1PreparedStatement, q);
        if (p === 'all' || p === 'run' || p === 'first') return async (...a: unknown[]) => { const r = await v.apply(t, a); rec(q, r as never); return r; };
        if (p === 'raw') return async (...a: unknown[]) => { rec(q, (await t.all()) as never); return v.apply(t, a); };
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  return new Proxy(db, {
    get(t, p) {
      const v = Reflect.get(t, p) as (...a: unknown[]) => unknown;
      if (p === 'prepare') return (q: string) => { const s = v.call(t, q) as D1PreparedStatement & { __sql?: string }; s.__sql = q; return stmt(s, q); };
      if (p === 'batch') return async (list: (D1PreparedStatement & { __sql?: string })[]) => { const rs = (await v.call(t, list)) as never[]; rs.forEach((r, i) => rec(`[batch] ${list[i]?.__sql ?? '?'}`, r)); return rs; };
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}
const measure = async (fn: () => Promise<unknown>) => {
  log.length = 0;
  bindDb(wrap(d1));
  try {
    await fn();
  } finally {
    bindDb(d1);
  }
  return { total: log.reduce((s, x) => s + x.read, 0), top: [...log].sort((a, b) => b.read - a.read).slice(0, 5) };
};

const N = 1500;
beforeAll(async () => {
  d1 = (await getEnv()).env.DB as unknown as D1Database;
  const now = Date.now();
  const q = (v: unknown) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v)}'`);
  const bulk = async (head: string, rows: unknown[][]) => {
    for (let i = 0; i < rows.length; i += 400) await d1.prepare(`${head} VALUES ${rows.slice(i, i + 400).map((r) => `(${r.map(q).join(',')})`).join(',')}`).run();
  };
  const R = (n: number, f: (i: number) => unknown[]) => Array.from({ length: n }, (_, i) => f(i));
  await bulk('INSERT INTO users (id, telegram_id, first_name, referral_code, created_at, last_seen_at)', R(N, (i) => [`d1u${i}`, 6_000_000 + i, 'U', `d1rc${i}`, now - 86_400_000, now]));
  await bulk('INSERT INTO user_settings (user_id, ui_language, reminder_hour, notifications_enabled, updated_at)', R(N, (i) => [`d1u${i}`, 'ru', 8 + (i % 14), i % 5 ? 1 : 0, now - 86_400_000]));
  await bulk('INSERT INTO player_progress (user_id, last_active_day)', R(N, (i) => [`d1u${i}`, null]));
  await bulk('INSERT INTO bot_quiz_players (telegram_id, push_enabled, answered)', R(N, (i) => [6_000_000 + i, 1, 1]));
  // Большие журналы: обновления Telegram за 3 дня, раунды викторины, старые записи журнала действий.
  await bulk('INSERT INTO telegram_updates (update_id, created_at)', R(6000, (i) => [800_000 + i, now - (i % 60) * 3_600_000]));
  await bulk('INSERT INTO admin_audit_logs (id, action, entity, created_at)', R(3000, (i) => [`d1a${i}`, 'update', 'lesson', now - 30 * 86_400_000]));
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { headers: { 'content-type': 'application/json' } }));
});

describe('сколько строк читает cron (лимит D1 — 5 млн в сутки)', () => {
  it('очистки идут по индексам; второй запуск в том же часу не перебирает игроков заново', async () => {
    const t = new Date();
    t.setUTCHours(3, 0, 30, 0); // ночь: ни напоминаний, ни приглашений по часам игроков
    const first = await measure(() => runScheduled(t));
    // Первый запуск часа: перебор поясов и кандидатов допустим, но не на каждом запуске.
    expect(first.total, JSON.stringify(first.top)).toBeLessThan(N * 6);
    const second = await measure(() => runScheduled(new Date(t.getTime() + 15 * 60_000)));
    // Раньше: ~6 тыс. (telegram_updates) + 3 тыс. (журнал) + ~5 N (настройки и игроки викторины) на каждом запуске.
    expect(second.total, JSON.stringify(second.top)).toBeLessThan(300);
  });

  it('новый игрок (настройки изменились) — следующий запуск снова ищет кандидатов', async () => {
    const t = new Date();
    t.setUTCHours(4, 0, 30, 0);
    await runScheduled(t);
    await d1.prepare(`INSERT INTO users (id, telegram_id, first_name, referral_code) VALUES ('d1new', 6999999, 'N', 'd1new')`).run();
    await d1.prepare(`INSERT INTO user_settings (user_id, reminder_hour, notifications_enabled) VALUES ('d1new', 9, 1)`).run();
    const again = await measure(() => runScheduled(new Date(t.getTime() + 15 * 60_000)));
    expect(again.top.some((x) => x.sql.includes('reminder_hour')), JSON.stringify(again.top)).toBe(true);
  });
});

describe('очередь озвучки читает только свою порцию', () => {
  it('шаг задания на 600 фраз читает десятки строк, а не все фразы', async () => {
    const items = Array.from({ length: 600 }, (_, i) => {
      const text = `Fraza kontrolna ${i}.`;
      return { id: audioId(audioNorm(text)), text, model: 'eleven_flash_v2_5' as const };
    });
    const { id } = await createAudioJob({ title: 'D1', items, maxCredits: 0 });
    // Без ключа ElevenLabs шаг останавливает задание с причиной — но сначала берёт порцию; важно, сколько он прочитал.
    const r = await measure(() => tickAudioJob(id, 10));
    expect(r.total, JSON.stringify(r.top)).toBeLessThan(120);
  });

  // Карточки добавляют ~3 строки на человека пачки (история карточек по индексу, проверка «карточка уже ушла», данные карточки):
  // при 100 людях за запуск — сотни строк, при лимите D1 в 5 млн в сутки это незаметно. Граница — 4 строки на человека.
  it('рассылка вопроса дня с карточками бота читает не больше, чем без них, + 4 строки на человека', async () => {
    // 10 игроков «вернулись бы» 2026-12-05 (7 дней без занятий): для них правило выбирает карточку, остальным — вопрос.
    await d1.prepare(`UPDATE player_progress SET last_active_day = '2026-11-28' WHERE user_id IN (${Array.from({ length: 10 }, (_, i) => `'d1u${i}'`).join(',')})`).run();
    await writeDailyState({ enabled: true, sendAt: '12:00', startDay: '2026-12-04' });
    fakeTelegram();
    try {
      await writeEngageState({ enabled: false, channel: false });
      const off = await measure(() => runDailyQuizTick(new Date('2026-12-04T11:01:00Z')));
      await writeEngageState({ enabled: true });
      const on = await measure(() => runDailyQuizTick(new Date('2026-12-05T11:01:00Z')));
      expect(on.total, JSON.stringify(on.top)).toBeLessThan(off.total + 4 * 100);
      // Разовое приглашение в канал (2026-12-14): две колонки в той же выборке людей, захват и отметка — тоже не больше 4 строк на человека.
      await writeEngageState({ enabled: false, channel: true });
      const invite = await measure(() => runDailyQuizTick(new Date('2026-12-08T11:01:00Z')));
      expect(invite.total, JSON.stringify(invite.top)).toBeLessThan(off.total + 4 * 100);
    } finally {
      vi.unstubAllGlobals();
      await writeDailyState({ enabled: false });
      await writeEngageState({ enabled: false, channel: false });
    }
  });
});

describe('тик канала читает только то, что нужно (1.0, этап 4)', () => {
  it('вне окна предпросмотра и слотов — одна строка настроек; в окне — строки одного дня; план канала в 15-минутном cron — по индексу дней', async () => {
    const { ensureChannelPlan } = await import('../src/channel/plan');
    const { runChannelTick } = await import('../src/channel/tick');
    const { slotAt, writeChannelSettings } = await import('../src/channel/state');
    // Год истории канала: 3 строки в день, 365 дней. Даты — в 2020 году, чтобы не пересечься с планом, который 15-минутный
    // cron (тест выше) пишет с сегодняшнего дня.
    const old = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10));
    for (let i = 0; i < old.length; i += 100) {
      const rows = old.slice(i, i + 100).flatMap((d) => ['test1', 'post', 'test2'].map((s) => `('${d}','${s}','ch-hist-${d}-${s}','published',0)`));
      await d1.prepare(`INSERT INTO channel_posts (day, slot, item_id, status, updated_at) VALUES ${rows.join(',')}`).run();
    }
    await writeChannelSettings({ enabled: true, ownerTelegramId: 777, ownerName: 'O' });
    await ensureChannelPlan('2027-01-11');
    fakeTelegram();
    try {
      const idle = await measure(() => runChannelTick(slotAt('2027-01-11', '06:00')));
      expect(idle.total, JSON.stringify(idle.top)).toBeLessThanOrEqual(2);
      const busy = await measure(() => runChannelTick(slotAt('2027-01-11', '12:30')));
      expect(busy.total, JSON.stringify(busy.top)).toBeLessThan(30);
      const plan = await measure(() => ensureChannelPlan('2027-01-11'));
      expect(plan.total, JSON.stringify(plan.top)).toBeLessThan(60);
    } finally {
      vi.unstubAllGlobals();
      await writeChannelSettings({ enabled: false });
    }
  });
});

describe('значки после урока не перебирают всю историю игрока (2026-11-30)', () => {
  it('игрок, прошедший все уроки: подсчёт после события читает десятки строк, а не все уроки', async () => {
    const { evaluateAchievements } = await import('../src/services/achievements');
    const now = Date.now();
    await d1.prepare(`INSERT INTO users (id, telegram_id, first_name, referral_code) VALUES ('d1badge', 6888888, 'B', 'd1badge')`).run();
    await d1.prepare(`INSERT INTO player_progress (user_id, lessons_completed) VALUES ('d1badge', 180)`).run();
    const ids = (await d1.prepare(`SELECT id FROM lessons`).all<{ id: string }>()).results.map((r) => r.id);
    expect(ids.length).toBeGreaterThanOrEqual(150);
    for (let i = 0; i < ids.length; i += 100)
      await d1.prepare(`INSERT INTO user_lesson_progress (user_id, lesson_id, completions, stars, first_completed_at) VALUES ${ids.slice(i, i + 100).map((id) => `('d1badge', '${id}', 1, 3, ${now})`).join(',')}`).run();
    const r = await measure(() => evaluateAchievements('d1badge', null));
    expect(r.total, JSON.stringify(r.top)).toBeLessThan(150);
  });
});

describe('профиль игрока читает только своё (2026-11-30)', () => {
  it('чужой профиль игрока со всеми уроками: уроки игрока + десятки строк, без перебора игроков, друзей и инвентаря', async () => {
    const { playerProfile } = await import('../src/services/player');
    const now = Date.now();
    await d1.prepare(`INSERT INTO users (id, telegram_id, first_name, referral_code) VALUES ('d1prof', 6888889, 'P', 'd1prof')`).run();
    await d1.prepare(`INSERT INTO user_settings (user_id, ui_language, updated_at) VALUES ('d1prof', 'ru', ${now})`).run();
    await d1.prepare(`INSERT INTO player_progress (user_id, lessons_completed) VALUES ('d1prof', 180)`).run();
    const ids = (await d1.prepare(`SELECT id FROM lessons`).all<{ id: string }>()).results.map((r) => r.id);
    for (let i = 0; i < ids.length; i += 100)
      await d1.prepare(`INSERT INTO user_lesson_progress (user_id, lesson_id, completions, stars, first_completed_at) VALUES ${ids.slice(i, i + 100).map((id) => `('d1prof', '${id}', 1, 3, ${now})`).join(',')}`).run();
    // Чужие дружбы и значки — их профиль читать не должен.
    await d1.prepare(`INSERT INTO friendships (id, requester_id, addressee_id, status, created_at) VALUES ${Array.from({ length: 300 }, (_, i) => `('d1f${i}', 'd1u${i}', 'd1u${i + 1}', 'ACCEPTED', ${now})`).join(',')}`).run();
    await d1.prepare(`INSERT INTO user_badges (user_id, family, level, unlocked_at) VALUES ${Array.from({ length: 300 }, (_, i) => `('d1u${i}', 'lekcje', 1, ${now})`).join(',')}`).run();
    const r = await measure(() => playerProfile('d1u7', 'd1prof'));
    expect(r.total, JSON.stringify(r.top)).toBeLessThan(ids.length + 150);
  });
});
