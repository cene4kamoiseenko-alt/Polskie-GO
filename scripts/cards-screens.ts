/**
 * Альбом карточек городов (2026-11-30, docs/superpowers/specs/2026-11-30-rewards-profile-design.md) в реальном браузере (Chromium).
 *
 *   node --import tsx scripts/cards-screens.ts   → test-results/cards/*.png
 *
 * Игрок: Варшава — золото (все уроки на 3 звезды), Лодзь — серебро (все уроки), Краков — бронза (только экзамен). Проверки:
 * уровни карточек, счётчики золото / серебро / бронза, окно карточки с «как улучшить», нет горизонтальной прокрутки, картинки
 * загружены — 360 / 390 / 430, тёмная и светлая тема.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const OUT = resolve(root, 'test-results/cards');
const SIZES: [number, number][] = [[360, 740], [390, 844], [430, 932]];

const failures: string[] = [];
const check = (ok: unknown, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

async function main() {
  const { chromium } = require('playwright') as typeof import('playwright');
  const { db } = await import(root + '/apps/server/src/db/index.ts');
  const { cities, userCities, userLessonProgress } = await import(root + '/apps/server/src/db/schema.ts');
  const { CITY_LESSON_IDS } = await import(root + '/apps/server/src/services/cards.ts');
  const { eq } = await import('drizzle-orm');
  const stand = await startStand({ ui: 'dev' });
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const pageErrors: string[] = [];
  let devUser = 999400;

  const pass = async (userId: string, slug: string, stars: number | null) => {
    const c = (await db.select({ id: cities.id }).from(cities).where(eq(cities.slug, slug)))[0];
    await db.insert(userCities).values({ userId, cityId: c.id, bossPassedAt: new Date() }).onConflictDoUpdate({ target: [userCities.userId, userCities.cityId], set: { bossPassedAt: new Date() } });
    if (stars === null) return;
    const ids = CITY_LESSON_IDS.get(slug)!;
    await db.insert(userLessonProgress).values(ids.map((lessonId: string) => ({ userId, lessonId, completions: 1, stars, firstCompletedAt: new Date(), lastCompletedAt: new Date() }))).onConflictDoNothing();
  };

  async function userPage(size: [number, number], theme: 'dark' | 'light') {
    const u = await stand.login();
    await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
    await u.call('PATCH', '/api/me/settings', { theme, reducedMotion: true });
    await pass(u.user.id, 'warszawa', 3);
    await pass(u.user.id, 'lodz', 2);
    await pass(u.user.id, 'krakow', null);
    const id = String(++devUser);
    const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, locale: 'ru-RU' });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.addInitScript(({ token, id }) => localStorage.setItem('pg_auth', JSON.stringify({ token, owner: `dev:${id}`, exp: Date.now() + 86_400_000 })), { token: u.token, id });
    await page.goto(`${stand.base}/passport?devUser=${id}`);
    await page.locator('[data-city-card]').first().waitFor({ timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(900);
    return { ...u, page, context };
  }

  try {
    for (const [w, h] of SIZES) {
      for (const theme of ['dark', 'light'] as const) {
        const tag = `${w}px ${theme}`;
        const u = await userPage([w, h], theme);
        const tiers = await u.page.locator('[data-city-card]').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute('data-city-card'), Number(e.querySelector('[data-card-tier]')?.getAttribute('data-card-tier'))])));
        check(Object.keys(tiers).length >= 20, `${tag}: карточек ${Object.keys(tiers).length}`);
        check(tiers.warszawa === 3 && tiers.lodz === 2 && tiers.krakow === 1, `${tag}: Варшава — золото, Лодзь — серебро, Краков — бронза (${tiers.warszawa}/${tiers.lodz}/${tiers.krakow})`);
        const counts = (await u.page.locator('[data-card-counts]').innerText()).replace(/\s+/g, ' ');
        check(/1 Золото 1 Серебро 1 Бронза/i.test(counts), `${tag}: счётчики (${counts})`);
        check(await u.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: нет горизонтальной прокрутки`);
        const names = await u.page.locator('[data-card-name]').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent));
        check(names.length === 0, `${tag}: названия городов не обрезаны${names.length ? ' (' + names.join(', ') + ')' : ''}`);
        await u.page.screenshot({ path: `${OUT}/album-${w}-${theme}.png`, fullPage: true });
        if (w === 390) {
          for (const slug of ['lodz', 'krakow', 'warszawa']) {
            await u.page.locator(`[data-city-card="${slug}"]`).click();
            const sheet = u.page.locator(`[data-card-sheet="${slug}"]`);
            await sheet.waitFor({ timeout: 5_000 });
            await u.page.waitForTimeout(700);
            const text = await sheet.innerText();
            if (slug === 'lodz') check(/До золота/.test(text), `${tag}: у серебряной — «До золота»`);
            if (slug === 'krakow') check(/До серебра/.test(text), `${tag}: у бронзовой — «До серебра»`);
            if (slug === 'warszawa') {
              check(/Золотая карточка/.test(text) && /Открытка от Бобека/i.test(text), `${tag}: у золотой — «пройден идеально» и открытка`);
              // Польский текст открытки читается в обеих темах: цвет текста не совпадает с фоном (находка проверки: в тёмной теме
              // фон оставался светлым, а текст — светлым).
              const [fg, bg] = await sheet.locator('[data-postcard]').evaluate((el) => [getComputedStyle(el.querySelector('p')!).color, getComputedStyle(el).backgroundColor]);
              const lum = (c: string) => { const [r, g, b] = (c.match(/[\d.]+/g) ?? []).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
              check(Math.abs(lum(fg) - lum(bg)) > 100, `${tag}: текст открытки контрастен фону (${fg} на ${bg})`);
            }
            await u.page.screenshot({ path: `${OUT}/sheet-${slug}-${theme}.png` });
            await u.page.keyboard.press('Escape');
            await u.page.waitForTimeout(400);
          }
        }
        await u.context.close();
      }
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
