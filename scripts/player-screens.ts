/**
 * Профиль игрока и коллекция на своём профиле (2026-11-30, docs/superpowers/specs/2026-11-30-rewards-profile-design.md, раздел 5)
 * в реальном браузере (Chromium).
 *
 *   node --import tsx scripts/player-screens.ts   → test-results/player/*.png
 *
 * Игрок «Ola z Krakowa»: значки (Złoto, Srebro, Brąz), карточки (Варшава — золото, Лодзь — серебро, Краков — бронза), костюм
 * «Starówka» надет, костюм-награда в шкафу; победитель прошлой недели. Проверки: профиль открывается нажатием среди победителей
 * прошлой недели и у друзей; очки коллекции — те же, что отдаёт API; значки (витрина + остальные открытые маленькими, закрытых нет),
 * только открытые карточки (лучшие первыми), высота страницы ≤ 1600 px (владелец 05.12: «очень большая страница»), надетый
 * костюм на Бобеке, жалоба открывает диалог; «Публичный профиль» выключен — только имя; скрылся из рейтингов (не друг) —
 * «профиль недоступен»; свой профиль — блок «Коллекция» и «Как тебя видят другие» без кнопки жалобы. Нет горизонтальной
 * прокрутки, имя не обрезано, картинки загружены — 360 / 390 / 430, тёмная и светлая тема.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const OUT = resolve(root, 'test-results/player');
const SIZES: [number, number][] = [[360, 740], [390, 844], [430, 932]];

const failures: string[] = [];
const check = (ok: unknown, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

async function main() {
  const { chromium } = require('playwright') as typeof import('playwright');
  const { db } = await import(root + '/apps/server/src/db/index.ts');
  const schema = await import(root + '/apps/server/src/db/schema.ts');
  const { cities, cosmeticItems, friendships, leagueAwards, playerProgress, userBadges, userCities, userInventory, userLessonProgress, userProfiles, userSettings } = schema;
  const { CITY_LESSON_IDS } = await import(root + '/apps/server/src/services/cards.ts');
  const { leagueWeek } = await import(root + '/packages/shared/src/index.ts');
  const { eq } = await import('drizzle-orm');
  const stand = await startStand({ ui: 'dev' });
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const pageErrors: string[] = [];
  let devUser = 999600;

  const pass = async (userId: string, slug: string, stars: number | null) => {
    const c = (await db.select({ id: cities.id }).from(cities).where(eq(cities.slug, slug)))[0];
    await db.insert(userCities).values({ userId, cityId: c.id, bossPassedAt: new Date() }).onConflictDoUpdate({ target: [userCities.userId, userCities.cityId], set: { bossPassedAt: new Date() } });
    if (stars === null) return;
    const ids = CITY_LESSON_IDS.get(slug)!;
    await db.insert(userLessonProgress).values(ids.map((lessonId: string) => ({ userId, lessonId, completions: 1, stars, firstCompletedAt: new Date(), lastCompletedAt: new Date() }))).onConflictDoNothing();
  };
  const item = async (slug: string) => (await db.select({ id: cosmeticItems.id, assetKey: cosmeticItems.assetKey }).from(cosmeticItems).where(eq(cosmeticItems.slug, slug)))[0];
  const player = async (name: string) => {
    const u = await stand.login();
    await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
    await db.insert(userProfiles).values({ userId: u.user.id, displayName: name }).onConflictDoUpdate({ target: userProfiles.userId, set: { displayName: name } });
    return u;
  };

  // Игрок, чей профиль смотрим.
  const ola = await player('Ola z Krakowa');
  await db.update(playerProgress).set({ playerLevel: 7, xpTotal: 2400, streakBest: 31, wordsLearned: 512 }).where(eq(playerProgress.userId, ola.user.id));
  await db.insert(userBadges).values([
    { userId: ola.user.id, family: 'lekcje', level: 3, unlockedAt: new Date() },
    { userId: ola.user.id, family: 'seria', level: 2, unlockedAt: new Date() },
    { userId: ola.user.id, family: 'slowa', level: 1, unlockedAt: new Date() },
    // Ещё два открытых — в витрину не входят (витрина — три высших), показываются маленькими под ней.
    { userId: ola.user.id, family: 'bez-bledow', level: 2, unlockedAt: new Date() },
    { userId: ola.user.id, family: 'misje', level: 1, unlockedAt: new Date() },
  ]).onConflictDoNothing();
  await pass(ola.user.id, 'warszawa', 3);
  await pass(ola.user.id, 'lodz', 2);
  await pass(ola.user.id, 'krakow', null);
  const winter = await item('costume-winter');
  const barista = await item('costume-barista');
  await db.insert(userInventory).values([{ userId: ola.user.id, itemId: winter.id, source: 'shop', equipped: true }, { userId: ola.user.id, itemId: barista.id, source: 'reward' }]).onConflictDoNothing();
  await db.insert(leagueAwards).values({ week: leagueWeek(new Date(Date.now() - 7 * 86_400_000)), userId: ola.user.id, rank: 1, xp: 900, zlotki: 300, createdAt: new Date() }).onConflictDoNothing();
  // Выключил «Публичный профиль»; скрылся из рейтингов.
  const shy = await player('Kasia Prywatna');
  await db.update(userSettings).set({ publicProfile: false }).where(eq(userSettings.userId, shy.user.id));
  const ghost = await player('Duch');
  await db.update(userSettings).set({ showInLeaderboard: false }).where(eq(userSettings.userId, ghost.user.id));

  async function viewer(size: [number, number], theme: 'dark' | 'light', path: string, ready: string) {
    const u = await stand.login();
    await u.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
    await u.call('PATCH', '/api/me/settings', { theme, reducedMotion: true });
    const id = String(++devUser);
    const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, locale: 'ru-RU' });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.addInitScript(({ token, id }) => localStorage.setItem('pg_auth', JSON.stringify({ token, owner: `dev:${id}`, exp: Date.now() + 86_400_000 })), { token: u.token, id });
    await page.goto(`${stand.base}${path}${path.includes('?') ? '&' : '?'}devUser=${id}`);
    await page.locator(ready).first().waitFor({ timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    return { ...u, page, context, url: (path: string) => `${stand.base}${path}${path.includes('?') ? '&' : '?'}devUser=${id}` };
  }
  const settle = async (page: import('playwright').Page) => {
    await page.evaluate(async () => {
      // Ленивые картинки ниже первого экрана: прокрутить до конца и вернуться.
      window.scrollTo(0, document.body.scrollHeight);
      await new Promise((r) => setTimeout(r, 500));
      window.scrollTo(0, 0);
    });
    await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
  };
  const common = async (page: import('playwright').Page, tag: string) => {
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: нет горизонтальной прокрутки`);
    const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute('src')).map((i) => i.getAttribute('src')));
    check(broken.length === 0, `${tag}: картинки загружены${broken.length ? ' (' + broken.slice(0, 3).join(', ') + ')' : ''}`);
  };

  try {
    const api = (await ola.call('GET', `/api/players/${ola.user.id}`)).body;
    check(api.collection.score > 0, `API: очки коллекции Оли ${api.collection.score}`);

    for (const [w, h] of SIZES) {
      for (const theme of ['dark', 'light'] as const) {
        const tag = `${w}px ${theme}`;
        // Из лиги: победители прошлой недели.
        const v = await viewer([w, h], theme, '/social', '[data-lb-last-week]');
        await v.page.locator(`[data-lb-last-week] [data-player-open="${ola.user.id}"]`).click();
        await v.page.locator('[data-player-hero]').waitFor({ timeout: 15_000 });
        check(v.page.url().includes(`/player/${ola.user.id}`), `${tag}: нажатие на победителя открывает его профиль`);
        await settle(v.page);
        const p = v.page;
        check((await p.locator('[data-player-name]').innerText()).trim() === 'Ola z Krakowa', `${tag}: имя игрока`);
        const nameClipped = await p.locator('[data-player-name]').evaluate((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1);
        check(!nameClipped, `${tag}: имя не обрезано`);
        const hero = (await p.locator('[data-player-hero]').innerText()).replace(/\s+/g, ' ');
        check(/Уровень 7/.test(hero) && /Золотая лига/.test(hero) && /Играет с [а-я]+ \d{4}/.test(hero), `${tag}: уровень, лига, месяц регистрации (${hero})`);
        const stats = (await p.locator('[data-player-stats]').innerText()).replace(/\s+/g, ' ');
        check(/31/.test(stats) && /512/.test(stats) && /Лучшая серия/.test(stats), `${tag}: лучшая серия, слова, города (${stats})`);
        const score = Number(await p.locator('[data-collection-score]').getAttribute('data-collection-score'));
        check(score === api.collection.score, `${tag}: очки коллекции на экране = API (${score} / ${api.collection.score})`);
        const legend = (await p.locator('[data-collection-legend]').innerText()).replace(/\s+/g, ' ');
        check(legend.includes(`Значки ${api.collection.badges}`) && legend.includes(`Карточки ${api.collection.cards}`) && legend.includes(`Образы ${api.collection.looks}`), `${tag}: разбивка очков подписана (${legend})`);
        // Компактный профиль (владелец 05.12: «очень большая страница»): витрина — три высших значка, остальные открытые — маленькими
        // под ней, закрытых нет (их число — в заголовке); карточки — только открытые, лучшие первыми.
        const showcase = await p.locator('[data-player-showcase] [data-badge]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-badge')}:${e.getAttribute('data-level')}`));
        check(showcase.join() === 'lekcje:3,seria:2,bez-bledow:2', `${tag}: витрина — три высших значка (${showcase.join()})`);
        const more = await p.locator('[data-player-badges-more] [data-badge]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-badge')}:${e.getAttribute('data-level')}`));
        check(more.join() === 'slowa:1,misje:1', `${tag}: остальные открытые значки — маленькими (${more.join()})`);
        const moreText = (await p.locator('[data-player-badges-more]').innerText()).replace(/\s+/g, ' ');
        check(/Слова/.test(moreText) && /Миссии/.test(moreText) && /Brąz/i.test(moreText), `${tag}: у маленьких значков название и уровень (${moreText})`);
        check((await p.locator('[data-badge][data-level="0"]').count()) === 0, `${tag}: закрытых значков на странице нет`);
        const badgesTitle = (await p.locator('[data-player-badges-title]').innerText()).replace(/\s+/g, ' ');
        check(/5\/15/.test(badgesTitle), `${tag}: в заголовке значков — открыто 5 из 15 (${badgesTitle})`);
        const cards = await p.locator('[data-player-card]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-player-card')}:${e.getAttribute('data-card-tier')}`));
        check(cards.join() === 'warszawa:3,lodz:2,krakow:1', `${tag}: только открытые карточки, лучшие первыми (${cards.join()})`);
        const cardsTitle = (await p.locator('[data-player-cards-title]').innerText()).replace(/\s+/g, ' ');
        check(/3\/20/.test(cardsTitle), `${tag}: в заголовке карточек — 3 из 20 (${cardsTitle})`);
        const counts = (await p.locator('[data-player-card-counts]').innerText()).replace(/\s+/g, ' ');
        check(/1 Золото 1 Серебро 1 Бронза/i.test(counts), `${tag}: счётчики карточек (${counts})`);
        const height = await p.evaluate(() => document.documentElement.scrollHeight);
        check(height <= 1600, `${tag}: страница профиля не длиннее 1600 px (${height}; было ≈ 2180)`);
        // Названия значков целиком и без разрыва посреди слова (находка: в 4 колонки «Коллекцио-нер», «Грамматик-а»).
        const clippedTitles = await p.locator('[data-player-showcase] [data-badge-title], [data-player-badges-more] [data-badge-title]').evaluateAll((els) => els.filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1 || (e.textContent ?? '').split(/\s+/).some((w) => { const r = document.createRange(); const i = (e.textContent ?? '').indexOf(w); r.setStart(e.firstChild!, i); r.setEnd(e.firstChild!, i + w.length); return r.getClientRects().length > 1; })).map((e) => e.textContent));
        check(clippedTitles.length === 0, `${tag}: названия значков не обрезаны${clippedTitles.length ? ' (' + clippedTitles.join(', ') + ')' : ''}`);
        const equipped = await p.locator('[data-player-look] [data-look]').getAttribute('data-look-equipped');
        check((equipped ?? '').includes(winter.assetKey), `${tag}: на Бобеке надет костюм игрока (${equipped})`);
        const looks = (await p.locator('[data-player-looks]').innerText()).replace(/\s+/g, ' ');
        check(/Из магазина 1\/18/.test(looks) && /Награды 1\/6/.test(looks), `${tag}: образы (${looks})`);
        await common(p, tag);
        await p.screenshot({ path: `${OUT}/player-${w}-${theme}.png`, fullPage: true });
        if (w === 390) {
          await p.locator('[data-player-report]').click();
          await p.locator('[data-report-reason="name"]').waitFor({ timeout: 5_000 });
          check(await p.getByText('Ola z Krakowa').last().isVisible(), `${tag}: «Пожаловаться» открывает диалог с именем игрока`);
          await p.screenshot({ path: `${OUT}/report-${theme}.png` });
          await p.keyboard.press('Escape');
        }
        await v.context.close();
      }
    }

    // Друзья: нажатие на друга открывает профиль.
    {
      const v = await viewer([390, 844], 'dark', '/social?tab=friends', '[data-invite-features]');
      await db.insert(friendships).values({ requesterId: v.user.id, addresseeId: ola.user.id, status: 'ACCEPTED' });
      await v.page.reload();
      await v.page.locator(`[data-player-open="${ola.user.id}"]`).click({ timeout: 20_000 });
      await v.page.locator('[data-player-hero]').waitFor({ timeout: 15_000 });
      check(/Друг/.test(await v.page.locator('[data-player-hero]').innerText()), '390px: из друзей — профиль с отметкой «Друг»');
      // Скрытый профиль и недоступный.
      await v.page.goto(v.url(`/player/${shy.user.id}`));
      await v.page.locator('[data-player-hidden]').waitFor({ timeout: 15_000 });
      const hidden = await v.page.locator('[data-player-hidden]').innerText();
      check(/Kasia Prywatna/.test(hidden) && /скрыл свой профиль/.test(hidden) && (await v.page.locator('[data-player-badges]').count()) === 0, '390px: «Публичный профиль» выключен — только имя');
      await v.page.screenshot({ path: `${OUT}/hidden-dark.png` });
      await v.page.goto(v.url(`/player/${ghost.user.id}`));
      await v.page.locator('[data-player-missing]').waitFor({ timeout: 15_000 });
      check(/Профиль недоступен/.test(await v.page.locator('[data-player-missing]').innerText()), '390px: скрылся из рейтингов, не друг — «Профиль недоступен»');
      await v.page.screenshot({ path: `${OUT}/missing-dark.png` });
      await v.context.close();
    }

    // Свой профиль: блок «Коллекция» и «Как тебя видят другие».
    for (const theme of ['dark', 'light'] as const) {
      const v = await viewer([390, 844], theme, '/profile', '[data-profile-collection]');
      // Значок на витрине: медаль — позиционированные элементы поверх карточки; нажатие по ней тоже должно открывать значки.
      await db.insert(userBadges).values({ userId: v.user.id, family: 'seria', level: 1, unlockedAt: new Date() }).onConflictDoNothing();
      await v.page.reload();
      await v.page.locator('[data-profile-showcase] [data-player-showcase]').waitFor({ timeout: 20_000 });
      await settle(v.page);
      const block = (await v.page.locator('[data-profile-collection]').innerText()).replace(/\s+/g, ' ');
      check(/Очки коллекции/i.test(block) && /Витрина профиля/i.test(block) && /Карточки городов/i.test(block) && /Из магазина 0\/18/.test(block), `390px ${theme}: блок «Коллекция» на своём профиле`);
      await common(v.page, `390px ${theme} свой профиль`);
      await v.page.locator('[data-profile-collection]').screenshot({ path: `${OUT}/profile-collection-${theme}.png` });
      // Вся карточка нажимается (кнопка-заголовок растянута): нажатие мышью по счётчикам и по значкам витрины тоже ведёт дальше.
      for (const [card, url] of [['[data-profile-cards]', /\/passport/], ['[data-profile-showcase]', /\/achievements/]] as const) {
        await v.page.locator(card).evaluate((e) => e.scrollIntoView({ block: 'center' }));
        const box = (await v.page.locator(`${card} > :last-child`).boundingBox())!;
        await v.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        check(await v.page.waitForURL(url, { timeout: 10_000 }).then(() => true, () => false), `390px ${theme}: нажатие по содержимому ${card} открывает ${url}`);
        await v.page.goBack();
        await v.page.locator('[data-profile-public]').waitFor({ timeout: 15_000 });
      }
      await v.page.locator('[data-profile-public]').click();
      await v.page.locator('[data-player-self]').waitFor({ timeout: 15_000 });
      check((await v.page.locator('[data-player-report]').count()) === 0 && v.page.url().includes(`/player/${v.user.id}`), `390px ${theme}: «Как тебя видят другие» — свой публичный профиль без жалобы`);
      await settle(v.page); // иначе снимок попадает на проявление страницы — выходит затемнённым
      await v.page.screenshot({ path: `${OUT}/self-${theme}.png`, fullPage: true });
      await v.context.close();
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
