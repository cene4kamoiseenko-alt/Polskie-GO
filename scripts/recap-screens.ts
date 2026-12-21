/**
 * «Мой год» (2026-12-21, docs/RECAP_RU.md): реальные снимки отрывного календаря и карточки на главной, от 360×640 до 390×844.
 * 390×740 — обычный телефон, когда Telegram не на весь экран; 500×757 — окно на компьютере.
 * Игроки: обычный (данные в локальной базе, ответ настоящего сервиса на 21 декабря 2026) и крайние случаи — один день и целый год.
 * Проверяет: ни один листок не вылезает за край; листок отрывается кнопкой и пальцем, возвращается назад; окошко открывается
 * до перехода дальше; угадайка отвечает; карточка на главной после просмотра становится строкой. Chromium, а не телефон с Telegram.
 *
 * Запуск: node --import tsx scripts/recap-screens.ts   → test-results/recap/<игрок>-<размер>-<номер>-<листок>.png
 * Только часть игроков: … scripts/recap-screens.ts usual,tiny (так две части можно гнать рядом).
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Recap } from '@polski-go/shared';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const OUT = resolve(root, 'test-results/recap');
const NOW = new Date('2026-12-21T18:00:00Z');
const failures: string[] = [];
const check = (ok: unknown, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

async function main() {
  const { chromium } = require('playwright') as typeof import('playwright');
  const stand = await startStand({ ui: 'dev' });
  const { base, login } = stand;
  const { db } = await import(root + '/apps/server/src/db/index.ts');
  const s = await import(root + '/apps/server/src/db/schema.ts');
  const { recap } = await import(root + '/apps/server/src/services/recap.ts');
  const { asc, eq, inArray } = await import('drizzle-orm');
  mkdirSync(OUT, { recursive: true });

  // Обычный игрок: с октября, 41 день, четыре города, вечерние занятия.
  const u = await login();
  const id = u.user.id;
  await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
  await u.call('POST', '/api/flags/tour', {});
  await db.update(s.users).set({ createdAt: new Date('2026-10-03T10:00:00Z'), firstName: 'Марина' }).where(eq(s.users.id, id));
  await db.update(s.userProfiles).set({ displayName: 'Марина' }).where(eq(s.userProfiles.userId, id));
  await db.update(s.playerProgress).set({ xpTotal: 4200, lessonsCompleted: 34, streakBest: 12 }).where(eq(s.playerProgress.userId, id));
  const days: string[] = [];
  for (let k = 0; k < 80; k++) {
    const day = new Date(Date.UTC(2026, 9, 3 + k)).toISOString().slice(0, 10);
    if ((k * 7) % 5 < 2 || (k > 44 && k < 57)) days.push(day);
  }
  for (const [k, day] of days.entries()) await db.insert(s.dailyActivity).values({ userId: id, day, xp: day === '2026-11-22' ? 340 : 40 + ((k * 13) % 90), lessons: day === '2026-11-22' ? 5 : 1, exercises: 14, correct: 11, newWords: day === '2026-11-22' ? 38 : 5, seconds: 700 });
  for (const [k, day] of days.entries()) {
    const hour = [20, 21, 22, 21, 19, 22, 8, 21, 21, 23][k % 10];
    await db.insert(s.learningSessions).values({ userId: id, mode: 'FIVE_MIN', status: 'FINISHED', items: [], startedAt: new Date(`${day}T${String(hour).padStart(2, '0')}:05:00Z`) });
  }
  const picked = ['chleb', 'kawa', 'dworzec', 'bilet', 'poproszę', 'szczęście', 'rachunek', 'przystanek', 'dziękuję', 'sklep', 'herbata', 'mieszkanie', 'pociąg', 'śniadanie', 'miasto', 'woda'];
  const all = await db.select({ id: s.vocabularyEntries.id, pl: s.vocabularyEntries.pl }).from(s.vocabularyEntries).orderBy(asc(s.vocabularyEntries.pl));
  const main = all.filter((w: { pl: string }) => picked.includes(w.pl));
  const rest = all.filter((w: { pl: string }) => !picked.includes(w.pl)).slice(0, 170);
  for (const [k, w] of [...main, ...rest].entries()) {
    await db.insert(s.userVocabulary).values({ userId: id, entryId: w.id, timesSeen: 3, timesCorrect: k < main.length ? 30 - k : 1, timesWrong: w.pl === 'szczęście' ? 7 : w.pl === 'przystanek' ? 3 : w.pl === 'śniadanie' ? 2 : 0, addedAt: new Date('2026-11-10T10:00:00Z') }).onConflictDoNothing();
  }
  const route = await db.select().from(s.cities).where(eq(s.cities.status, 'PUBLISHED')).orderBy(asc(s.cities.order)).limit(4);
  for (const [k, c] of route.entries()) {
    const routes = await db.select({ id: s.cityRoutes.id }).from(s.cityRoutes).where(eq(s.cityRoutes.cityId, c.id));
    const ls = await db.select({ id: s.lessons.id }).from(s.lessons).where(inArray(s.lessons.routeId, routes.map((x: { id: string }) => x.id))).limit(6);
    await db.insert(s.userLessonProgress).values(ls.map((l: { id: string }) => ({ userId: id, lessonId: l.id, completions: 1, stars: 2, firstCompletedAt: new Date('2026-11-05T10:00:00Z') })));
    await db.insert(s.userCities).values({ userId: id, cityId: c.id, bossPassedAt: k < 3 ? new Date('2026-11-20T10:00:00Z') : null }).onConflictDoUpdate({ target: [s.userCities.userId, s.userCities.cityId], set: { bossPassedAt: k < 3 ? new Date('2026-11-20T10:00:00Z') : null } });
  }
  const usual = (await recap(id, NOW)) as Recap;
  const everyCity = await db.select().from(s.cities).where(eq(s.cities.status, 'PUBLISHED')).orderBy(asc(s.cities.order));
  const year = Array.from({ length: 355 }, (_, k) => new Date(Date.UTC(2026, 0, 1 + k)).toISOString().slice(0, 10)).filter((_, k) => k % 6);
  const PLAYERS: Record<string, Recap> = {
    usual,
    tiny: { ...usual, days: { list: ['2026-12-20'], streak: 1 }, best: null, minutes: 6, hours: null, words: { total: 7, cloud: usual.words.cloud.slice(0, 7), nut: null }, cities: usual.cities.slice(0, 1).map((c) => ({ ...c, passed: false })), lessons: 1, xp: 35, style: 'smialek', why: 1 },
    huge: { ...usual, days: { list: year, streak: 214 }, minutes: 14_820, words: { ...usual.words, total: 1508 }, cities: everyCity.map((c: { slug: string; namePl: string }) => ({ slug: c.slug, namePl: c.namePl, lessons: 20, passed: true })), xp: 98_000, style: 'bobr', why: 12_480 },
    empty: { ...usual, days: { list: [], streak: 0 }, best: null, minutes: 0, hours: null, words: { total: 0, cloud: [], nut: null }, cities: [], lessons: 0, xp: 0, style: 'smialek', why: 0 },
  };

  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const only = process.argv[2]?.split(',');
  const run = async (who: string, width: number, height: number) => {
    const tag = `${who}-${width}x${height}`;
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'ru-RU', hasTouch: true });
    const p = await context.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => check(false, `${tag}: ошибка страницы ${e.message}`));
    await p.clock.setFixedTime(NOW);
    await p.addInitScript(({ token }) => {
      localStorage.setItem('pg_auth', JSON.stringify({ token, owner: 'dev:997400', exp: Date.now() + 86_400_000 }));
      localStorage.setItem('pg.channelInvite', JSON.stringify({ n: 3, at: Date.now() }));
    }, { token: u.token });
    await p.route('**/api/recap', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PLAYERS[who]) }));

    if (who === 'usual') {
      await p.goto(`${base}/?devUser=997400`);
      await p.locator('[data-recap-card=top]').waitFor({ timeout: 30_000 });
      await p.waitForTimeout(700);
      await p.locator('[data-recap-card=top]').scrollIntoViewIfNeeded();
      await p.screenshot({ path: `${OUT}/${tag}-home.png` });
      await p.locator('[data-recap-card=top]').click();
    } else await p.goto(`${base}/recap?devUser=997400`);
    await p.locator('[data-recap]').waitFor({ timeout: 30_000 });

    const seen: string[] = [];
    for (let n = 1; n <= 9; n++) {
      const page = (await p.locator('[data-recap]').getAttribute('data-recap'))!;
      seen.push(page);
      // Ждём, пока оторванный листок упадёт и цифры досчитают.
      await p.waitForFunction(() => document.querySelectorAll('.recap-page').length === 1, undefined, { timeout: 5000 });
      await p.waitForTimeout(who !== 'usual' ? 650 : page === 'days' ? 1700 : 1000);
      const fit = await p.evaluate(() => {
        const body = document.querySelector('.recap-body')!;
        const wide = [...document.querySelectorAll('.recap-page *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth); }).length;
        return { over: body.scrollHeight - body.clientHeight, wide, doc: document.documentElement.scrollWidth - innerWidth };
      });
      check(fit.over <= 0 && !fit.wide && fit.doc <= 0, `${tag}: «${page}» помещается (лишнее по высоте ${Math.max(0, fit.over)} px, за краем ${fit.wide})`);
      await p.screenshot({ path: `${OUT}/${tag}-${n}-${page}.png` });
      if (page === 'words') { await p.locator('.recap-cloud button').nth(3).click(); await p.waitForTimeout(250); await p.screenshot({ path: `${OUT}/${tag}-${n}-${page}-tap.png` }); }
      if (page === 'nut') {
        await p.locator('.recap-options button', { hasText: 'przystanek' }).click();
        check(await p.locator('[data-right]').innerText() === 'szczęście', `${tag}: угадайка показала верное слово`);
        await p.waitForTimeout(300);
        await p.screenshot({ path: `${OUT}/${tag}-${n}-${page}-answer.png` });
        if (who === 'usual') {
          // Листок рвётся и тогда, когда палец лёг на вариант ответа.
          const b = (await p.locator('.recap-options button').first().boundingBox())!;
          await p.mouse.move(b.x + b.width * 0.8, b.y + b.height / 2);
          await p.mouse.down();
          await p.mouse.move(b.x + b.width * 0.3, b.y + b.height / 2, { steps: 8 });
          await p.mouse.up();
          await p.waitForTimeout(200);
          const torn = (await p.locator('[data-recap]').getAttribute('data-recap')) !== 'nut';
          check(torn, `${tag}: листок рвётся за вариант ответа`);
          if (torn) continue;
        }
      }
      if (page === 'who') {
        await p.locator('[data-recap-next]').click();
        await p.locator('.recap-window[data-open]').waitFor();
        await p.waitForTimeout(who === 'usual' ? 700 : 100);
        if (who === 'usual') await p.screenshot({ path: `${OUT}/${tag}-${n}-${page}-confetti.png` });
        await p.waitForTimeout(who === 'usual' ? 2600 : 900);
        const over = await p.evaluate(() => { const b = document.querySelector('.recap-body')!; return b.scrollHeight - b.clientHeight; });
        check(over <= 0, `${tag}: открытое окошко помещается (лишнее ${Math.max(0, over)} px)`);
        await p.screenshot({ path: `${OUT}/${tag}-${n}-${page}-open.png` });
      }
      const next = p.locator('[data-recap-next]');
      if (!(await next.count())) break;
      if (page === 'days' && who === 'usual') {
        // Пальцем: потянуть влево — оторвать; кнопкой — вернуть; снова оторвать.
        const b = (await p.locator('.recap-page').boundingBox())!;
        await p.mouse.move(b.x + b.width * 0.7, b.y + 60);
        await p.mouse.down();
        await p.mouse.move(b.x + b.width * 0.35, b.y + 70, { steps: 8 });
        await p.screenshot({ path: `${OUT}/${tag}-${n}-${page}-drag.png` });
        await p.mouse.up();
        await p.waitForTimeout(160);
        await p.screenshot({ path: `${OUT}/${tag}-${n}-${page}-tear.png` });
        check((await p.locator('[data-recap]').getAttribute('data-recap')) === 'best', `${tag}: листок оторван пальцем`);
        await p.waitForTimeout(700);
        await p.locator('.recap-foot .recap-round').click();
        await p.waitForTimeout(700);
        check((await p.locator('[data-recap]').getAttribute('data-recap')) === 'days', `${tag}: листок возвращён`);
        check((await p.locator('.recap-page').count()) === 1, `${tag}: после возврата на корешке один листок`);
      }
      await next.click();
    }
    console.log(`     листки ${tag}: ${seen.join(' → ')}`);
    if (who === 'usual') {
      await p.goto(`${base}/?devUser=997400`);
      await p.locator('[data-recap-card=low]').waitFor({ timeout: 15_000 }).catch(() => {});
      check((await p.locator('[data-recap-card=low]').count()) === 1 && !(await p.locator('[data-recap-card=top]').count()), `${tag}: после просмотра на главной — тихая строка`);
      if (await p.locator('[data-recap-card=low]').count()) { await p.locator('[data-recap-card=low]').scrollIntoViewIfNeeded(); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${tag}-home-seen.png` }); }
    }
    await context.close();
  };
  try {
    const jobs: [string, number, number][] = [['usual', 390, 844], ['usual', 390, 740], ['usual', 360, 640], ['tiny', 360, 640], ['tiny', 390, 740], ['huge', 360, 640], ['huge', 390, 740], ['huge', 500, 757], ['empty', 360, 640]];
    // Первый прогон прогревает Vite, остальные — рядом.
    const list = jobs.filter(([w]) => !only || only.includes(w));
    await run(...list[0]);
    await Promise.all(list.slice(1).map((j) => run(...j)));
  } finally {
    await browser.close();
    await stand.stop();
  }
  if (failures.length) {
    console.error(`\n${failures.length} FAIL`);
    process.exit(1);
  }
  console.log(`\nснимки: ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
