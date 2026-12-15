/**
 * Приглашение в канал с уроками (2026-12-14, docs/CHANNEL_MISSION_RU.md): реальные снимки панели на главной в трёх состояниях
 * (приглашение → ждём возврата из канала → миссия открыта) на 360 / 390 px, светлая и тёмная темы.
 * Проверяет: панель сама открывается у того, кто пришёл не в первый день; после «Подписаться» ждёт возврата; на возврате
 * (событие focus) сама проверяет подписку и открывает миссию; «Начать миссию» ведёт в /life/escape-twardowski; после
 * перезагрузки панель сама больше не всплывает (не чаще раза в 3 дня). Ответ /api/channel/verify подменён: сначала
 * «не подписан», затем «подписан» — с записью channel_joined_at в локальную тестовую базу (Miniflare).
 * Chromium, а не Telegram на iPhone / Android.
 *
 * Запуск: node --import tsx scripts/channel-invite-screens.ts   → test-results/channel-invite/<состояние>-<тема>-<ширина>.png
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const OUT = resolve(root, 'test-results/channel-invite');
const RUNS = [
  { width: 360, height: 780, theme: 'dark' as const },
  { width: 390, height: 844, theme: 'light' as const },
];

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
  const { users } = await import(root + '/apps/server/src/db/schema.ts');
  const { eq } = await import('drizzle-orm');
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  let devUser = 997300;
  try {
    for (const run of RUNS) {
      const tag = `${run.theme}-${run.width}`;
      const u = await login();
      await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
      await u.call('PATCH', '/api/me/settings', { theme: run.theme });
      // Пришёл вчера: новичку в первый день панель сама не всплывает.
      await db.update(users).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(users.id, u.user.id));
      const id = String(++devUser);
      const context = await browser.newContext({ viewport: { width: run.width, height: run.height }, deviceScaleFactor: 2, colorScheme: run.theme, locale: 'ru-RU' });
      const p = await context.newPage();
      await p.addInitScript(({ token, id }) => {
        localStorage.setItem('pg_auth', JSON.stringify({ token, owner: `dev:${id}`, exp: Date.now() + 86_400_000 }));
        // Ссылка на канал вне Telegram открылась бы новой вкладкой — здесь только отмечаем, что её открыли.
        (window as unknown as { __opened: string[] }).__opened = [];
        window.open = ((url: string) => {
          (window as unknown as { __opened: string[] }).__opened.push(String(url));
          return null;
        }) as typeof window.open;
      }, { token: u.token, id });
      let verifyCalls = 0;
      let member = false;
      await p.route('**/api/channel/verify', async (route) => {
        verifyCalls++;
        if (member) await db.update(users).set({ channelJoinedAt: new Date() }).where(eq(users.id, u.user.id));
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(member ? { ok: true } : { ok: false, reason: 'not_member' }) });
      });

      let loads = 0;
      p.on('load', () => loads++);
      p.on('console', (m) => { if (/reload|optimi/i.test(m.text())) console.log(`  [console] ${m.text()}`); });
      await p.goto(`${base}/?devUser=${id}`);
      const sheet = p.locator('[data-channel-sheet]');
      await sheet.waitFor({ timeout: 15_000 }).catch(() => {});
      check(await sheet.count(), `${tag}: панель канала сама открылась на главной`);
      if (!(await sheet.count())) {
        await p.screenshot({ path: `${OUT}/debug-${tag}.png` });
        console.log(await p.evaluate(async () => {
          const token = JSON.parse(localStorage.getItem('pg_auth') ?? '{}').token;
          const me = await fetch('/api/me', { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json()).catch(() => null);
          return { url: location.href, inv: localStorage.getItem('pg.channelInvite'), me: me && { createdAt: me.createdAt, comeback: me.comeback, leagueAward: me.leagueAward, tourDone: me.tourDone, lessons: me.progress?.lessonsCompleted, guest: me.guest, channelJoined: me.channelJoined } };
        }));
        console.log(`  page loads: ${loads}`);
        continue;
      }
      check((await sheet.getAttribute('data-channel-phase')) === 'intro', `${tag}: начало — приглашение`);
      await p.waitForTimeout(1300);
      await p.screenshot({ path: `${OUT}/1-intro-${tag}.png` });
      const log = await p.evaluate(() => localStorage.getItem('pg.channelInvite'));
      check(log && JSON.parse(log).n === 1, `${tag}: показ записан (${log})`);

      check(await p.locator('[data-channel-reward] [data-channel-lock]').count(), `${tag}: плашка миссии с замком`);
      await p.locator('[data-channel-subscribe]').first().click();
      const opened = await p.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
      check(opened.includes('https://t.me/polskigoo'), `${tag}: «Подписаться» открывает канал (${opened.join(', ')})`);
      check((await sheet.getAttribute('data-channel-phase')) === 'waiting', `${tag}: после канала — ждём возврата`);
      await p.waitForTimeout(1700);
      // Возврат без подписки: проверка сама, ответ «не подписан», повтор через 3 с.
      await p.evaluate(() => window.dispatchEvent(new Event('focus')));
      await p.waitForFunction(() => document.querySelector('[data-channel-sheet]')?.getAttribute('data-channel-auto') === 'not_member', undefined, { timeout: 5000 }).catch(() => {});
      check(verifyCalls >= 1, `${tag}: на возврате подписка проверена сама (${verifyCalls})`);
      check((await sheet.getAttribute('data-channel-auto')) === 'not_member', `${tag}: автопроверка — «не подписан»`);
      check(!(await p.locator('[data-channel-problem]').count()), `${tag}: без нажатия красной подсказки нет — только «ждём»`);
      check(await p.locator('[data-channel-feed] article').count() === 2, `${tag}: в ленте пост-урок и викторина`);
      await p.waitForTimeout(400);
      await p.screenshot({ path: `${OUT}/2-waiting-${tag}.png` });

      // Подписался и вернулся: повтор через 3 с уже видит подписку.
      member = true;
      await p.waitForFunction(() => document.querySelector('[data-channel-sheet]')?.getAttribute('data-channel-phase') === 'unlocked', undefined, { timeout: 8000 }).catch(() => {});
      check((await sheet.getAttribute('data-channel-phase')) === 'unlocked', `${tag}: подписка увидена — миссия открыта`);
      await p.waitForTimeout(450);
      await p.screenshot({ path: `${OUT}/3-unlocking-${tag}.png` });
      await p.waitForTimeout(1300);
      await p.screenshot({ path: `${OUT}/4-unlocked-${tag}.png` });
      check(!(await p.locator('[data-channel-lock]').count()), `${tag}: замок улетел`);

      await p.locator('[data-channel-start]').click();
      await p.waitForURL(/\/life\/escape-twardowski/, { timeout: 8000 }).catch(() => {});
      check(p.url().includes('/life/escape-twardowski'), `${tag}: «Начать миссию» ведёт в миссию (${p.url()})`);
      await p.waitForTimeout(1500);
      await p.screenshot({ path: `${OUT}/5-mission-${tag}.png` });

      // Повторный вход: не чаще раза в 3 дня.
      await db.update(users).set({ channelJoinedAt: null }).where(eq(users.id, u.user.id));
      await p.goto(`${base}/?devUser=${id}`);
      await p.waitForTimeout(3000);
      check(!(await p.locator('[data-channel-sheet]').count()), `${tag}: при следующем входе панель сама не всплывает`);
      check(await p.locator('[data-channel-home-card]').count(), `${tag}: карточка канала на главной осталась`);
      await context.close();
    }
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
