/** Отчёт по разговору в чате для админки: путь новичка по людям, сценки и реплики, которые пора править. Только чтение. */
import { sql } from 'drizzle-orm';
import { db } from '../../db';
import { LESSON_MOVES, LESSON_SCENES } from './scenes';
import { FULL, LESSON_MAX } from './views';

/** Меньше ответов — рано судить о реплике. */
export const JUDGE_FROM = 20;
/** Почти все справляются с первого раза — ход ничему не учит; половина не справляется совсем — непонятен или перегружен. */
export const TOO_EASY = 0.95;
export const TOO_HARD = 0.5;

export async function lessonSummary(since: Date) {
  const from = since.getTime();
  const [people, lessons, moves, scenes] = await Promise.all([
    // Новички: до разговора в приложении не было. «Вошёл» — закончил знакомство в приложении уже после его начала.
    db.all<Record<'started' | 'asked' | 'finished' | 'entered' | 'finishedEntered', number>>(sql`
      SELECT count(*) AS started, coalesce(sum(step >= 1), 0) AS asked, coalesce(sum(done), 0) AS finished,
        coalesce(sum(entered), 0) AS entered, coalesce(sum(done AND entered), 0) AS finishedEntered
      FROM (SELECT l.telegram_id, max(l.step) AS step, max(l.phase = 'DONE') AS done, max(u.onboarded_at IS NOT NULL) AS entered
        FROM bot_lessons l LEFT JOIN users u ON u.telegram_id = l.telegram_id
        WHERE l.started_at >= ${from} AND (u.onboarded_at IS NULL OR u.onboarded_at >= l.started_at)
        GROUP BY l.telegram_id)`),
    db.all<{ n: number; done: number; score: number | null; perfect: number }>(sql`
      SELECT count(*) AS n, coalesce(sum(phase = 'DONE'), 0) AS done, avg(CASE WHEN phase = 'DONE' THEN score END) AS score,
        coalesce(sum(phase = 'DONE' AND score = ${LESSON_MAX}), 0) AS perfect FROM bot_lessons WHERE started_at >= ${from}`),
    db.all<{ q: string; n: number; first: number; failed: number }>(sql`
      SELECT json_extract(a.value, '$.q') AS q, count(*) AS n, sum(json_extract(a.value, '$.pts') = ${FULL}) AS first, sum(json_extract(a.value, '$.pts') = 0) AS failed
      FROM bot_lessons l, json_each(l.answers) a WHERE l.started_at >= ${from} GROUP BY 1`),
    db.all<{ scene: string; n: number; done: number }>(sql`
      SELECT scene, count(*) AS n, coalesce(sum(phase = 'DONE'), 0) AS done FROM bot_lessons WHERE started_at >= ${from} GROUP BY scene`),
  ]);
  const byId = new Map(moves.map((r) => [r.q, r]));
  const judged = LESSON_MOVES.flatMap((m) => {
    const r = byId.get(m.id);
    if (!r || r.n < JUDGE_FROM) return [];
    const first = r.first / r.n;
    const failed = r.failed / r.n;
    return first >= TOO_EASY || failed >= TOO_HARD ? [{ id: m.id, task: m.task.ru, n: r.n, first, failed, verdict: first >= TOO_EASY ? ('easy' as const) : ('hard' as const) }] : [];
  });
  return {
    people: people[0],
    lessons: { started: lessons[0].n, finished: lessons[0].done, avgScore: lessons[0].score, perfect: lessons[0].perfect, max: LESSON_MAX },
    scenes: LESSON_SCENES.map((s) => {
      const r = scenes.find((x) => x.scene === s.id);
      return { id: s.id, title: s.title.ru, level: s.level, started: r?.n ?? 0, finished: r?.done ?? 0 };
    }),
    moves: judged,
  };
}
export type LessonSummary = Awaited<ReturnType<typeof lessonSummary>>;
