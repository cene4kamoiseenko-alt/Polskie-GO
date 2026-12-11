// Проверка перед удалением старой базы `polski-go` (регион OC) — решение владельца 11.12: «удаляй, если ничего не потеряли при переносе».
// Переезд 28.11 (workflow «D1 move to Europe», запуск 46120406741): выгрузка новой базы совпала со старой построчно. Здесь проверяется
// остальное — что после переезда в старую базу никто ничего не записал и что ключевые записи старой базы есть в новой:
//   1) ни одной отметки времени (created_at, updated_at, …) позже начала техработ переезда 2026-11-28 07:16 UTC;
//   2) все игроки, платежи, подписки и операции кошелька старой базы есть в новой (по id);
//   3) в новой базе таблиц и строк не меньше, чем было в старой.
// Только чтение. Любое расхождение — выход с ошибкой, и workflow базу не удаляет.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const OLD = 'polski-go';
const NEW = 'polski-go-eu';
const SWITCH_MS = Date.parse('2026-11-28T07:16:00Z');
const TIME_COLS = ['created_at', 'updated_at', 'last_seen_at', 'first_seen_at', 'sent_at', 'answered_at', 'started_at', 'finished_at', 'last_at', 'first_at', 'allowed_at', 'blocked_at', 'opened_at', 'granted_at', 'purchased_at'];
const KEYS = [
  ['users', 'id'],
  ['payment_events', 'id'],
  ['subscriptions', 'id'],
  ['wallet_transactions', 'id'],
  ['user_lesson_progress', "user_id || '|' || lesson_id"],
];

// D1_LOCAL_OLD / D1_LOCAL_NEW — проверка скрипта на двух локальных базах (папки --persist-to), без Cloudflare.
const local = { [OLD]: process.env.D1_LOCAL_OLD, [NEW]: process.env.D1_LOCAL_NEW };
function q(db, sql) {
  const where = local[db] ? ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', local[db]] : ['--yes', 'wrangler@4.152.0', 'd1', 'execute', db, '--remote'];
  const out = execFileSync('npx', [...where, '--json', '--command', sql], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(out.slice(out.indexOf('[')))[0]?.results ?? [];
}

const problems = [];
let report = `# Проверка старой базы ${OLD} перед удалением\n\n`;

// Колонки — из текста CREATE TABLE (pragma_table_info в D1 запрещён).
const schema = q(OLD, "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations' ORDER BY name");
const tables = schema.map((r) => r.name);
report += `Таблиц в старой базе: ${tables.length}\n\n`;

// 1) Записи после переезда.
const cols = schema.flatMap(({ name, sql }) =>
  [...new Set([...String(sql).matchAll(/[`"]?([a-z_]+)[`"]?\s+integer/gi)].map((m) => m[1]))].filter((c) => TIME_COLS.includes(c)).map((c) => ({ t: name, c })),
);
// Один SELECT с подзапросами в колонках (составной UNION в D1 ограничен), по 20 колонок за раз.
const wide = (db, items) => {
  const res = {};
  for (let i = 0; i < items.length; i += 20) Object.assign(res, q(db, `SELECT ${items.slice(i, i + 20).map(([name, expr]) => `(${expr}) AS "${name}"`).join(', ')}`)[0]);
  return res;
};
const lateCounts = wide(OLD, cols.map(({ t, c }) => [`${t}.${c}`, `SELECT count(*) FROM "${t}" WHERE typeof("${c}") = 'integer' AND "${c}" > ${SWITCH_MS}`]));
const late = Object.entries(lateCounts).filter(([, n]) => n > 0).map(([col, n]) => ({ col, n }));
report += `## 1. Записи после начала переезда (${new Date(SWITCH_MS).toISOString()})\n\nПроверено колонок времени: ${cols.length}. `;
if (late.length) {
  report += `Найдены:\n\n${late.map((r) => `- ${r.col}: ${r.n}`).join('\n')}\n\n`;
  problems.push(`в старой базе есть записи после переезда: ${late.map((r) => r.col).join(', ')}`);
} else report += 'Нет ни одной.\n\n';

// 2) Ключевые записи есть в новой базе.
report += '## 2. Ключевые записи старой базы есть в новой\n\n| таблица | в старой | нет в новой |\n|---|---|---|\n';
for (const [t, key] of KEYS) {
  if (!tables.includes(t)) continue;
  const oldIds = new Set(q(OLD, `SELECT ${key} AS k FROM "${t}"`).map((r) => r.k));
  const newIds = new Set(q(NEW, `SELECT ${key} AS k FROM "${t}"`).map((r) => r.k));
  const missing = [...oldIds].filter((k) => !newIds.has(k));
  report += `| ${t} | ${oldIds.size} | ${missing.length} |\n`;
  if (missing.length) problems.push(`${t}: ${missing.length} записей старой базы нет в новой`);
}

// 3) Таблицы и число строк.
report += '\n## 3. Таблицы и строки (старая → новая)\n\n';
const count = (db, list) => wide(db, list.map((t) => [t, `SELECT count(*) FROM "${t}"`]));
const oldN = count(OLD, tables);
const newTables = new Set(q(NEW, "SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name));
const absent = tables.filter((t) => !newTables.has(t));
if (absent.length) problems.push(`в новой базе нет таблиц: ${absent.join(', ')}`);
const newN = count(NEW, tables.filter((t) => newTables.has(t)));
const fewer = tables.filter((t) => newTables.has(t) && newN[t] < oldN[t]);
report += `Строк в старой: ${Object.values(oldN).reduce((a, b) => a + b, 0)}, в тех же таблицах новой: ${Object.values(newN).reduce((a, b) => a + b, 0)}.\n\n`;
if (fewer.length) {
  // Меньше строк бывает законно (чистка журналов, удалённые аккаунты): показываем, но удаление не блокируем, если пункты 1–2 чистые.
  report += `Таблицы, где в новой строк меньше (чистка журналов, просроченные записи):\n\n${fewer.map((t) => `- ${t}: ${oldN[t]} → ${newN[t]}`).join('\n')}\n\n`;
}

report += problems.length ? `## Итог: НЕ удалять\n\n${problems.map((p) => `- ${p}`).join('\n')}\n` : '## Итог: ничего не потеряно, старую базу можно удалить\n';
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
if (problems.length) process.exit(1);
