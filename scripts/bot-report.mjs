// Отчёт по боту на боевой базе (2026-12-11, просьба владельца «реши, почему блокируют бота; проанализируй ошибки»).
// Только чтение (SELECT) и только сводные числа: без имён, ников и Telegram id; длинные числа в текстах ошибок скрываются.
// Запуск — workflow «Bot report» (секреты environment production-backup); локально: CLOUDFLARE_API_TOKEN=… node scripts/bot-report.mjs
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const DB = process.env.D1_NAME || 'polski-go-eu';
const DAY = 86_400_000;

// Сообщения, которые бот пишет сам (без просьбы человека).
const MSGS = `
  SELECT telegram_id AS tg, sent_at AS at, 'вопрос дня' AS kind FROM daily_quiz_sends WHERE sent_at IS NOT NULL
  UNION ALL SELECT telegram_id, sent_at, 'карточка ' || kind FROM engage_sends WHERE sent_at IS NOT NULL
  UNION ALL SELECT u.telegram_id, n.sent_at, CASE n.kind WHEN 'quiz_invite' THEN 'приглашение к быстрому вопросу' ELSE 'напоминание ' || coalesce(n.template, n.kind) END
    FROM notification_log n JOIN users u ON u.id = n.user_id WHERE n.sent_at IS NOT NULL AND u.telegram_id IS NOT NULL`;
const HAS_APP = `EXISTS (SELECT 1 FROM users u WHERE u.telegram_id = c.telegram_id)`;
const HAS_LESSON = `EXISTS (SELECT 1 FROM users u JOIN user_lesson_progress p ON p.user_id = u.id WHERE u.telegram_id = c.telegram_id)`;
const WEEK = (col) => `strftime('%Y-%m-%d', ${col} / 1000, 'unixepoch', 'weekday 1', '-7 days')`;

export const QUERIES = [
  ['Общая картина', `SELECT
    (SELECT count(*) FROM bot_contacts) AS "писали боту",
    (SELECT count(*) FROM bot_contacts WHERE blocked_at IS NOT NULL) AS "заблокировали сейчас",
    (SELECT count(*) FROM bot_contacts c WHERE ${HAS_APP}) AS "из них открыли приложение",
    (SELECT count(*) FROM bot_contacts c WHERE ${HAS_LESSON}) AS "из них прошли урок",
    (SELECT count(*) FROM users) AS "аккаунтов в приложении",
    (SELECT count(*) FROM users WHERE telegram_id IS NULL OR telegram_id <= 0) AS "из них гости",
    (SELECT count(*) FROM bot_blocks) AS "записей в журнале блокировок"`],
  ['Новые люди в боте по неделям (понедельник недели)', `SELECT ${WEEK('first_seen_at')} AS "неделя", count(*) AS "пришли",
    sum(blocked_at IS NOT NULL) AS "заблокировали", sum(${HAS_APP}) AS "открыли приложение", sum(${HAS_LESSON}) AS "прошли урок"
    FROM bot_contacts c GROUP BY 1 ORDER BY 1`],
  ['Через сколько после первого сообщения блокируют', `SELECT CASE
      WHEN blocked_at - first_seen_at < 3600000 THEN '1) меньше часа'
      WHEN blocked_at - first_seen_at < ${DAY} THEN '2) в первые сутки'
      WHEN blocked_at - first_seen_at < ${3 * DAY} THEN '3) 1–3 дня'
      WHEN blocked_at - first_seen_at < ${7 * DAY} THEN '4) 3–7 дней'
      WHEN blocked_at - first_seen_at < ${30 * DAY} THEN '5) 1–4 недели'
      ELSE '6) больше месяца' END AS "когда", count(*) AS "людей"
    FROM bot_contacts WHERE blocked_at IS NOT NULL GROUP BY 1 ORDER BY 1`],
  ['Кто блокирует: были ли в приложении', `SELECT CASE WHEN ${HAS_LESSON} THEN 'прошли урок' WHEN ${HAS_APP} THEN 'открыли приложение, урок не прошли'
      ELSE 'приложение не открывали' END AS "кто", count(*) AS "заблокировали",
    (SELECT count(*) FROM bot_contacts c2 WHERE CASE WHEN EXISTS (SELECT 1 FROM users u JOIN user_lesson_progress p ON p.user_id = u.id WHERE u.telegram_id = c2.telegram_id) THEN 'прошли урок'
      WHEN EXISTS (SELECT 1 FROM users u WHERE u.telegram_id = c2.telegram_id) THEN 'открыли приложение, урок не прошли' ELSE 'приложение не открывали' END
      = CASE WHEN ${HAS_LESSON} THEN 'прошли урок' WHEN ${HAS_APP} THEN 'открыли приложение, урок не прошли' ELSE 'приложение не открывали' END) AS "всего в группе"
    FROM bot_contacts c WHERE blocked_at IS NOT NULL GROUP BY 1 ORDER BY 2 DESC`],
  ['Последнее сообщение бота перед блокировкой', `WITH m AS (${MSGS}), b AS (
      SELECT c.telegram_id, c.blocked_at,
        (SELECT kind FROM m WHERE m.tg = c.telegram_id AND m.at <= c.blocked_at ORDER BY m.at DESC LIMIT 1) AS kind,
        (SELECT max(at) FROM m WHERE m.tg = c.telegram_id AND m.at <= c.blocked_at) AS last_at
      FROM bot_contacts c WHERE c.blocked_at IS NOT NULL)
    SELECT coalesce(kind, 'бот сам не писал') AS "что пришло последним", count(*) AS "заблокировали",
      sum(blocked_at - last_at < 3600000) AS "в течение часа", sum(blocked_at - last_at < ${DAY}) AS "в течение суток"
    FROM b GROUP BY 1 ORDER BY 2 DESC`],
  ['Сколько сообщений бота пришло за 7 дней до блокировки', `WITH m AS (${MSGS})
    SELECT n AS "сообщений за 7 дней", count(*) AS "заблокировали" FROM (
      SELECT (SELECT count(*) FROM m WHERE m.tg = c.telegram_id AND m.at BETWEEN c.blocked_at - ${7 * DAY} AND c.blocked_at) AS n
      FROM bot_contacts c WHERE c.blocked_at IS NOT NULL) GROUP BY n ORDER BY n`],
  ['Отвечали ли заблокировавшие на вопросы бота', `SELECT CASE WHEN a > 0 THEN 'отвечали хотя бы раз' ELSE 'ни разу не ответили' END AS "заблокировавшие", count(*) AS "людей" FROM (
      SELECT (SELECT count(*) FROM bot_quiz_rounds r WHERE r.telegram_id = c.telegram_id AND r.answered_at IS NOT NULL) AS a
      FROM bot_contacts c WHERE c.blocked_at IS NOT NULL) GROUP BY 1`],
  ['Сообщения бота по неделям (сам писал)', `WITH m AS (${MSGS})
    SELECT ${WEEK('at')} AS "неделя", count(*) AS "сообщений", count(DISTINCT tg) AS "получателей",
      round(count(*) * 1.0 / count(DISTINCT tg), 1) AS "на человека",
      (SELECT count(*) FROM bot_contacts c WHERE ${WEEK('c.blocked_at')} = ${WEEK('m.at')}) AS "блокировок за неделю"
    FROM m GROUP BY 1 ORDER BY 1 DESC LIMIT 10`],
  ['Вопрос дня по неделям', `SELECT strftime('%Y-%m-%d', day, 'weekday 1', '-7 days') AS "неделя", count(*) AS "строк", sum(status = 'SENT') AS "доставлено",
      sum(answered_at IS NOT NULL) AS "ответили", round(100.0 * sum(answered_at IS NOT NULL) / max(1, sum(status = 'SENT'))) AS "% ответов",
      sum(correct = 1) AS "верно", sum(status = 'BLOCKED') AS "бот заблокирован", sum(status = 'NO_CHAT') AS "нет чата", sum(status = 'FAILED') AS "сбой"
    FROM daily_quiz_sends GROUP BY 1 ORDER BY 1 DESC LIMIT 8`],
  ['Вопрос дня по уровням (30 дней)', `SELECT level AS "уровень", sum(status = 'SENT') AS "доставлено", sum(answered_at IS NOT NULL) AS "ответили",
      round(100.0 * sum(answered_at IS NOT NULL) / max(1, sum(status = 'SENT'))) AS "% ответов",
      round(100.0 * sum(correct = 1) / max(1, sum(answered_at IS NOT NULL))) AS "% верных"
    FROM daily_quiz_sends WHERE day >= date('now', '-30 day') GROUP BY 1 ORDER BY 1`],
  ['Самые трудные вопросы дня (30 дней, от 5 ответов)', `SELECT question_id AS "вопрос", level AS "уровень", count(*) AS "ответов", round(100.0 * sum(correct = 1) / count(*)) AS "% верных"
    FROM daily_quiz_sends WHERE answered_at IS NOT NULL AND day >= date('now', '-30 day') GROUP BY 1, 2 HAVING count(*) >= 5 ORDER BY 4 LIMIT 10`],
  ['Быстрые вопросы (/quiz) по источнику', `SELECT source AS "источник", count(*) AS "отправлено", sum(answered_at IS NOT NULL) AS "ответили",
      round(100.0 * sum(answered_at IS NOT NULL) / count(*)) AS "% ответов", round(100.0 * sum(correct = 1) / max(1, sum(answered_at IS NOT NULL))) AS "% верных"
    FROM bot_quiz_rounds WHERE sent_at > (strftime('%s', 'now') - 30 * 86400) * 1000 GROUP BY 1 ORDER BY 2 DESC`],
  ['Карточки бота', `SELECT kind AS "карточка", coalesce(variant, '—') AS "вариант", sum(status = 'SENT') AS "доставлено", sum(opened_at IS NOT NULL) AS "открыли",
      round(100.0 * sum(opened_at IS NOT NULL) / max(1, sum(status = 'SENT'))) AS "% открыли", sum(status = 'BLOCKED') AS "бот заблокирован"
    FROM engage_sends GROUP BY 1, 2 ORDER BY 3 DESC`],
  ['Напоминания и приглашения (30 дней)', `SELECT n.kind AS "вид", coalesce(n.template, '—') AS "шаблон", n.status AS "статус", count(*) AS "сообщений",
      sum(EXISTS (SELECT 1 FROM daily_activity a WHERE a.user_id = n.user_id AND a.day = n.day)) AS "занимались в тот же день"
    FROM notification_log n WHERE n.created_at > (strftime('%s', 'now') - 30 * 86400) * 1000 GROUP BY 1, 2, 3 ORDER BY 4 DESC`],
  ['Ошибки доставки сообщений бота', `SELECT src AS "откуда", e AS "ошибка", count(*) AS "раз" FROM (
      SELECT 'вопрос дня' AS src, substr(error, 1, 110) AS e FROM daily_quiz_sends WHERE error IS NOT NULL
      UNION ALL SELECT 'карточка', substr(error, 1, 110) FROM engage_sends WHERE error IS NOT NULL
      UNION ALL SELECT n.kind, substr(n.error, 1, 110) FROM notification_log n WHERE n.error IS NOT NULL AND n.status <> 'SKIPPED')
    GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20`],
  ['Журнал ошибок за 14 дней', `SELECT kind AS "вид", substr(message, 1, 140) AS "ошибка", coalesce(substr(path, 1, 50), '') AS "где", sum(count) AS "раз",
      min(day) AS "впервые", max(day) AS "последний раз", count(DISTINCT release) AS "версий"
    FROM error_log WHERE day >= date('now', '-14 day') GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 40`],
  ['Откуда пришли (метка /start)', `SELECT CASE WHEN start_param IS NULL OR start_param = '' THEN '(без метки)' WHEN start_param LIKE 'ref%' THEN 'ref… (приглашение друга)'
      ELSE substr(start_param, 1, 24) END AS "метка", count(*) AS "пришли", sum(blocked_at IS NOT NULL) AS "заблокировали", sum(${HAS_APP}) AS "открыли приложение"
    FROM bot_contacts c GROUP BY 1 ORDER BY 2 DESC LIMIT 15`],
  ['Язык Telegram', `SELECT coalesce(language_code, '?') AS "язык", count(*) AS "людей", sum(blocked_at IS NOT NULL) AS "заблокировали"
    FROM bot_contacts GROUP BY 1 ORDER BY 2 DESC LIMIT 10`],
  ['Последняя команда человека', `SELECT coalesce(last_command, '(нет)') AS "команда", count(*) AS "людей", sum(blocked_at IS NOT NULL) AS "заблокировали"
    FROM bot_contacts GROUP BY 1 ORDER BY 2 DESC LIMIT 15`],
  ['Отказались от карточек и вопросов дня', `SELECT
      (SELECT count(*) FROM engage_people WHERE opted_out_at IS NOT NULL) AS "выключили карточки",
      (SELECT count(*) FROM bot_quiz_players WHERE push_enabled = 0) AS "выключили быстрые вопросы",
      (SELECT count(*) FROM user_settings WHERE notifications_enabled = 0) AS "напоминания выключены (не выбрали час или выключили)",
      (SELECT count(*) FROM daily_quiz_people WHERE ignored >= 3) AS "вопрос дня на паузе (3 пропуска)"`],
  ['Приложение: игроки по неделям регистрации', `SELECT ${WEEK('u.created_at')} AS "неделя", count(*) AS "новых",
      sum(d >= 1) AS "занимались", sum(d >= 2) AS "вернулись (2+ дня)", sum(d >= 7) AS "7+ дней"
    FROM (SELECT u.created_at, (SELECT count(DISTINCT day) FROM daily_activity a WHERE a.user_id = u.id) AS d FROM users u) u GROUP BY 1 ORDER BY 1 DESC LIMIT 10`],
  ['Приложение: занимались по дням (21 день)', `SELECT day AS "день", count(DISTINCT user_id) AS "игроков", sum(lessons) AS "уроков"
    FROM daily_activity WHERE day >= date('now', '-21 day') GROUP BY 1 ORDER BY 1 DESC`],
  ['Разговор в чате: новички по неделям', `SELECT ${WEEK('t')} AS "неделя", count(*) AS "выбрали уровень", sum(step >= 1) AS "начали разговор", sum(done) AS "закончили",
      sum(done AND entered) AS "закончили и вошли в приложение", sum(blocked) AS "заблокировали"
    FROM (SELECT min(l.started_at) AS t, max(l.step) AS step, max(l.phase = 'DONE') AS done, max(u.onboarded_at IS NOT NULL) AS entered,
        max(c.blocked_at IS NOT NULL) AS blocked
      FROM bot_lessons l LEFT JOIN users u ON u.telegram_id = l.telegram_id LEFT JOIN bot_contacts c ON c.telegram_id = l.telegram_id
      WHERE u.onboarded_at IS NULL OR u.onboarded_at >= l.started_at GROUP BY l.telegram_id) GROUP BY 1 ORDER BY 1 DESC LIMIT 10`],
  ['Разговор в чате: на чём останавливаются', `SELECT scene AS "сценка", count(*) AS "начали", sum(step = 0) AS "только вступление", sum(step BETWEEN 1 AND 4) AS "бросили на середине",
      sum(phase = 'DONE') AS "закончили", round(avg(CASE WHEN phase = 'DONE' THEN score END), 1) AS "очков из 15" FROM bot_lessons GROUP BY 1 ORDER BY 2 DESC`],
  ['Разговор в чате: как справляются с репликами', `SELECT json_extract(a.value, '$.q') AS "реплика", count(*) AS "ответов", round(100.0 * sum(json_extract(a.value, '$.pts') = 3) / count(*)) AS "с первого раза %", round(100.0 * sum(json_extract(a.value, '$.pts') = 0) / count(*)) AS "не вышло %"
    FROM bot_lessons l, json_each(l.answers) a GROUP BY 1 ORDER BY 3 DESC`],
  ['Первый урок', `SELECT
      (SELECT count(DISTINCT user_id) FROM learning_sessions) AS "начинали урок",
      (SELECT count(DISTINCT user_id) FROM learning_sessions WHERE finished_at IS NOT NULL) AS "закончили хотя бы один",
      (SELECT count(*) FROM learning_sessions WHERE finished_at IS NULL AND started_at < (strftime('%s', 'now') - 86400) * 1000) AS "брошенных сессий"`],
];

/** Скрыть длинные числа (id, номера чатов) и не выводить переносы строк в таблице. */
const clean = (v) => (v === null || v === undefined ? '' : String(v).replace(/\d{6,}/g, '…').replace(/[\r\n|]+/g, ' '));

function table(rows) {
  if (!rows.length) return '_нет данных_\n';
  const cols = Object.keys(rows[0]);
  return [`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${cols.map((c) => clean(r[c])).join(' | ')} |`)].join('\n') + '\n';
}

function run(sql) {
  if (!/^\s*(SELECT|WITH)\b/i.test(sql)) throw new Error('bot-report: только SELECT');
  // D1_PERSIST — проверка запросов на локальной базе (wrangler d1 … --local --persist-to <папка>).
  const where = process.env.D1_PERSIST ? ['--local', '--persist-to', process.env.D1_PERSIST] : ['--remote'];
  const bin = process.env.D1_PERSIST ? ['wrangler'] : ['--yes', 'wrangler@4.152.0'];
  const out = execFileSync('npx', [...bin, 'd1', 'execute', process.env.D1_PERSIST ? 'DB' : DB, ...where, '--json', '--command', sql.replace(/\s+/g, ' ')], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const res = JSON.parse(out.slice(out.indexOf('[')));
  return res[0]?.results ?? [];
}

if (process.argv[1]?.endsWith('bot-report.mjs')) {
  let md = `# Отчёт по боту — ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, база ${DB}\n\n`;
  let failed = 0;
  for (const [title, sql] of QUERIES) {
    try {
      md += `## ${title}\n\n${table(run(sql))}\n`;
    } catch (e) {
      failed++;
      md += `## ${title}\n\n_ошибка запроса: ${clean((e.stderr || e.message || '').toString().split('\n').find((l) => /error/i.test(l)) ?? e.message).slice(0, 300)}_\n\n`;
    }
  }
  console.log('BOT-REPORT-BEGIN');
  console.log(md);
  console.log('BOT-REPORT-END');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  if (failed === QUERIES.length) process.exit(1);
}
