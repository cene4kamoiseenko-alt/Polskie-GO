/**
 * Точка входу Cloudflare Worker.
 * Статичні файли Mini App віддає Workers Static Assets; сюди потрапляють /api, /telegram, /uploads і /admin.
 * Cron кожні 15 хвилин — нагадування, розсилки, самоперевірка бота, прибирання (jobs.ts);
 * cron щохвилини (DAILY_CRON) — вопрос дня частинами (bot/daily/send.ts), окремий виклик зі своїм лімітом підзапитів.
 */
import { buildApp } from './app';
import { bindDb } from './db';
import { jobError } from './services/perf';
import { config, setEnv, type Bindings } from './env';
import { runScheduled } from './jobs';
import { runChannelTick } from './channel/tick';
import { DAILY_CRON, runDailyQuizTick } from './bot/daily/send';
import { recordDailyTick } from './bot/daily/state';

const app = buildApp();

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    setEnv(env);
    bindDb(env.DB);
    const at = new Date(controller.scheduledTime);
    // Техработы (переезд базы): напоминания, вопрос дня и очистки ждут конца работ — в копию ничего не должно дописаться.
    if (config.maintenance) return;
    // Сбой задачи целиком — в журнал ошибок видом job (services/perf.ts → jobError): админка «Скорость» и «Ошибки» его покажут.
    ctx.waitUntil(
      controller.cron === DAILY_CRON
        ? Promise.all([
            recordDailyTick(at).catch(() => undefined).then(() => runDailyQuizTick(at)).then(() => undefined).catch(jobError('daily quiz tick')),
            // Автопостинг канала (1.0, этап 4): свой тик, сбой вопроса дня его не останавливает.
            runChannelTick(at).then(() => undefined).catch(jobError('channel tick')),
          ]).then(() => undefined)
        : runScheduled(at).catch(jobError('scheduled')),
    );
  },
} satisfies ExportedHandler<Bindings>;
