/**
 * Гардероб «готовые образы» (2026-11-02, docs/OUTFITS.md) в реальном браузере (Chromium, не Telegram на iPhone / Android).
 *
 *   node --import tsx scripts/outfits-screens.ts   → test-results/outfits/*.png
 *
 * 1. «Магазин»: три уровня Osiedle / Starówka / Wawel (польские названия), в каждом — образы; стартовый «Podróżnik» первым и надет; отдельных вещей
 *    (кепки, очков…) в продаже нет; картинки карточек загружаются; нет горизонтальной прокрутки; 320 / 390 / 430.
 * 2. Примерка образа меняет Бобека на сцене (data-look-preview), без денег — «Не хватает», с деньгами — одна покупка, затем «Надеть»:
 *    на сервере ровно набор образа, карточка «Надето», после перезагрузки так же.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { BOBEK_COLLECTION, resolveLook } from '@polski-go/shared';
import { rigFor } from '../apps/web/src/lib/bobek/motion';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const OUT = resolve(root, 'test-results/outfits');
const SIZES: [number, number][] = [[320, 640], [390, 844], [430, 932]];

const failures: string[] = [];
const check = (ok: unknown, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

async function main() {
  const looks = [{}, { BACKPACK: 'backpack-travel' }, ...BOBEK_COLLECTION.map(({ slug }) => ({ COSTUME: slug }))];
  for (const wear of looks) {
    const { layers } = resolveLook(null, wear, { mood: 'wave' });
    check(layers.length === 1 && !!rigFor(layers[0].asset), 'Есть разметка для ' + layers[0]?.asset);
  }
  const { chromium } = require('playwright') as typeof import('playwright');
  const { db } = await import(root + '/apps/server/src/db/index.ts');
  const { gameWallets } = await import(root + '/apps/server/src/db/schema.ts');
  const { eq } = await import('drizzle-orm');
  const stand = await startStand({ ui: 'dev' });
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const pageErrors: string[] = [];
  let devUser = 997900;

  async function userPage(size: [number, number], balance = 0) {
    const u = await stand.login();
    await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
    await u.call('PATCH', '/api/me/settings', { theme: 'dark', reducedMotion: true });
    await db.update(gameWallets).set({ balance }).where(eq(gameWallets.userId, u.user.id));
    const id = String(++devUser);
    const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, hasTouch: true, locale: 'ru-RU' });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.addInitScript(({ token, id }) => localStorage.setItem('pg_auth', JSON.stringify({ token, owner: `dev:${id}`, exp: Date.now() + 86_400_000 })), { token: u.token, id });
    const open = async (tab: 'shop' | 'rewards' = 'shop') => {
      await page.goto(`${stand.base}/shop?${tab === 'shop' ? 'tab=shop&' : ''}devUser=${id}`);
      await page.locator(tab === 'shop' ? '[data-looks] [data-outfit]' : 'article.costume-card').first().waitFor({ timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(700);
    };
    await open();
    return { ...u, page, context, open, id };
  }

  try {
    // ── 1. Магазин образов ──
    for (const [w, h] of SIZES) {
      const tag = `${w}px`;
      const u = await userPage([w, h]);
      const tiers = await u.page.locator('[data-looks] section[data-tier]').evaluateAll((els) => els.map((e) => ({ t: e.getAttribute('data-tier'), title: (e.querySelector('h2') as HTMLElement).innerText.replace(/\s+/g, ' '), n: e.querySelectorAll('[data-outfit], article.costume-card').length })));
      check(tiers.map((x) => x.t).join() === 'rare,epic,legendary', `${tag}: три уровня по порядку (${tiers.map((x) => x.title).join(' | ')})`);
      check(/Osiedle/.test(tiers[0]?.title ?? '') && /Starówka/.test(tiers[1]?.title ?? '') && /Wawel/.test(tiers[2]?.title ?? ''), `${tag}: польские названия уровней`);
      check(tiers.map((x) => x.n).join() === '7,6,6', `${tag}: в каждом уровне образы (${tiers.map((x) => x.n).join('/')})`);
      const first = u.page.locator('[data-looks] section[data-tier="rare"] [data-outfit]').first();
      check((await first.getAttribute('data-outfit')) === 'outfit-hoodie-pack' && (await first.getAttribute('data-outfit-state')) === 'wearing', `${tag}: «Podróżnik» первым и надет`);
      check((await u.page.locator('[data-looks] .item-card').count()) === 0 && (await u.page.locator('[data-frames]').count()) === 0, `${tag}: поштучных вещей и рамок профиля в продаже нет`);
      check((await u.page.locator('.chip-tab', { hasText: 'Шапки' }).count()) === 0, `${tag}: категорий вещей нет`);
      // все картинки карточек загружаются (ленивые — после прокрутки)
      await u.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await u.page.waitForTimeout(900);
      for (const el of await u.page.locator('[data-outfit] img').all()) await el.scrollIntoViewIfNeeded();
      await u.page.waitForTimeout(900);
      const imgs = await u.page.locator('[data-outfit] img').evaluateAll((els) => els.map((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0));
      // Магазин 6 × 3 (2026-11-30): число образов по уровням проверено выше («7/6/6»); здесь — у каждой карточки готового образа
      // (`data-outfit`, у костюмов своя разметка) есть картинки, и все загружены.
      const outfitCards = await u.page.locator('[data-outfit]').count();
      check(outfitCards > 0 && imgs.length >= outfitCards && imgs.every(Boolean), `${tag}: картинки образов загружены (${imgs.filter(Boolean).length}/${imgs.length}, карточек ${outfitCards})`);
      const clip = await u.page.locator('[data-outfit] h3').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
      check(clip === 0, `${tag}: названия образов не обрезаны`);
      check(await u.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: нет горизонтальной прокрутки`);
      await u.page.evaluate(() => window.scrollTo(0, 0));
      await u.page.screenshot({ path: `${OUT}/shop-${w}.png`, fullPage: true });
      await u.context.close();
    }

    // ── 2. Примерка, покупка, «Надеть» ──
    {
      const tag = '390px покупка';
      const u = await userPage([390, 844], 0);
      const slug = 'costume-detective';
      const card = u.page.locator(`[data-outfit="${slug}"]`);
      await card.scrollIntoViewIfNeeded();
      const stage = u.page.locator('.wardrobe-stage [data-look]').first();
      const before = await stage.getAttribute('data-look-items');
      await card.getByRole('button', { name: 'Примерить' }).click();
      const sheet = u.page.locator('.action-sheet');
      await sheet.waitFor({ timeout: 5_000 });
      await u.page.waitForTimeout(400);
      check((await stage.getAttribute('data-look-preview')) === 'true' && (await stage.getAttribute('data-look-items')) !== before, `${tag}: примерка меняет Бобека на сцене`);
      check(await stage.evaluate((el) => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight), `${tag}: крупный образ виден без прокрутки`);
      check(/Не хватает|Недостаточно/i.test(await sheet.innerText()), `${tag}: без денег — «не хватает» (${(await sheet.innerText()).replace(/\s+/g, ' ').slice(0, 60)})`);
      await u.page.screenshot({ path: `${OUT}/try-390.png` });
      await u.context.close();

      const v = await userPage([390, 844], 3000);
      const card2 = v.page.locator(`[data-outfit="${slug}"]`);
      await card2.scrollIntoViewIfNeeded();
      const buys: string[] = [];
      v.page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/api/shop/buy')) buys.push(r.url()); });
      await card2.getByRole('button', { name: 'Примерить' }).click();
      const sheet2 = v.page.locator('.action-sheet');
      await sheet2.waitFor({ timeout: 5_000 });
      await sheet2.locator('button.btn-primary').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
      await sheet2.getByRole('button', { name: 'Надеть' }).waitFor({ timeout: 10_000 });
      check(buys.length === 1, `${tag}: двойной тап «Купить» — один запрос (${buys.length})`);
      const wallet = (await db.select().from(gameWallets).where(eq(gameWallets.userId, v.user.id)))[0].balance;
      check(wallet >= 3000 - 2200 && wallet <= 3000 - 2200 + 60, `${tag}: списана цена образа 2200 (осталось ${wallet}; до +50 за значки)`);
      await sheet2.getByRole('button', { name: 'Надеть' }).click();
      await sheet2.waitFor({ state: 'detached', timeout: 10_000 });
      const wear = (await v.call('GET', '/api/me')).body.outfit.wear as Record<string, string>;
      const sorted = Object.entries(wear).map(([k, x]) => `${k}:${x}`).sort().join();
      check(sorted === 'BACKPACK:backpack-travel,COSTUME:costume-detective', `${tag}: на сервере ровно набор образа (${sorted})`);
      await v.page.waitForTimeout(500);
      check((await card2.getAttribute('data-outfit-state')) === 'wearing', `${tag}: карточка «Надето»`);
      check((await v.page.locator('[data-outfit="outfit-hoodie-pack"]').getAttribute('data-outfit-state')) === 'owned', `${tag}: «Podróżnik» больше не надет, но свой`);
      await v.open();
      check((await v.page.locator(`[data-outfit="${slug}"]`).getAttribute('data-outfit-state')) === 'wearing', `${tag}: после перезагрузки образ надет`);
      await v.page.screenshot({ path: `${OUT}/bought-390.png` });
      check(await v.page.locator('.wardrobe-stage .is-live').count() === 0, 'Уменьшение движения отключает цикл');
      await v.call('PATCH', '/api/me/settings', { reducedMotion: false });
      await v.open();
      const stageBox = v.page.locator('.wardrobe-stage');
      const gesture = stageBox.locator('canvas.bobek-rig[data-ready]');
      await gesture.waitFor({ timeout: 10000 });
      const sample = () => gesture.evaluate((el: HTMLCanvasElement) => el.toDataURL());
      const firstFrame = await sample();
      await v.page.waitForTimeout(500);
      check(firstFrame !== await sample(), 'На примерке меняются кадры анимации');
      check(await stageBox.locator('.bobek-body img:visible').count() === 0, 'Нет второго видимого рисунка поверх модели');
      await v.page.screenshot({ path: `${OUT}/greeting.png` });

      const touch = await v.context.newCDPSession(v.page);
      const area = (await stageBox.boundingBox())!;
      const cx = area.x + area.width / 2, cy = area.y + area.height / 2;
      const swipe = async (dx: number) => {
        for (const d of [0, dx / 2, dx]) {
          await touch.send('Input.dispatchTouchEvent', {
            type: d ? 'touchMove' : 'touchStart', touchPoints: [{ x: cx + d, y: cy }],
          });
        }
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await v.page.waitForTimeout(500);
      };
      const selection = () => stageBox.locator('[data-look]').getAttribute('data-look-items');
      const worn = await selection();
      await swipe(-96);
      check(await selection() !== worn, 'Свайп влево показывает соседний костюм');
      await swipe(96);
      check(await selection() === worn, 'Обратный свайп возвращает тот же костюм');
      await v.page.goto(`${stand.base}/?devUser=${v.id}`);
      const hero = v.page.locator('.home-hero-beaver');
      await hero.locator('canvas.bobek-rig[data-ready]').waitFor({ timeout: 15000 });
      await v.page.waitForTimeout(850);
      await v.page.screenshot({ path: `${OUT}/home-390.png` });
      check(await hero.evaluate((el) => {
        const a = el.getBoundingClientRect();
        const b = el.querySelector('.bobek-body')!.getBoundingClientRect();
        return Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 4;
      }), 'Бобек по центру своей части баннера');
      const actor = hero.locator('canvas[data-rig="costumes/detective"]');
      await hero.locator('.hero-beaver-hit').click();
      await v.page.waitForFunction(() => !!document.querySelector<HTMLCanvasElement>('.home-hero-beaver canvas')?.style.transform, null, {timeout: 3000});
      check(await actor.count() === 1, 'Тап сохраняет надетый образ при прыжке');
      await v.page.emulateMedia({ reducedMotion: 'reduce' });
      await v.page.waitForTimeout(300);
      check(await hero.locator('.is-live').count() === 0, 'Системное ограничение движения отключает цикл');
      await v.page.locator('[data-tab="profile"]').click();
      await v.page.locator('.profile-tabs button').last().click();
      const starterCard = v.page.locator('[data-profile-look="outfit-hoodie-pack"]');
      await starterCard.waitFor();
      check(await v.page.locator('.profile-model [data-look-items*="costume-detective"]').count() === 1,
        'В профиле виден надетый детектив, а стартовый комплект доступен в гардеробе');
      await starterCard.click();
      await v.page.locator('[data-outfit="outfit-hoodie-pack"].is-selected').waitFor();
      check(await v.page.locator('.wardrobe-stage [data-look-preview="true"]').count() === 1,
        'Переход из профиля открывает примерку выбранного комплекта');
      check((await v.call('GET', '/api/me')).body.outfit.wear.COSTUME === 'costume-detective',
        'Примерка из профиля не меняет надетый костюм');
      await v.context.close();
    }
    // ── 3. «Путешественник» во вкладке «Награды» (жалоба владельца 2026-11-07): надет образ с кепкой и очками, а «Путешественник» значился надетым,
    //      примерка показывала Бобека в кепке и очках, «Надеть» не было. «Путешественник» = стартовый образ Podróżnik (худи и рюкзак).
    {
      const tag = '390px путешественник';
      // «Krakowiak» — Starówka, 2000 zł (магазин 6 × 3, 2026-11-30).
      const u = await userPage([390, 844], 2500);
      const krakow = ((await u.call('GET', '/api/shop')).body.items as { id: string; slug: string }[]).find((i) => i.slug === 'costume-krakow')!;
      await u.call('POST', '/api/shop/buy', { itemId: krakow.id });
      await u.call('POST', '/api/inventory/equip', { itemId: krakow.id, equipped: true });
      const wearBefore = Object.keys((await u.call('GET', '/api/me')).body.outfit.wear).sort().join();
      check(wearBefore === 'BACKPACK,COSTUME', `${tag}: надет «Krakowiak» (${wearBefore})`);
      await u.open('rewards');
      check(await u.page.locator('.wardrobe-stage img[data-look-layer][src*="costumes/krakow"]').count() === 1, `${tag}: на сцене Krakowiak`);
      await u.page.screenshot({ path: `${OUT}/krakow-worn-390.png` });
      const traveller = u.page.locator('article.costume-card').first();
      check(!((await traveller.getAttribute('class')) ?? '').includes('is-equipped'), `${tag}: «Путешественник» не помечен надетым, пока надет другой образ`);
      await traveller.getByRole('button', { name: 'Примерить' }).click();
      const sheet = u.page.locator('.action-sheet');
      await sheet.waitFor({ timeout: 5_000 });
      await u.page.waitForTimeout(500);
      const stageItems = (await u.page.locator('.wardrobe-stage [data-look]').first().getAttribute('data-look-items')) ?? '';
      check(!/costume-krakow/.test(stageItems), `${tag}: примерка «Путешественника» без костюма (${stageItems})`);
      check(/Надето/.test(await u.page.locator('[data-try-caption]').innerText()) === false, `${tag}: подпись сцены не говорит «Надето»`);
      await u.page.screenshot({ path: `${OUT}/traveller-try-390.png` });
      const wear = sheet.getByRole('button', { name: 'Снять костюм' });
      check((await wear.count()) === 1 && (await wear.isEnabled()), `${tag}: в панели есть активная кнопка «Снять костюм»`);
      await wear.click();
      await sheet.waitFor({ state: 'detached', timeout: 10_000 });
      const wearAfter = Object.entries((await u.call('GET', '/api/me')).body.outfit.wear as Record<string, string>).map(([k, x]) => `${k}:${x}`).sort().join();
      check(wearAfter === 'BACKPACK:backpack-travel', `${tag}: на сервере ровно стартовый образ (${wearAfter})`);
      await u.page.waitForTimeout(500);
      check(((await traveller.getAttribute('class')) ?? '').includes('is-equipped'), `${tag}: «Путешественник» теперь надет`);
      await u.open('rewards');
      check(((await u.page.locator('article.costume-card').first().getAttribute('class')) ?? '').includes('is-equipped'), `${tag}: после перезагрузки «Путешественник» надет`);
      await u.page.screenshot({ path: `${OUT}/traveller-worn-390.png` });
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
