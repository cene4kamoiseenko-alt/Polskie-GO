/**
 * Постеры «Мой год» (docs/RECAP_RU.md): образ года в костюме Бобека на листке отрывного календаря. Надписи только по-польски,
 * поэтому один набор на все языки: подпись на языке игрока приходит вместе с картинкой (services/recap.ts → recapCaption).
 *
 *   node --import tsx scripts/build-recap-posters.ts [год]
 *   node scripts/validate-assets.mjs --write-versions
 *
 * Результат — apps/web/public/bot/recap/<год>/<образ>-card.jpg (1080×1350, сообщение другу) и -story.jpg (1080×1920, история).
 * У истории важное лежит вне верхних 13 % и нижних 17 %: там Telegram рисует имя автора и поле ответа.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { RECAP_STYLES, RECAP_YEARS, recapPoster, type RecapStyle } from '@polski-go/shared';
import { chromiumPath } from './lib/stand';

const root = process.cwd();
const require = createRequire(root + '/package.json');
const year = Number(process.argv[2] ?? RECAP_YEARS[RECAP_YEARS.length - 1]);
const A = `${root}/apps/web/src/assets`;
const data = (file: string, mime: string) => `data:${mime};base64,${readFileSync(`${A}/${file}`).toString('base64')}`;
const webp = (file: string) => data(`${file}.webp`, 'image/webp');
const font = (n: string) => `@font-face{font-family:Nunito;font-weight:200 1000;src:url(${data(`fonts/nunito-${n}-wght-normal.woff2`, 'font/woff2')});${n === 'latin-ext' ? 'unicode-range:U+0100-02BA' : ''}}`;
const ART: Record<RecapStyle, string> = { obiezyswiat: 'costumes/tourist', husarz: 'costumes/hussar', sowa: 'costumes/astronomer', ptaszek: 'costumes/barista@1024', lowca: 'costumes/detective', wirtuoz: 'costumes/pianist', bobr: 'beaver/laptop', smialek: 'costumes/skater' };

const css = `${font('latin')}${font('latin-ext')}
*{box-sizing:border-box;margin:0}
body{position:relative;width:1080px;overflow:hidden;background:#0a1735;font-family:Nunito;color:#1f2f47;text-align:center}
.wall{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 30%}
.shade{position:absolute;inset:0;background:linear-gradient(#0a173533,#0a173500 30%,#0a1735b3 88%,#0a1735)}
.cal{position:absolute;left:110px;right:110px}
.bind{position:relative;z-index:2;height:54px;border-radius:18px 18px 6px 6px;background:linear-gradient(#e0334b,#a90f26);box-shadow:0 8px 18px #0a173580;display:flex;justify-content:space-between;padding:14px 60px}
.bind i{width:26px;height:26px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#b9b9c4 60%,#6c6c7a)}
.sheet{position:relative;margin:0 14px;padding:0 46px 40px;border-radius:0 0 16px 16px;background:#fffaf0;box-shadow:0 12px 0 #f3e9d5,0 14px 0 #d8c9a8,0 24px 0 #ece0c8,0 26px 0 #cdbd99,0 60px 90px -20px #050d2acc}
.perf{height:26px;margin:0 -46px;background:radial-gradient(circle at 15px 9px,#cbb98f 4.6px,transparent 5.6px) 0 0/29px 26px}
.head{display:flex;justify-content:space-between;align-items:baseline;padding:6px 0 14px;border-bottom:6px solid #c4162f;color:#c4162f;font-size:42px;font-weight:900}
.head b{font-weight:1000}
.pic{position:relative;display:flex;align-items:flex-end;justify-content:center;margin-top:30px;border-radius:36px;overflow:hidden;background:radial-gradient(circle at 50% 46%,#5a86e6,#24439a 50%,#11235a);box-shadow:inset 0 0 0 14px #ffd98a}
.pic img{display:block;margin-bottom:14px;filter:drop-shadow(0 16px 20px #050d2a80)}
h1{margin-top:28px;color:#c4162f;font-weight:1000;line-height:.95;letter-spacing:-.035em;white-space:nowrap}
.foot{margin-top:16px;font-size:40px;font-weight:850}
.brand{position:absolute;left:0;right:0;color:#fff;font-weight:950;letter-spacing:-.01em}
.brand small{display:block;font-weight:800;color:#dbe7ff}`;

async function main() {
  const { chromium } = require('playwright') as typeof import('playwright');
  const browser = await chromium.launch({ headless: true, executablePath: chromiumPath(chromium), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const wall = webp('winter/krakow');
  try {
    for (const style of Object.keys(RECAP_STYLES) as RecapStyle[]) {
      const art = webp(ART[style]);
      const name = RECAP_STYLES[style].pl;
      for (const kind of ['card', 'story'] as const) {
        const story = kind === 'story';
        const height = story ? 1920 : 1350;
        await page.setViewportSize({ width: 1080, height });
        await page.setContent(`<!doctype html><html lang="pl"><style>${css}body{height:${height}px}</style><body>
          <img class="wall" src="${wall}"><div class="shade"></div>
          <div class="cal" style="top:${story ? 262 : 62}px">
            <div class="bind"><i></i><i></i></div>
            <div class="sheet"><div class="perf"></div>
              <div class="head"><span>Mój rok z polskim</span><b>${year}</b></div>
              <div class="pic" style="height:${story ? 710 : 660}px"><img src="${art}" style="height:${story ? 664 : 620}px"></div>
              <h1 style="font-size:104px">${name}</h1>
              <p class="foot">Uczę się polskiego z Bobkiem</p>
            </div>
          </div>
          <div class="brand" style="${story ? 'top:1462px;font-size:62px' : 'bottom:26px;font-size:50px'}">POLSKI GO<small style="font-size:${story ? 40 : 34}px">@Polski_Go_Bot</small></div>
        </body></html>`);
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all([...document.images].map((i) => i.decode()));
          // Длинное имя («Pracowity jak bóbr») ужимается до ширины листка.
          const h = document.querySelector('h1')!;
          const room = h.parentElement!.clientWidth - 92;
          const r = document.createRange();
          r.selectNodeContents(h);
          const w = r.getBoundingClientRect().width;
          if (w > room) h.style.fontSize = `${Math.floor(104 * (room / w))}px`;
        });
        const file = `${root}/apps/web/public/bot/${recapPoster(year, style, kind)}`;
        mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
        writeFileSync(file, await page.screenshot({ type: 'jpeg', quality: 84 }));
        console.log(file.slice(root.length + 1));
      }
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
