/**
 * Картинка приветствия бота (/start новичку, 2026-12-22): Бобек на Замковой площади и телефон с настоящей картой игры.
 * Новый человек видит сам продукт до первого нажатия (docs/TELEGRAM_BOT.md, раздел 2). Один крупный экран, а не три мелких: в чате картинка шириной с ладонь.
 *
 *   node --import tsx scripts/bot-welcome-art.ts            → снимок карты и картинки apps/web/public/bot/welcome/<язык>.jpg
 *   node --import tsx scripts/bot-welcome-art.ts --compose  → только собрать картинки из уже снятой карты (test-results/welcome-art)
 *
 * После сборки: node scripts/validate-assets.mjs --write-versions (версия адреса ?v=).
 * Экран — Chromium 390×760 с живыми данными стенда, часы страницы — день без праздничного оформления: картинка живёт дольше сезона.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { UI_LANGS, type UiLang } from '@polski-go/shared';
import { eq } from 'drizzle-orm';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const SHOTS = resolve(root, 'test-results/welcome-art');
const OUT = resolve(root, 'apps/web/public/bot/welcome');
const ART = 'docs/design/v19/loading/clean';
/** Квадрат: в чате он крупнее полосы 16:9, и экран телефона читается. */
const SIZE = 1080;
const CLOCK = new Date('2027-01-20T12:00:00+01:00');
const LANGS = [...UI_LANGS] as UiLang[];

type Browser = import('playwright').Browser;

async function shoot(browser: Browser) {
  const stand = await startStand({ ui: 'dist' });
  const { db } = await import(root + '/apps/server/src/db/index.ts');
  const { gameWallets, playerProgress } = await import(root + '/apps/server/src/db/schema.ts');
  const today = new Date().toISOString().slice(0, 10);
  try {
    await Promise.all(
      LANGS.map(async (lang, i) => {
        const u = await stand.login();
        await u.call('POST', '/api/me/onboarding', { uiLanguage: lang, selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
        await u.call('PATCH', '/api/me/settings', { theme: 'light', reducedMotion: true });
        // Игрок уже начал: серия и монеты вместо нулей.
        await db.update(playerProgress).set({ streakCurrent: 5, streakBest: 5, lastActiveDay: today }).where(eq(playerProgress.userId, u.user.id));
        await db.insert(gameWallets).values({ userId: u.user.id, balance: 240 }).onConflictDoUpdate({ target: gameWallets.userId, set: { balance: 240 } });
        const id = String(997_100 + i);
        const context = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, locale: lang, colorScheme: 'light' });
        const page = await context.newPage();
        await page.clock.install({ time: CLOCK });
        await page.addInitScript(({ token, id, exp }) => localStorage.setItem('pg_auth', JSON.stringify({ token, owner: `dev:${id}`, exp })), { token: u.token, id, exp: CLOCK.getTime() + 86_400_000 });
        await page.goto(`${stand.base}/map?devUser=${id}`);
        await page.locator('main').first().waitFor({ timeout: 30_000 });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(2500);
        await page.screenshot({ path: `${SHOTS}/map-${lang}.png` });
        await context.close();
        console.log('снято', lang);
      }),
    );
  } finally {
    await stand.stop();
  }
}

async function compose(browser: Browser) {
  const sharp = require('sharp') as typeof import('sharp');
  const data = (file: string) => `data:image/${file.split('.').pop()};base64,${readFileSync(resolve(root, file)).toString('base64')}`;
  mkdirSync(OUT, { recursive: true });
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 2 });
  for (const lang of LANGS) {
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;width:${SIZE}px;height:${SIZE}px;position:relative;overflow:hidden}
      .a{position:absolute;display:block}.sky{inset:0;background:linear-gradient(rgba(12,40,96,.45),transparent 34%)}
      .phone{left:566px;top:276px;width:470px;padding:14px;border-radius:61px;background:#0b1626;box-shadow:0 26px 60px rgba(6,16,34,.55);transform:rotate(5deg)}
      .phone img{display:block;width:100%;border-radius:47px}
      .ground{left:40px;top:985px;width:560px;height:90px;border-radius:50%;background:radial-gradient(closest-side,rgba(20,12,30,.6),transparent)}
      .logo{left:60px;top:18px;width:680px;filter:drop-shadow(0 8px 14px rgba(8,18,40,.45))}
      .bobek{left:14px;top:310px;width:600px;filter:drop-shadow(0 14px 18px rgba(20,12,4,.45))}
    </style>
      <img class="a" style="left:-500px;top:0;height:${SIZE}px" src="${data(`${ART}/royal_scene.webp`)}"><div class="a sky"></div>
      <div class="a phone"><img src="${data(`${SHOTS}/map-${lang}.png`)}"></div><div class="a ground"></div>
      <img class="a logo" src="${data('apps/web/src/assets/splash/royal/logo.webp')}"><img class="a bobek" src="${data(`${ART}/royal_bobek.webp`)}">`);
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await sharp(await page.screenshot()).resize(SIZE, SIZE, { kernel: 'lanczos3' }).jpeg({ quality: 90, chromaSubsampling: '4:4:4', mozjpeg: true }).toFile(`${OUT}/${lang}.jpg`);
    console.log('собрано', lang);
  }
}

async function main() {
  const { chromium } = require('playwright') as typeof import('playwright');
  mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  if (!process.argv.includes('--compose')) await shoot(browser);
  await compose(browser);
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
