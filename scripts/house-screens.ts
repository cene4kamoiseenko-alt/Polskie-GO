/**
 * «Домик Бобека» с жильём (2026-11-02, пакет владельца: Opole / Łódź / Kraków / Warszawa) в реальном браузере (Chromium, не Telegram на iPhone / Android).
 *
 *   node --import tsx scripts/house-screens.ts   → test-results/house-screens/*.png
 *
 * Проверяем жильё, покупки, автоматическое поведение в квартире и бонус за день.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const OUT = resolve(root, 'test-results/house-screens');
const SIZES: [number, number][] = [[320, 640], [390, 844], [430, 932]];

const failures: string[] = [];
const check = (ok: unknown, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

async function main() {
  const { chromium } = require('playwright') as typeof import('playwright');
  const { db } = await import(root + '/apps/server/src/db/index.ts');
  const { cosmeticItems, dailyActivity, gameWallets, userInventory, userSettings } = await import(root + '/apps/server/src/db/schema.ts');
  const { dayKey } = await import(root + '/packages/shared/src/index.ts');
  const { eq, inArray } = await import('drizzle-orm');
  const stand = await startStand({ ui: 'dev' });
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const pageErrors: string[] = [];
  let devUser = 997600;

  async function userPage(size: [number, number], opts: { balance?: number; things?: boolean; goalDone?: boolean } = {}) {
    const u = await stand.login();
    await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
    await u.call('PATCH', '/api/me/settings', { theme: 'dark', reducedMotion: false });
    if (opts.balance !== undefined) await db.update(gameWallets).set({ balance: opts.balance }).where(eq(gameWallets.userId, u.user.id));
    if (opts.goalDone) {
      // Цель дня выполнена: 50 XP за сегодня (цель 10 минут), день — по часовому поясу игрока, как на сервере.
      const tz = (await db.select().from(userSettings).where(eq(userSettings.userId, u.user.id)))[0]?.timezone ?? 'Europe/Warsaw';
      const day = dayKey(new Date(), tz);
      await db.insert(dailyActivity).values({ userId: u.user.id, day, xp: 50 }).onConflictDoUpdate({ target: [dailyActivity.userId, dailyActivity.day], set: { xp: 50 } });
    }
    if (opts.things) {
      const rows = await db.select({ id: cosmeticItems.id }).from(cosmeticItems).where(inArray(cosmeticItems.slug, ['bed-cozy', 'desk', 'plant', 'souvenir-syrenka']));
      for (const r of rows) await db.insert(userInventory).values({ userId: u.user.id, itemId: r.id, equipped: true, source: 'qa' }).onConflictDoNothing();
    }
    const id = String(++devUser);
    const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, locale: 'ru-RU' });
    const page = await context.newPage();
    // The test clock differs from account creation time. Keep the optional
    // channel promotion from intercepting taps on the home card.
    await page.addInitScript(()=>localStorage.setItem('pg.channelCard.closed','1'));
    await page.clock.install({ time: new Date(2026, 11, 12, 9, 0, 0) });
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.addInitScript(({ token, id }) => localStorage.setItem('pg_auth', JSON.stringify({ token, owner: `dev:${id}`, exp: Date.now() + 86_400_000 })), { token: u.token, id });
    const open = async () => {
      await page.goto(`${stand.base}/house?devUser=${id}`);
      await page.locator('.living-picture > canvas').waitFor({ timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);
    };
    await open();
    return { ...u, page, context, open, id };
  }
  const box = (p: import('playwright').Page, sel: string, nth = 0) =>
    p.locator(sel).nth(nth).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
    });
  const home = (p: import('playwright').Page) => p.locator('[data-house-room]').first().getAttribute('data-house-room');
  const states = (p: import('playwright').Page) => p.locator('[data-housing]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-housing')}:${e.getAttribute('data-state')}`));

  try {
    // ── 1. Новый игрок ──
    for (const [w, h] of SIZES) {
      const tag = `${w}px /house`;
      const u = await userPage([w, h]);
      check((await home(u.page)) === 'housing-opole', `${tag}: выбрана бесплатная комната в Ополе`);
      const canvas = u.page.locator('.living-picture canvas');
      check(await canvas.getAttribute('data-interior') === 'housing-opole', tag + ': интерьер Ополе');
      const room = await box(u.page, '.living-picture');
      const bg = await box(u.page, '.living-picture > canvas');
      check(bg.w >= room.w - 1 && bg.h >= room.h - 1 && Math.abs(room.w / room.h - 1) < 0.06, `${tag}: фон закрывает квадратный кадр (${Math.round(room.w)}×${Math.round(room.h)})`);
      check(await u.page.locator('[data-need]').count() === 3, tag + ': видны три потребности');
      await u.page.locator('[data-homes-open]').click();
      const thumbs = await u.page.locator('[data-housing] canvas').evaluateAll((els) => els.map(el => el.getAttribute('data-interior')));
      check(new Set(thumbs).size === 4, tag + ': четыре разных интерьера');
      const st = await states(u.page);
      check(st.join() === 'housing-opole:selected,housing-lodz:locked,housing-krakow:locked,housing-warszawa:locked', `${tag}: четыре карточки, остальные закрыты (${st.join(', ')})`);
      const need = await u.page.locator('[data-housing="housing-lodz"]').innerText();
      check(/Не хватает\s+2\s?500/.test(need.replace(/ /g, ' ')), `${tag}: у закрытой квартиры видно, чего не хватает (${need.replace(/\s+/g, ' ').slice(0, 60)})`);
      const free = await u.page.locator('[data-housing="housing-opole"]').innerText();
      check(/Бесплатно/.test(free) && /Выбрано/.test(free), `${tag}: у бесплатной комнаты «Бесплатно» и «Выбрано»`);
      const bonus = u.page.locator('[data-house-bonus]');
      await bonus.waitFor({ timeout: 10_000 });
      check((await bonus.getAttribute('data-house-bonus')) === 'locked' && /Домашний бонус: \+5/.test(await bonus.innerText()) && (await bonus.getByRole('button', { name: 'К уроку' }).count()) === 1, `${tag}: бонус закрыт до цели дня, есть «К уроку»`);
      const perDay = await u.page.locator('[data-housing-bonus]').allInnerTexts();
      check(perDay.length === 4 && /\+5/.test(perDay[0]) && /\+40/.test(perDay[3]), `${tag}: у квартир подпись бонуса (${perDay.join(' | ')})`);
      check(await u.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: нет горизонтальной прокрутки`);
      await u.page.screenshot({ path: `${OUT}/house-${w}.png`, fullPage: true });
      await u.context.close();
    }

    // ── 2. Покупка, переезд, сохранение ──
    for (const [w, h] of SIZES) {
      const tag = `${w}px покупка`;
      const u = await userPage([w, h], { balance: 3000 });
      const card = u.page.locator('[data-housing="housing-lodz"]');
      check((await card.getAttribute('data-state')) === 'buyable', `${tag}: на 3000 Złotki kawalerka доступна к покупке`);
      await card.getByRole('button', { name: 'Купить' }).click();
      const sheet = u.page.locator('[data-sheet]');
      await sheet.waitFor({ timeout: 10_000 });
      const txt = (await sheet.innerText()).replace(/ /g, ' ');
      check(/Kawalerka w Łodzi/.test(txt) && /2\s?500/.test(txt) && /500/.test(txt), `${tag}: подтверждение называет квартиру, цену 2 500 и остаток 500 (${txt.replace(/\s+/g, ' ').slice(0, 90)})`);
      if (w === 390) await u.page.screenshot({ path: `${OUT}/house-confirm-${w}.png` });
      await sheet.getByRole('button', { name: 'Отмена' }).click();
      await u.page.waitForTimeout(500);
      check((await home(u.page)) === 'housing-opole' && (await card.getAttribute('data-state')) === 'buyable', `${tag}: «Отмена» ничего не меняет`);
      const walletBefore = (await db.select().from(gameWallets).where(eq(gameWallets.userId, u.user.id)))[0].balance;
      check(walletBefore === 3000, `${tag}: деньги на месте после отмены (${walletBefore})`);

      await card.getByRole('button', { name: 'Купить' }).click();
      await u.page.locator('[data-housing-confirm]').click();
      await u.page.waitForFunction(() => document.querySelector('[data-house-room]')?.getAttribute('data-house-room') === 'housing-lodz', null, { timeout: 15_000 });
      await u.page.waitForTimeout(700);
      check(await u.page.locator('.living-picture canvas').getAttribute('data-interior') === 'housing-lodz', tag + ': переезд в Лодзь');
      check((await states(u.page)).join() === 'housing-opole:owned,housing-lodz:selected,housing-krakow:locked,housing-warszawa:locked', `${tag}: состояния после покупки (${(await states(u.page)).join(', ')})`);
      const left = (await db.select().from(gameWallets).where(eq(gameWallets.userId, u.user.id)))[0].balance;
      check(left >= 500 && left <= 560, `${tag}: списано ровно 2 500 (осталось ${left}; до +50 за достижение «Модник»)`);
      if (w === 390) await u.page.screenshot({ path: `${OUT}/house-bought-${w}.png`, fullPage: true });

      // перезагрузка: выбор и покупка на месте
      await u.open();
      check((await home(u.page)) === 'housing-lodz', `${tag}: после перезагрузки комната та же`);
      // назад в бесплатную и снова в купленную — без повторной покупки
      await u.page.locator('[data-housing="housing-opole"]').getByRole('button', { name: 'Выбрать' }).click();
      await u.page.waitForFunction(() => document.querySelector('[data-house-room]')?.getAttribute('data-house-room') === 'housing-opole', null, { timeout: 15_000 });
      await u.page.locator('[data-housing="housing-lodz"]').getByRole('button', { name: 'Выбрать' }).click();
      await u.page.waitForFunction(() => document.querySelector('[data-house-room]')?.getAttribute('data-house-room') === 'housing-lodz', null, { timeout: 15_000 });
      const left2 = (await db.select().from(gameWallets).where(eq(gameWallets.userId, u.user.id)))[0].balance;
      check(left2 === left, `${tag}: переключение туда и обратно денег не тратит (${left} → ${left2})`);
      check(await u.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: нет горизонтальной прокрутки`);
      await u.context.close();
    }

    // ── Мебель, двойное нажатие, переезд ──
    {
      const u = await userPage([390, 844], { balance: 2540 });
      const plant = u.page.locator('[data-furnish="plant"]');
      const room = u.page.locator('.living-picture canvas');
      const change = async (placed: boolean, doubleTap = false) => {
        await plant.click();
        const confirm = u.page.locator('[data-furnish-confirm]');
        if (doubleTap) {
          await confirm.click({ trial: true });
          await confirm.evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
        } else await confirm.click();
        await u.page.locator('[data-sheet]').waitFor({ state: 'hidden' });
        await u.page.waitForFunction(on => document.querySelector('.living-picture canvas')?.getAttribute('data-items')?.split(',').includes('plant') === on, placed);
      };
      await change(true, true);
      await u.open();
      check((await room.getAttribute('data-items'))?.includes('plant'), 'Купленный цветок виден после перезагрузки');
      await change(false);
      await change(true);
      const wallet = (await db.select().from(gameWallets).where(eq(gameWallets.userId, u.user.id)))[0].balance;
      check(wallet === 2500, 'Покупка, двойное нажатие, снятие и повторная установка стоят ровно 40');
      await u.page.locator('[data-housing="housing-lodz"] button').click();
      await u.page.locator('[data-housing-confirm]').click();
      await u.page.locator('[data-house-room="housing-lodz"]').waitFor();
      check((await room.getAttribute('data-items'))?.includes('plant'), 'При переезде растение остаётся в комнате');
      await u.context.close();
    }

    // ── 3. Домашний бонус ──
    {
      const tag = '390px бонус';
      const u = await userPage([390, 844], { goalDone: true, balance: 0 });
      const bonus = u.page.locator('[data-house-bonus]');
      await bonus.waitFor({ timeout: 10_000 });
      check((await bonus.getAttribute('data-house-bonus')) === 'ready', `${tag}: цель дня выполнена — бонус можно забрать`);
      check(await u.page.locator('[data-house-room]').getAttribute('data-house-scene') !== 'work', tag + ': после выполнения цели Бобек отдыхает');
      await u.page.screenshot({ path: `${OUT}/bonus-ready-390.png`, fullPage: true });
      await u.page.locator('[data-house-claim]').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
      await u.page.waitForFunction(() => document.querySelector('[data-house-bonus]')?.getAttribute('data-house-bonus') === 'claimed', null, { timeout: 15_000 });
      const wallet = (await db.select().from(gameWallets).where(eq(gameWallets.userId, u.user.id)))[0].balance;
      check(wallet === 5, `${tag}: двойной тап «Забрать» — ровно +5 (баланс ${wallet})`);
      check(/получен/.test(await bonus.innerText()), `${tag}: «Бонус за сегодня получен»`);
      await u.open();
      check((await u.page.locator('[data-house-bonus]').getAttribute('data-house-bonus')) === 'claimed', `${tag}: после перезагрузки — получен`);
      await u.context.close();
    }

    // ── 4. Автономное поведение в одной комнате ──
    {
      const u = await userPage([390,844]);
      const stage = u.page.locator('[data-house-room]');
      const canvas = await stage.locator('canvas').elementHandle();
      const scene = () => stage.getAttribute('data-house-scene');
      const first = await scene();
      for (let i=0; i<40 && first===await scene(); i++) await u.page.clock.fastForward(5000);
      check(first !== await scene(), 'Занятие меняется самостоятельно');
      check(await canvas!.evaluate(el => el.isConnected), 'Между занятиями сохраняется тот же холст');
      await u.page.clock.fastForward(3000);
      await stage.locator('.living-picture').click();
      await stage.locator('.room-phrase').waitFor();
      check(await stage.locator('.room-phrase [lang=pl]').count() === 1,'Бобек отвечает по-польски');
      const picture = stage.locator('.living-picture');
      const area = await box(u.page, '.living-picture');
      const monitor = { position: { x: area.w * 447 / 500, y: area.h * 200 / 480 } };
      await picture.click(monitor);
      await u.page.locator('[data-room-found="1"]').waitFor();
      check((await stage.locator('.room-phrase [lang=pl]').innerText()) === 'komputer', 'Касание монитора даёт польское слово');
      await picture.click(monitor);
      check(await u.page.locator('[data-room-found="1"]').count() === 1, 'Повторное касание не дублирует слово');
      await u.page.locator('[data-room-words]').click();
      const sheet = u.page.locator('[data-sheet]');
      await sheet.locator('button[aria-pressed]').click();
      const entry = sheet.locator('li button').filter({ hasText: 'komputer' });
      check((await entry.innerText()).includes('?'), 'Переводы скрываются для самопроверки');
      await entry.click();
      check((await entry.innerText()).includes('компьютер'), 'Касание слова открывает перевод');
      await u.open();
      check(await u.page.locator('[data-room-found="1"]').count() === 1, 'Словарь сохраняется после перезагрузки');
      await u.page.clock.fastForward(14 * 3600_000);
      await u.page.waitForFunction(() => document.querySelector('[data-house-room]')?.getAttribute('data-house-scene') === 'sleep');
      await u.context.close();
    }

    // ── 5. Карточка домика на главной ──
    for (const [w, h] of SIZES) {
      const tag = `${w}px главная`;
      const u = await userPage([w, h], { goalDone: true, balance: 1200 });
      await u.page.goto(`${stand.base}/?devUser=${u.id}`);
      const card = u.page.locator('[data-home-house]');
      await card.waitFor({ timeout: 30_000 });
      await card.scrollIntoViewIfNeeded();
      await u.page.waitForTimeout(1200);
      check(await card.locator('canvas[data-interior="housing-opole"]').count() === 1, tag + ': на главной тот же интерьер');
      check((await card.locator('[data-home-house-bonus]').count()) === 1 && /\+5/.test(await card.locator('[data-home-house-bonus]').innerText()), `${tag}: значок «+5» — бонус можно забрать`);
      const txt = (await card.innerText()).replace(/\s+/g, ' ');
      check(/Pokój w Opolu/.test(txt) && /Копим на Kawalerka w Łodzi: 1 200 \/ 2 500/.test(txt.replace(/ /g, ' ')), `${tag}: название квартиры и накопление (${txt.slice(0, 110)})`);
      const b = await card.evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, r: r.right }; });
      check(b.x >= 0 && b.r <= w + 1 && (await u.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)), `${tag}: карточка в кадре, нет горизонтальной прокрутки`);
      if (w === 390) await card.screenshot({ path: `${OUT}/home-card-${w}.png` });
      await card.click();
      await u.page.waitForURL(/\/house/, { timeout: 10_000 });
      check(/\/house/.test(u.page.url()), `${tag}: нажатие ведёт в домик`);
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
