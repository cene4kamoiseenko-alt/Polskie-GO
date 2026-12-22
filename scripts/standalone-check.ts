/**
 * Вход вне Telegram в настоящем браузере (Chromium; не Android и не Telegram): экран приветствия, гость, вход по коду из Telegram, код в настройках, Premium без Stars,
 * манифест и значки, страницы /privacy и /delete-account, service worker с офлайн-страницей.
 *
 *   node --import tsx scripts/standalone-check.ts           → test-results/standalone/*.png
 *   (service worker проверяется на сборке apps/web/dist: сначала `npm run build:web`; нет сборки — эта часть пропускается и это печатается)
 *
 * `?standalone=1` на localhost включает тот же вход, что в Android-приложении: без него localhost работает через /api/auth/dev (тесты и разработка).
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromiumPath, startStand } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const OUT = resolve(root, 'test-results/standalone');
const failures: string[] = [];
const check = (ok: unknown, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

async function main() {
  const { chromium } = require('playwright') as typeof import('playwright');
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const pageErrors: string[] = [];
  const newPage = async (locale = 'ru-RU') => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale });
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    return { context, page };
  };

  // ── Часть 1: Vite dev ──
  const stand = await startStand({ ui: 'dev' });
  try {
    const base = stand.base;
    const url = (path: string) => `${base}${path}${path.includes('?') ? '&' : '?'}standalone=1`;

    // 1. Первый запуск: приветствие.
    const a = await newPage();
    await a.page.goto(url('/'));
    await a.page.locator('[data-welcome]').waitFor({ timeout: 30_000 });
    check(await a.page.locator('h1').innerText().then((t) => /POLSKI GO/.test(t)), '1. первый запуск вне Telegram: экран приветствия, заголовок «POLSKI GO»');
    check((await a.page.locator('[data-welcome-guest]').count()) === 1 && (await a.page.locator('[data-welcome-have-code]').count()) === 1, '1. две кнопки: «Начать» и «Я уже играю в Telegram»');
    check(await a.page.locator('a[href^="/privacy"]').count(), '1. ссылка на политику конфиденциальности');
    check((await a.page.evaluate(() => document.documentElement.scrollWidth)) <= 390, '1. нет горизонтальной прокрутки на 390 px');
    await a.page.screenshot({ path: `${OUT}/welcome.png` });

    // 1b. Вид приветствия (2026-12-22): сцена и логотип владельца, заголовок в одну строку, всё в кадре, лицо Бобека и логотип не закрыты.
    for (const locale of ['ru-RU', 'uk-UA', 'en-US']) {
      const v = await newPage(locale);
      for (const [w, h] of [[320, 568], [360, 740], [390, 844], [430, 932]] as const) {
        await v.page.setViewportSize({ width: w, height: h });
        await v.page.goto(url('/'));
        await v.page.locator('[data-welcome-guest]').waitFor({ timeout: 30_000 });
        await v.page.waitForTimeout(900); // Бобек появляется с анимацией
        const m = await v.page.evaluate(() => {
          // Без именованных функций: tsx добавляет к ним __name, а на странице его нет.
          const [logoBox, bobek, card, sheet] = ['.splash-logo', '.splash-beaver', '.welcome-card', '[data-welcome]'].map((s) => { const b = document.querySelector(s)!.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, h: b.height }; });
          const h1 = document.querySelector('h1')!, logo = document.querySelector<HTMLImageElement>('.splash-logo')!;
          return { logo: logoBox, loaded: logo.naturalWidth > 0, bobek, card, sheet, lines: Math.round(h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight)), sw: document.documentElement.scrollWidth };
        });
        check(m.loaded && m.logo.x >= 0 && m.logo.r <= w && m.lines === 1, `1b. ${locale} ${w}px: логотип владельца в кадре, заголовок в одну строку`);
        check(m.sheet.b <= h + 1 && m.sheet.y >= 0 && m.sw <= w, `1b. ${locale} ${w}px: карточка и кнопки целиком в кадре`);
        check(m.card.y >= m.bobek.y + m.bobek.h * 0.4, `1b. ${locale} ${w}px: карточка не закрывает лицо Бобека (карточка с ${Math.round(m.card.y)}, подбородок ≈ ${Math.round(m.bobek.y + m.bobek.h * 0.4)})`);
        await v.page.locator('[data-welcome-have-code]').click();
        await v.page.locator('[data-welcome-code]').waitFor({ timeout: 10_000 });
        const c = await v.page.evaluate(() => ({ card: document.querySelector('.welcome-card')!.getBoundingClientRect().y, logo: document.querySelector('.splash-logo')!.getBoundingClientRect().bottom, end: document.querySelector('[data-welcome]')!.getBoundingClientRect().bottom }));
        check(c.card >= c.logo - 2 && c.end <= h + 1, `1b. ${locale} ${w}px: ввод кода не закрывает логотип и помещается в кадр`);
      }
      await v.context.close();
    }

    // 2. Гость.
    await a.page.locator('[data-welcome-guest]').click();
    await a.page.locator('[data-welcome]').waitFor({ state: 'detached', timeout: 30_000 });
    const stored = await a.page.evaluate(() => ({ key: localStorage.getItem('pg_device'), auth: JSON.parse(localStorage.getItem('pg_auth') ?? 'null') as { owner: string; token: string } | null }));
    check(stored.key?.startsWith('pgd_'), '2. «Начать»: ключ устройства сохранён (pgd_…)');
    check(stored.auth?.owner === 'device' && !!stored.auth?.token, '2. токен сохранён с владельцем «device»');
    const me = await a.page.evaluate(async (t) => (await fetch('/api/me', { headers: { authorization: `Bearer ${t}` } })).json(), stored.auth!.token);
    check(me?.id || me?.user?.id, '2. профиль гостя открывается');
    await a.page.screenshot({ path: `${OUT}/guest-first-screen.png` });

    // 2b. Знакомство гостя: шага «Напоминать о занятиях?» нет (гостю напоминания не приходят), остальные шаги на месте. До конца знакомство не проходим.
    await a.page.locator('button.btn-red').first().click({ timeout: 20_000 });
    let steps = 0;
    let sawReminder = false;
    for (let i = 0; i < 8; i++) {
      const btn = a.page.locator('[data-onboarding-action] button');
      await btn.waitFor({ timeout: 10_000 });
      steps++;
      if (/Напоминать о занятиях/.test(await a.page.locator('body').innerText())) sawReminder = true;
      if (/урок|тест/i.test(await btn.innerText())) break;
      await btn.click();
      await a.page.waitForTimeout(400);
    }
    check(steps === 5 && !sawReminder, `2b. знакомство гостя: ${steps} шагов после приветствия (язык, уровень, цель, время, карта), вопроса про напоминания нет`);

    // 3. Повторный запуск: приветствия нет.
    await a.page.reload();
    await a.page.waitForTimeout(1500);
    check((await a.page.locator('[data-welcome]').count()) === 0, '3. после перезапуска приветствия нет: вход по сохранённому ключу');
    // Токен истёк: сервер отвечает 401 — вход обновляется по ключу устройства.
    await a.page.evaluate(() => localStorage.setItem('pg_auth', JSON.stringify({ token: 'bad.token', owner: 'device', exp: Date.now() + 86_400_000 })));
    await a.page.reload();
    await a.page.waitForTimeout(2000);
    check((await a.page.locator('[data-welcome]').count()) === 0, '3. просроченный токен: вход заново по ключу, без приветствия');

    // 3b. Настройки гостя: вместо переключателя напоминаний — пояснение, предупреждение о гостевом аккаунте.
    await a.page.evaluate(async () => {
      const auth = JSON.parse(localStorage.getItem('pg_auth') ?? 'null') as { token: string };
      await fetch('/api/me/onboarding', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
        body: JSON.stringify({ uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null }),
      });
    });
    await a.page.goto(url('/settings'));
    await a.page.locator('[data-guest-no-reminders]').waitFor({ timeout: 30_000 });
    check(/Telegram/.test(await a.page.locator('[data-guest-no-reminders]').innerText()), '3b. настройки гостя: вместо переключателя напоминаний — пояснение');
    check(/гостев/i.test(await a.page.locator('main').innerText()), '3b. настройки гостя: предупреждение, что аккаунт хранится только на этом устройстве');
    check(!/Как в Telegram/.test(await a.page.locator('main').innerText()), '3b. настройки гостя: тема не «как в Telegram»');
    await a.page.screenshot({ path: `${OUT}/settings-guest.png`, fullPage: true });

    // 4. Вход по коду из Telegram.
    const tgUser = await stand.login();
    const made = await tgUser.call('POST', '/api/me/link-code');
    check(made.status === 200 && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(made.body.code), `4. игрок Telegram получил код (${made.status})`);
    const b = await newPage();
    await b.page.goto(url('/'));
    await b.page.locator('[data-welcome-have-code]').click();
    await b.page.locator('[data-welcome-code]').fill('AAAA-BBBB');
    await b.page.locator('[data-welcome-submit]').click();
    await b.page.locator('[data-welcome-error]').waitFor({ timeout: 15_000 });
    check(true, '4. неверный код: показано сообщение, приложение не упало');
    await b.page.locator('[data-welcome-code]').fill(made.body.code);
    await b.page.locator('[data-welcome-submit]').click();
    await b.page.locator('[data-welcome]').waitFor({ state: 'detached', timeout: 30_000 });
    const linked = await b.page.evaluate(() => JSON.parse(localStorage.getItem('pg_auth') ?? 'null') as { token: string } | null);
    const meLinked = await b.page.evaluate(async (t) => (await fetch('/api/me', { headers: { authorization: `Bearer ${t}` } })).json(), linked!.token);
    check((meLinked?.id ?? meLinked?.user?.id) === tgUser.user.id, '4. код принят: устройство вошло в аккаунт игрока Telegram');
    const again = await b.page.evaluate(async (code) => (await fetch('/api/auth/link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })).status, made.body.code);
    check(again === 400, '4. тот же код второй раз не работает (400)');

    // 5. Настройки и Premium у вошедшего игрока.
    await tgUser.call('POST', '/api/me/onboarding', { uiLanguage: 'ru', selfLevel: 'A0', learningGoal: 'life', dailyGoalMinutes: 10, reminderHour: null });
    await b.page.goto(url('/settings'));
    await b.page.locator('[data-link-get]').waitFor({ timeout: 30_000 });
    await b.page.locator('[data-link-get]').click();
    await b.page.locator('[data-link-code]').waitFor({ timeout: 15_000 });
    check(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(await b.page.locator('[data-link-code]').innerText()), '5. настройки: «Получить код» показывает код переноса');
    check((await b.page.locator('[data-privacy-link]').getAttribute('href'))?.startsWith('/privacy?lang='), '5. настройки: ссылка на политику конфиденциальности');
    check((await b.page.locator('[data-guest-no-reminders]').count()) === 0, '5. настройки игрока Telegram, вошедшего по коду: пояснения «вы гость» нет');
    await b.page.screenshot({ path: `${OUT}/settings-link.png`, fullPage: true });
    await b.page.goto(url('/premium'));
    await b.page.locator('[data-premium-store-note]').waitFor({ timeout: 30_000 });
    check((await b.page.locator('.btn-xp').count()) === 0, '5. Premium вне Telegram: кнопки покупки Stars нет, есть пояснение');
    check(!/Stars/i.test(await b.page.locator('main').innerText()), '5. Premium вне Telegram: слова «Stars» на экране нет');
    await b.page.screenshot({ path: `${OUT}/premium-standalone.png`, fullPage: true });

    // 5b. Жалоба на игрока (требование Google Play): друг в списке → флажок → причина → жалоба записана на сервере.
    const { db } = await import(root + '/apps/server/src/db/index.ts');
    const { playerReports } = await import(root + '/apps/server/src/db/schema.ts');
    const { eq } = await import('drizzle-orm');
    const friend = await stand.login();
    const mine = (await tgUser.call('GET', '/api/friends')).body as { referralCode: string };
    await friend.call('POST', '/api/friends', { code: mine.referralCode });
    const incoming = ((await tgUser.call('GET', '/api/friends')).body.friends as { id: string; incoming: boolean }[]).find((f) => f.incoming);
    await tgUser.call('POST', `/api/friends/${incoming!.id}/respond`, { accept: true });
    await b.page.goto(url('/social?tab=friends'));
    await b.page.locator(`[data-report-open="${friend.user.id}"]`).waitFor({ timeout: 30_000 });
    check(true, '5b. друг в списке: рядом флажок «Пожаловаться»');
    // Светлая тема (так открывается приложение в Android со светлой системой): имя в строке белое, поэтому фон строки должен остаться тёмным.
    const rowBg = await b.page.evaluate((id) => getComputedStyle(document.querySelector(`[data-report-open="${id}"]`)!.closest('.lb-row')!).backgroundImage, friend.user.id);
    check(/gradient/.test(rowBg), '5b. светлая тема: строка друга остаётся тёмной (белое имя читается)');
    await b.page.locator(`[data-report-open="${friend.user.id}"]`).click();
    await b.page.locator('[data-report-reason="name"]').waitFor({ timeout: 10_000 });
    check((await b.page.locator('[data-report-reason]').count()) === 3, '5b. диалог: три причины (имя, фото, другое)');
    await b.page.waitForTimeout(800); // диалог появляется с анимацией
    await b.page.screenshot({ path: `${OUT}/report-dialog.png` });
    await b.page.locator('[data-report-reason="name"]').click();
    await b.page.locator('[data-report-reason]').first().waitFor({ state: 'detached', timeout: 10_000 });
    const sent = await db.select().from(playerReports).where(eq(playerReports.reportedId, friend.user.id));
    check(sent.length === 1 && sent[0].reporterId === tgUser.user.id && sent[0].reason === 'name' && sent[0].status === 'OPEN', '5b. жалоба записана на сервере: кто, на кого, причина, открыта');
    check((await b.page.evaluate(() => document.documentElement.scrollWidth)) <= 390, '5b. список друзей с флажками: нет горизонтальной прокрутки на 390 px');
    await b.page.screenshot({ path: `${OUT}/friends-report.png` });

    // 6. Статические файлы приложения и страницы.
    const get = async (path: string) => b.page.evaluate(async (p) => { const r = await fetch(p); return { status: r.status, type: r.headers.get('content-type') ?? '', text: await r.text() }; }, path);
    const man = JSON.parse((await get('/manifest.webmanifest')).text) as { name: string; start_url: string; display: string; icons: { src: string; sizes: string; purpose: string }[] };
    check(man.name === 'POLSKI GO' && man.display === 'standalone' && man.start_url.includes('source='), '6. манифест: имя, standalone, адрес запуска');
    check(man.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable') && man.icons.some((i) => i.sizes === '192x192'), '6. манифест: значки 192 и 512 maskable');
    for (const icon of man.icons) {
      const r = await b.page.evaluate(async (src) => { const x = await fetch(src); return { s: x.status, t: x.headers.get('content-type') }; }, icon.src);
      check(r.s === 200 && /image\/png/.test(r.t ?? ''), `6. значок ${icon.src} отдаётся как PNG`);
    }
    const off = await get('/offline.html');
    check(off.status === 200 && /Немає інтернету/.test(off.text), '6. /offline.html есть');
    check((await get('/sw.js')).status === 200, '6. /sw.js есть');
    const priv = await get('/privacy?lang=ru');
    check(priv.status === 200 && priv.type.includes('text/html') && /Политика конфиденциальности/.test(priv.text), '6. /privacy отдаётся Worker-ом (не оболочкой приложения)');
    const terms = await get('/terms?lang=en');
    check(terms.status === 200 && terms.type.includes('text/html') && /Terms of Use/.test(terms.text) && /Reports and moderation/.test(terms.text), '6. /terms отдаётся Worker-ом: правила для имён и фото, жалобы');
    const del = await get('/delete-account?lang=en');
    check(del.status === 200 && /Delete account/.test(del.text), '6. /delete-account отдаётся');
    const links = await get('/.well-known/assetlinks.json');
    check(links.status === 200 && Array.isArray(JSON.parse(links.text)), '6. /.well-known/assetlinks.json — JSON-список');

    // 7. Удаление аккаунта забывает устройство: приветствие снова.
    await b.page.goto(url('/settings'));
    await b.page.locator('button', { hasText: /Удалить аккаунт/ }).first().click();
    await b.page.locator('.btn-red').click();
    await b.page.waitForTimeout(2500);
    await b.page.waitForLoadState();
    check((await b.page.evaluate(() => localStorage.getItem('pg_device'))) === null, '7. после удаления аккаунта ключ устройства забыт');
    await a.context.close();
    await b.context.close();
  } finally {
    await stand.stop();
  }

  // ── Часть 2: сборка (service worker) ──
  if (!existsSync(resolve(root, 'apps/web/dist/sw.js'))) {
    console.log('SKIP service worker: нет apps/web/dist/sw.js (запустите `npm run build:web`)');
  } else {
    const dist = await startStand({ ui: 'dist' });
    try {
      const c = await newPage('uk-UA');
      await c.page.goto(`${dist.base}/?standalone=1`);
      await c.page.locator('[data-welcome]').waitFor({ timeout: 30_000 });
      const reg = await c.page.evaluate(async () => {
        const r = await navigator.serviceWorker.ready;
        return { scope: r.scope, state: r.active?.state };
      });
      check(!!reg.scope && reg.state === 'activated', `7. service worker зарегистрирован и активен (${reg.scope})`);
      await c.context.setOffline(true);
      await c.page.goto(`${dist.base}/?standalone=1`).catch(() => undefined);
      check(/Немає інтернету/.test(await c.page.locator('body').innerText()), '7. без сети вместо пустого экрана — страница «Немає інтернету»');
      await c.page.screenshot({ path: `${OUT}/offline.png` });
      await c.context.setOffline(false);
      await c.page.goto(`${dist.base}/?standalone=1`);
      await c.page.locator('[data-welcome]').waitFor({ timeout: 30_000 });
      check(true, '7. сеть вернулась: приложение открывается как обычно');
      await c.context.close();
    } finally {
      await dist.stop();
    }
  }

  check(pageErrors.length === 0, `нет ошибок страницы (${pageErrors.slice(0, 3).join(' | ')})`);
  await browser.close();
  console.log(failures.length ? `\nПРОВАЛЕНО: ${failures.length}` : '\nВсе проверки пройдены');
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
