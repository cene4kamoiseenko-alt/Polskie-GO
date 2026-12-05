/**
 * Экран значков (2026-11-30, docs/superpowers/specs/2026-11-30-rewards-profile-design.md) в реальном браузере (Chromium, не Telegram).
 *
 *   node --import tsx scripts/badges-screens.ts   → test-results/badges/*.png
 *
 * 1. Сетка 15 значков, витрина, «почти готово» — 360 / 390 / 430, тёмная и светлая тема; нет горизонтальной прокрутки, названия не обрезаны.
 * 2. Окно значка: лестница уровней; «Закрепить в витрине» сохраняет витрину на сервере, после перезагрузки так же; при полной витрине —
 *    выбор, какой значок заменить.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const OUT = resolve(root, 'test-results/badges');
const SIZES: [number, number][] = [[360, 740], [390, 844], [430, 932]];

const failures: string[] = [];
const check = (ok: unknown, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

async function main() {
  const { chromium } = require('playwright') as typeof import('playwright');
  const { db } = await import(root + '/apps/server/src/db/index.ts');
  const { playerProgress } = await import(root + '/apps/server/src/db/schema.ts');
  const { eq } = await import('drizzle-orm');
  const stand = await startStand({ ui: 'dev' });
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const pageErrors: string[] = [];
  let devUser = 998900;

  /** Игрок с прогрессом: несколько значков на разных уровнях. */
  async function userPage(size: [number, number], theme: 'dark' | 'light') {
    const u = await stand.login();
    await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
    await u.call('PATCH', '/api/me/settings', { theme, reducedMotion: true });
    await db.update(playerProgress).set({ lessonsCompleted: 162, perfectLessons: 31, wordsLearned: 540, streakBest: 112 }).where(eq(playerProgress.userId, u.user.id));
    const id = String(++devUser);
    const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, locale: 'ru-RU' });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.addInitScript(({ token, id }) => localStorage.setItem('pg_auth', JSON.stringify({ token, owner: `dev:${id}`, exp: Date.now() + 86_400_000 })), { token: u.token, id });
    const open = async () => {
      await page.goto(`${stand.base}/achievements?devUser=${id}`);
      await page.locator('[data-badge]').first().waitFor({ timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(700);
    };
    await open();
    return { ...u, page, context, open };
  }

  try {
    // ── 1. Сетка, витрина, «почти готово» ──
    for (const [w, h] of SIZES) {
      for (const theme of ['dark', 'light'] as const) {
        const tag = `${w}px ${theme}`;
        const u = await userPage([w, h], theme);
        check((await u.page.locator('[data-badge]').count()) === 15, `${tag}: 15 значков`);
        const levels = await u.page.locator('[data-badge]').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute('data-badge'), Number(e.getAttribute('data-level'))])));
        check(levels.lekcje === 3 && levels.slowa === 2 && levels.seria === 3 && levels['bez-bledow'] === 2, `${tag}: уровни как у прогресса (${JSON.stringify(levels).slice(0, 120)})`);
        check((await u.page.locator('[data-badges-showcase] [data-level]').count()) >= 3, `${tag}: витрина — три высших значка по умолчанию`);
        check((await u.page.locator('[data-badges-almost]').count()) === 1, `${tag}: есть «почти готово»`);
        check(await u.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: нет горизонтальной прокрутки`);
        const brokenImgs = await u.page.locator('[data-badge] img').evaluateAll((els) => els.filter((e) => !(e as HTMLImageElement).complete || (e as HTMLImageElement).naturalWidth === 0).length);
        check(brokenImgs === 0, `${tag}: картинки значков загружены`);
        await u.page.screenshot({ path: `${OUT}/grid-${w}-${theme}.png`, fullPage: true });
        await u.context.close();
      }
    }

    // ── 2. Окно значка и витрина ──
    {
      const tag = '390px окно';
      const u = await userPage([390, 844], 'dark');
      await u.page.locator('[data-badge="lekcje"]').click();
      const sheet = u.page.locator('[data-badge-sheet="lekcje"]');
      await sheet.waitFor({ timeout: 5_000 });
      await u.page.waitForTimeout(500);
      check((await sheet.locator('[data-step]').count()) === 4, `${tag}: лестница из 4 уровней`);
      check((await sheet.locator('[data-done]').count()) === 3, `${tag}: пройдено 3 уровня`);
      await u.page.screenshot({ path: `${OUT}/sheet-390.png` });
      // Витрина по умолчанию полна (три высших) — «Уроки» в ней; убираем, затем закрепляем «Слова» вместо освободившегося места.
      const showcase0 = (await u.call('GET', '/api/badges')).body.showcase as string[];
      check(showcase0.length === 3 && showcase0.includes('lekcje'), `${tag}: витрина по умолчанию (${showcase0.join()})`);
      await sheet.getByRole('button', { name: 'Убрать из витрины' }).click();
      await u.page.waitForTimeout(800);
      const showcase1 = (await u.call('GET', '/api/badges')).body.showcase as string[];
      check(!showcase1.includes('lekcje') && showcase1.length === 2, `${tag}: «Уроки» убраны из витрины на сервере (${showcase1.join()})`);
      await u.page.keyboard.press('Escape');
      await u.page.waitForTimeout(400);
      await u.page.locator('[data-badge="lekcje"]').click();
      await u.page.locator('[data-badge-sheet="lekcje"]').getByRole('button', { name: 'Закрепить в витрине' }).click();
      await u.page.waitForTimeout(800);
      const showcase2 = (await u.call('GET', '/api/badges')).body.showcase as string[];
      check(showcase2.length === 3 && showcase2[2] === 'lekcje', `${tag}: «Уроки» закреплены последними (${showcase2.join()})`);
      await u.page.keyboard.press('Escape');
      await u.page.waitForTimeout(400);
      // Витрина полна: у «Слов» вместо кнопки — выбор, какой значок заменить.
      const free = (await u.page.locator('[data-badge]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-badge'), Number(e.getAttribute('data-level'))] as const))).find(([s, l]) => l > 0 && !showcase2.includes(s!));
      check(!!free, `${tag}: есть открытый значок вне витрины (${free?.[0]})`);
      if (free) {
        await u.page.locator(`[data-badge="${free[0]}"]`).click();
        const s2 = u.page.locator(`[data-badge-sheet="${free[0]}"]`);
        await s2.waitFor({ timeout: 5_000 });
        await u.page.waitForTimeout(400);
        await u.page.screenshot({ path: `${OUT}/replace-390.png` });
        await s2.getByRole('button', { name: /Заменить «Уроки»/ }).click();
        await u.page.waitForTimeout(800);
        const showcase3 = (await u.call('GET', '/api/badges')).body.showcase as string[];
        check(showcase3[2] === free[0] && !showcase3.includes('lekcje'), `${tag}: «Уроки» заменены (${showcase3.join()})`);
      }
      await u.open();
      const shown = await u.page.locator('[data-badges-showcase] button').count();
      check(shown === 3, `${tag}: после перезагрузки в витрине три значка`);
      await u.page.screenshot({ path: `${OUT}/after-390.png` });
      await u.context.close();
    }
    check(pageErrors.length === 0, `без ошибок страницы${pageErrors.length ? ': ' + pageErrors.slice(0, 3).join(' | ') : ''}`);
  } finally {
    await browser.close();
    await stand.stop();
  }
  console.log(failures.length ? `\nПровалено: ${failures.length}` : '\nВсе проверки пройдены');
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
