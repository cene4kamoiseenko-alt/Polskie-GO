/**
 * Лишние плашки в интерфейсе (жалоба игрока 2026-12, урок waw-2-uprzejmosc: «Большое спасибо» из плашек «Dziękuję», «bardzo», «proszę»;
 * игрок собрал все три и получил «Неверно» без объяснения). Проверяется в браузере:
 *  • урок: у задания из плашек с лишними плашками видна подсказка «Нужны не все слова»; ответ «верная фраза + все лишние» неверен,
 *    и панель ответа называет лишние слова;
 *  • миссия Żabka: то же у шага «Poproszę hot doga i wodę», лишние «woda» и «hot dog» названы целыми плашками.
 * Вызывается из scripts/browser-check.ts (раздел «Лишние плашки»).
 */
import { resolve } from 'node:path';
import type { Browser, Page } from 'playwright';
import { normalize, sentenceTiles, tileWords, type ExerciseItem, type OrderData, type TextData } from '../../packages/shared/src/index';
import { MISSIONS } from '../../apps/server/src/content/missions';
import type { Stand } from './stand';

const ROOT = resolve(import.meta.dirname, '../..');

type Check = (cond: unknown, msg: string) => void;

const exact = (w: string) => new RegExp(`^${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/** Плашки без одной копии каждой плашки ответа: что остаётся сверх ответа. */
function without(tiles: readonly string[], used: readonly string[]): string[] {
  const rest = tiles.slice();
  for (const u of used) {
    const at = rest.findIndex((x) => normalize(x) === normalize(u));
    if (at >= 0) rest.splice(at, 1);
  }
  return rest;
}

/** Плашки задания и слова верного ответа (для сборки — плашки ответа, для перевода и диктанта — слова первого принятого ответа). */
function tilesOf(i: ExerciseItem): { order: boolean; tiles: string[]; answer: string[] } | null {
  if (i.type === 'BUILD_SENTENCE' || i.type === 'WORD_ORDER') return { order: true, tiles: (i.data as OrderData).tokens, answer: (i.data as OrderData).answer };
  if (i.type === 'SENTENCE_TRANSLATION' || i.type === 'DICTATION') return { order: false, tiles: sentenceTiles(i.data as TextData), answer: tileWords((i.data as TextData).accepted[0]) };
  return null;
}

export async function spareScenarios({ stand, browser, screens, check, errors }: { stand: Stand; browser: Browser; screens: string; check: Check; errors?: string[] }) {
  const { base, login, sessionItems, correctAnswers } = stand;
  // Тот же модуль, что у стенда (тот же путь): та же база.
  const { playSession, lessonId: lessonIdOf } = await import(ROOT + '/apps/server/test/helpers.ts');
  const { db } = await import(ROOT + '/apps/server/src/db/index.ts');
  const { playerProgress } = await import(ROOT + '/apps/server/src/db/schema.ts');
  const { eq } = await import('drizzle-orm');

  async function userPage(devUser: string) {
    const u = await login();
    await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
    await u.call('PATCH', '/api/me/settings', { theme: 'dark', reducedMotion: true });
    await db.update(playerProgress).set({ lessonsCompleted: 1 }).where(eq(playerProgress.userId, u.user.id));
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page: Page = await context.newPage();
    if (errors) page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(({ token, devUser }) => {
      localStorage.setItem('pg_auth', JSON.stringify({ token, owner: `dev:${devUser}`, exp: Date.now() + 86_400_000 }));
    }, { token: u.token, devUser });
    return { ...u, page, context, url: (path: string) => `${base}${path}?devUser=${devUser}` };
  }

  /**
   * Открыть урок на задании `pick` (предыдущие задания засчитаны через API), собрать «верная фраза + все лишние плашки», проверить подсказку
   * до ответа и строку о лишних словах после.
   */
  async function lessonCase(u: Awaited<ReturnType<typeof userPage>>, lessonId: string, pick: (items: ExerciseItem[]) => ExerciseItem | undefined, name: string, shot: string) {
    const started = (await u.call('POST', '/api/sessions', { lessonId })).body;
    check(started.sessionId, `${name}: занятие началось`);
    const items = (await sessionItems(started.sessionId)) as ExerciseItem[];
    const target = pick(items);
    check(target, `${name}: в занятии есть задание из плашек с лишними плашками`);
    for (const item of items) {
      if (item === target) break;
      for (const a of correctAnswers(item)) await u.call('POST', `/api/sessions/${started.sessionId}/answer`, { key: item.key, answer: a });
    }
    const lp = u.page;
    await lp.goto(u.url('/lesson/' + lessonId), { waitUntil: 'networkidle' });
    const hint = lp.locator('[data-spare-hint]');
    await hint.waitFor({ timeout: 20_000 });
    check((await hint.innerText()).includes('Нужны не все слова'), `${name} (${target.type}): подсказка «Нужны не все слова» видна до ответа`);
    await hint.scrollIntoViewIfNeeded();
    await lp.screenshot({ path: `${screens}/${shot}-hint.png` });
    const { tiles, answer } = tilesOf(target)!;
    const spares = without(tiles, answer);
    for (const w of [...answer, ...spares]) await lp.locator('[data-token]', { hasText: exact(w) }).first().click();
    check(!(await lp.locator('[data-token]').count()), `${name}: использованы все плашки`);
    await lp.waitForTimeout(1100);
    const answered = lp.waitForResponse((r) => r.url().endsWith('/answer') && r.request().method() === 'POST');
    await lp.locator('[data-action="check"]').click();
    const body = await (await answered).json();
    check(body.correct === false && Array.isArray(body.extraWords) && body.extraWords.length > 0, `${name}: ответ «${[...answer, ...spares].join(' ')}» неверен, сервер назвал лишние: ${body.extraWords?.join(', ')}`);
    const extra = lp.locator('[data-extra-words]');
    await extra.waitFor({ timeout: 10_000 });
    const extraText = await extra.innerText();
    check(body.extraWords.every((w: string) => extraText.includes(w)) && /Лишн/.test(extraText), `${name}: панель ответа называет лишнее — «${extraText}»`);
    check(!(await hint.count()), `${name}: после ответа подсказки уже нет — её место заняла строка о лишних словах`);
    await lp.waitForTimeout(900);
    await lp.screenshot({ path: `${screens}/${shot}.png` });
    return { target, extraText };
  }

  const withSpares = (i: ExerciseItem) => {
    const t = tilesOf(i);
    return !!t && without(t.tiles, t.answer).length > 0;
  };

  // ── Урок 1: перевод или диктант из плашек (у них лишние плашки всегда, sentenceTiles.ts).
  const lu = await userPage('880031');
  const firstLesson = (await lu.call('GET', '/api/journey')).body.nextLesson.id as string;
  await lessonCase(lu, firstLesson, (items) => items.find(withSpares), 'урок 1', 'lesson-extra-words-tiles');
  await lu.context.close();

  // ── Случай из жалобы: урок waw-2-uprzejmosc, «Большое спасибо» из «Dziękuję», «bardzo», «proszę» (урок 1 пройден, чтобы урок 2 открылся).
  const cu = await userPage('880033');
  const first = (await cu.call('POST', '/api/sessions', { lessonId: firstLesson })).body.sessionId as string;
  const finished = await playSession(cu.call, first);
  check(finished.status === 200, 'жалоба: урок 1 пройден, урок waw-2-uprzejmosc открыт');
  const { target: thanks, extraText } = await lessonCase(
    cu,
    await lessonIdOf('waw-2-uprzejmosc'),
    (items) =>
      items.find((i) => i.type === 'BUILD_SENTENCE' && (i.data as OrderData).answer.join(' ') === 'Dziękuję bardzo') ??
      items.find((i) => (i.type === 'BUILD_SENTENCE' || i.type === 'WORD_ORDER') && withSpares(i)),
    'жалоба',
    'lesson-extra-words',
  );
  if ((thanks.data as OrderData).answer.join(' ') === 'Dziękuję bardzo') check(extraText.includes('Лишнее слово: proszę'), 'жалоба: «Dziękuję bardzo proszę» — названо лишнее «proszę»');
  await cu.context.close();

  // ── Миссия Żabka: шаг «Poproszę hot doga i wodę» с приманками «woda» и «hot dog».
  const m = MISSIONS.find((x) => x.slug === 'zabka-first-order')!;
  const idx = m.steps.findIndex((s) => s.kind === 'build' && s.answer === 'Poproszę hot doga i wodę.');
  check(idx > 0, 'в миссии Żabka есть шаг «Poproszę hot doga i wodę.»');
  const mu = await userPage('880032');
  const runId = (await mu.call('POST', `/api/missions/${m.slug}/start`)).body.runId as string;
  for (let i = 0; i < idx; i++) {
    const s = m.steps[i];
    const a = s.kind === 'build' ? { text: s.answer } : { option: s.options!.findIndex((o) => o.ok) };
    await mu.call('POST', `/api/missions/runs/${runId}/answer`, { step: i, ...a });
  }
  const mp = mu.page;
  await mp.goto(mu.url('/life/' + m.slug), { waitUntil: 'networkidle' });
  await mp.getByRole('button', { name: /Продолжить/ }).first().click();
  const mHint = mp.locator('[data-spare-hint]');
  await mHint.waitFor({ timeout: 20_000 });
  check((await mHint.innerText()).includes('Нужны не все слова'), 'миссия: подсказка «Нужны не все слова» видна до ответа');
  await mp.screenshot({ path: `${screens}/mission-spare-hint.png` });
  for (const w of ['Poproszę', 'hot', 'doga', 'i', 'wodę', 'woda', 'hot dog']) await mp.locator('[data-mission-token]', { hasText: exact(w) }).first().click();
  check(!(await mp.locator('[data-mission-token]').count()), 'миссия: использованы все плашки');
  await mp.locator('[data-mission-check]').click();
  const why = mp.getByText('Лишние слова: «woda», «hot dog»');
  await why.waitFor({ timeout: 10_000 });
  check(true, 'миссия: объяснение называет лишние «woda» и «hot dog» целыми плашками');
  await mp.waitForTimeout(900);
  await mp.screenshot({ path: `${screens}/mission-extra-words.png` });
  await mu.context.close();
}
