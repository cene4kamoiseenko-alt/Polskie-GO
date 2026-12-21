/**
 * «Мой год» (2026-12-21, services/recap.ts): каждая цифра — из действий игрока этого года; вне сезона итогов нет;
 * сообщение другу — постер образа с подписью и ссылкой-приглашением. Часы — поддельные: тест не зависит от сегодняшней даты.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq, inArray } from 'drizzle-orm';
import { RECAP_STYLES, UI_LANGS, type Recap, type RecapStyle } from '@polski-go/shared';
import { db } from '../src/db';
import { cities, cityRoutes, dailyActivity, learningSessions, lessons, playerProgress, userLessonProgress, userSettings, userVocabulary, users, vocabularyEntries } from '../src/db/schema';
import { recap, recapCaption } from '../src/services/recap';
import { disposeEnv, getEnv, login } from './helpers';
import { fakeTelegram } from './tg-fake';

afterAll(disposeEnv);
const DEC = new Date('2026-12-21T12:00:00Z');
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: DEC });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type P = Awaited<ReturnType<typeof login>>;
const day = (p: P, key: string, v: Partial<typeof dailyActivity.$inferInsert> = {}) =>
  db.insert(dailyActivity).values({ userId: p.user.id, day: key, xp: 30, lessons: 1, exercises: 10, correct: 8, seconds: 300, ...v });
const session = (p: P, iso: string, status: 'FINISHED' | 'ACTIVE' = 'FINISHED') =>
  db.insert(learningSessions).values({ userId: p.user.id, mode: 'FIVE_MIN', status, items: [], startedAt: new Date(iso) });
const open = async (p: P, now = DEC) => {
  const r = await recap(p.user.id, now);
  if (!r.open) throw new Error('closed');
  return r as Recap;
};

describe('итоги года', () => {
  it('вне сезона — { open: false }, поделиться нельзя', async () => {
    const p = await login();
    await day(p, '2026-12-01');
    vi.setSystemTime(new Date('2026-12-10T12:00:00Z'));
    expect((await p.call('GET', '/api/recap')).body).toEqual({ open: false });
    const res = await p.call('POST', '/api/recap/share', {});
    expect(res.status).toBe(404);
  });

  it('новичок без занятий: пустой список дней, образ «Śmiałek», делиться нечем', async () => {
    const p = await login();
    const r = await open(p);
    expect(r).toMatchObject({ year: 2026, until: '2026-12-21', days: { list: [], streak: 0 }, best: null, minutes: 0, hours: null, style: 'smialek', cities: [] });
    expect((await p.call('POST', '/api/recap/share', {})).status).toBe(404);
  });

  it('дни, минуты, лучший день и цепочка — только этого года; пустые строки активности не считаются днём', async () => {
    const p = await login();
    await db.update(users).set({ createdAt: new Date('2025-06-01T10:00:00Z') }).where(eq(users.id, p.user.id));
    await db.update(playerProgress).set({ streakBest: 50 }).where(eq(playerProgress.userId, p.user.id));
    await day(p, '2025-12-31', { xp: 999, seconds: 6000 });
    await day(p, '2026-11-30');
    await day(p, '2026-12-01', { xp: 220, lessons: 3, newWords: 21 });
    await day(p, '2026-12-02');
    await day(p, '2026-12-10', { xp: 0, lessons: 0, exercises: 0, correct: 0, seconds: 0 });
    const r = await open(p);
    expect(r.days.list).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
    // Рекорд серии 50 мог быть в прошлом году — для старого игрока считается цепочка дней этого года.
    expect(r.days.streak).toBe(3);
    expect(r.best).toEqual({ day: '2026-12-01', xp: 220, lessons: 3, words: 21 });
    expect(r.minutes).toBe(15);
    expect(r.xp).toBe(280);
  });

  it('серия с заморозкой: у пришедшего в этом году — его рекорд, но не длиннее, чем он с нами', async () => {
    const p = await login();
    await db.update(users).set({ createdAt: new Date('2026-12-12T10:00:00Z') }).where(eq(users.id, p.user.id));
    for (const d of ['2026-12-12', '2026-12-13', '2026-12-15']) await day(p, d);
    await db.update(playerProgress).set({ streakBest: 4 }).where(eq(playerProgress.userId, p.user.id));
    expect((await open(p)).days.streak).toBe(4);
    await db.update(playerProgress).set({ streakBest: 40 }).where(eq(playerProgress.userId, p.user.id));
    expect((await open(p)).days.streak).toBe(10);
  });

  it('любимый час — по часам игрока, с переходом на зимнее время; незаконченные занятия не считаются', async () => {
    const p = await login();
    await day(p, '2026-12-01');
    await db.update(userSettings).set({ timezone: 'Europe/Warsaw' }).where(eq(userSettings.userId, p.user.id));
    // Варшава: летом UTC+2, зимой UTC+1 — всё это 23 часа.
    for (const t of ['2026-08-01T21:10:00Z', '2026-08-02T21:40:00Z', '2026-12-01T22:05:00Z', '2026-12-02T22:55:00Z']) await session(p, t);
    expect((await open(p)).hours).toBeNull();
    await session(p, '2026-12-03T09:00:00Z');
    await session(p, '2026-12-04T09:00:00Z', 'ACTIVE');
    const r = await open(p);
    expect(r.hours).toHaveLength(24);
    expect(r.hours![23]).toBe(4);
    expect(r.hours![10]).toBe(1);
    expect(r.style).toBe('sowa');
    expect(r.why).toBe(80);
  });

  it('слова: счёт за год, избранное без занятий не считается; угадайка — самое упрямое слово и два своих', async () => {
    const p = await login();
    await day(p, '2026-12-01');
    const v = await db.select().from(vocabularyEntries).orderBy(asc(vocabularyEntries.pl)).limit(200);
    const w = v.filter((x) => x.pl.length <= 10).slice(0, 5);
    const at = new Date('2026-12-01T10:00:00Z');
    const add = (i: number, x: Partial<typeof userVocabulary.$inferInsert>) => db.insert(userVocabulary).values({ userId: p.user.id, entryId: w[i].id, timesSeen: 5, addedAt: at, ...x });
    await add(0, { timesWrong: 4, timesCorrect: 1 });
    await add(1, { timesWrong: 1, timesCorrect: 6 });
    await add(2, { timesCorrect: 9 });
    await add(3, { timesSeen: 0, favorite: true });
    await add(4, { addedAt: new Date('2025-10-01T10:00:00Z'), timesWrong: 9 });
    const r = await open(p);
    expect(r.words.total).toBe(3);
    expect(r.words.cloud.map((x) => x.pl)).toEqual([w[2].pl, w[1].pl, w[0].pl]);
    expect(r.words.nut).toMatchObject({ pl: w[0].pl, wrong: 4, others: [w[1].pl, w[2].pl] });
    // Два слова с одинаковым числом ошибок — «самого упрямого» нет, загадку не показываем.
    await db.update(userVocabulary).set({ timesWrong: 4 }).where(eq(userVocabulary.entryId, w[1].id));
    expect((await open(p)).words.nut).toBeNull();
  });

  it('города — по урокам, впервые пройденным в этом году, в порядке маршрута', async () => {
    const p = await login();
    await day(p, '2026-12-01');
    const route = await db.select().from(cities).where(eq(cities.status, 'PUBLISHED')).orderBy(asc(cities.order)).limit(3);
    for (const c of [...route].reverse()) {
      const routes = await db.select({ id: cityRoutes.id }).from(cityRoutes).where(eq(cityRoutes.cityId, c.id));
      const ls = await db.select({ id: lessons.id }).from(lessons).where(inArray(lessons.routeId, routes.map((x) => x.id))).limit(2);
      await db.insert(userLessonProgress).values(ls.map((l) => ({ userId: p.user.id, lessonId: l.id, completions: 1, stars: 2, firstCompletedAt: new Date('2026-11-05T10:00:00Z') })));
    }
    const r = await open(p);
    expect(r.cities.map((c) => c.slug)).toEqual(route.map((c) => c.slug));
    expect(r.cities.every((c) => c.lessons === 2 && !c.passed)).toBe(true);
    expect(r.style).toBe('obiezyswiat');
    expect(r.why).toBe(3);
  });

  it('в январе итоги — про прошедший год, занятия января в них не попадают', async () => {
    const p = await login();
    await day(p, '2026-12-30');
    await day(p, '2027-01-02');
    const r = await open(p, new Date('2027-01-05T10:00:00Z'));
    expect(r.until).toBe('2026-12-31');
    expect(r.days.list).toEqual(['2026-12-30']);
  });

  it('«Поделиться»: постер образа, подпись с цифрами и кнопка с реферальной ссылкой', async () => {
    const { env } = await getEnv();
    env.WEB_APP_URL = 'https://polski.example/';
    const p = await login();
    await db.update(userSettings).set({ uiLanguage: 'ru' }).where(eq(userSettings.userId, p.user.id));
    await day(p, '2026-12-20');
    const calls = fakeTelegram((c) => (c.method === 'savePreparedInlineMessage' ? new Response(JSON.stringify({ ok: true, result: { id: 'pm-1' } }), { headers: { 'content-type': 'application/json' } }) : undefined));
    const got = await p.call('GET', '/api/recap');
    expect(got.body.share.story).toMatch(/^https:\/\/polski\.example\/bot\/recap\/2026\/smialek-story\.jpg\?v=/);
    const res = await p.call('POST', '/api/recap/share', {});
    expect(res.body).toEqual({ id: 'pm-1' });
    const { result } = calls.find((c) => c.method === 'savePreparedInlineMessage')!.params;
    expect(result.photo_url).toMatch(/\/bot\/recap\/2026\/smialek-card\.jpg\?v=/);
    expect(result.caption).toBe('Мой 2026 с польским: 1 день. По итогам года я — Śmiałek (смельчак). Учим польский вместе? 🇵🇱');
    expect(result.reply_markup.inline_keyboard[0][0].url).toBe(got.body.share.link);
    expect(got.body.share.link).toMatch(/startapp=ref_/);
  });

  it('подпись помещается в историю (200 знаков) у любого образа и языка', () => {
    for (const lang of UI_LANGS) {
      for (const style of Object.keys(RECAP_STYLES) as RecapStyle[]) {
        const text = recapCaption(lang, { year: 2026, days: 365, words: 1508, cities: 20, style });
        expect([...text].length, text).toBeLessThanOrEqual(200);
      }
    }
  });
});
