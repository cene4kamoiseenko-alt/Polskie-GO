/**
 * Лишние плашки на всём содержании (жалоба игрока 2026-12, урок waw-2-uprzejmosc: «Большое спасибо» из плашек «Dziękuję», «bardzo», «proszę»;
 * игрок собрал все три и получил «Неверно» без объяснения). Теперь:
 *  • до ответа задание с лишними плашками предупреждает «нужны не все слова» (признак `spare` у задания и у шага миссии);
 *  • после ответа, в котором есть лишние плашки, игрок узнаёт, какие именно (`extraWords` в уроке, `why` в миссии).
 * Проверяется на каждом задании уроков из базы (сборка, перевод и диктант из плашек) и на каждом шаге «build» миссий.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { checkAnswer, normalize, orderVariants, sentenceTiles, tileWords, toPublicItem, seededRandom, type ExerciseItem, type OrderData, type TextData } from '@polski-go/shared';
import { MISSIONS } from '../src/content/missions';
import { acceptedPhrases, bankTokens, buildExtras, buildWhy, publicStep, tokensOf } from '../src/services/missions';
import { disposeEnv, getEnv, lessonId, login, sessionItems, veteran } from './helpers';

afterAll(disposeEnv);

const bag = (parts: readonly string[]) => normalize(parts.join(' ')).split(' ').filter(Boolean).sort().join(' ');

/** Плашки без одной копии каждой плашки `used` (сравнение без регистра): что остаётся сверх ответа. */
function without(tiles: readonly string[], used: readonly string[]): string[] | null {
  const rest = tiles.slice();
  for (const u of used) {
    const at = rest.findIndex((x) => normalize(x) === normalize(u));
    if (at < 0) return null;
    rest.splice(at, 1);
  }
  return rest;
}

/** Ответ без названных лишних плашек: убирается именно названная плашка (как написана), последняя такая — сервер называет лишними поздние повторы. */
function dropExtras(given: readonly string[], extras: readonly string[]): string[] {
  const rest = given.slice();
  for (const e of extras) {
    const at = rest.lastIndexOf(e);
    expect(at, `«${e}» нет в ответе`).toBeGreaterThan(-1);
    rest.splice(at, 1);
  }
  return rest;
}

type Row = { id: string; type: ExerciseItem['type']; skill: string; data: string; slug: string };
async function tileItems(): Promise<(ExerciseItem & { slug: string })[]> {
  const { env } = await getEnv();
  const rows = (await env.DB.prepare(
    `select e.id, e.type, e.skill, e.data, l.slug from exercises e join lessons l on l.id = e.lesson_id where e.type in ('BUILD_SENTENCE','WORD_ORDER','SENTENCE_TRANSLATION','DICTATION')`,
  ).all()).results as Row[];
  return rows.map((r) => ({ key: r.id, exerciseId: r.id, type: r.type, skill: r.skill, data: JSON.parse(r.data), slug: r.slug }));
}

describe('уроки: лишние плашки', () => {
  it('случай из жалобы: «Dziękuję bardzo proszę» — неверно, но игрок узнаёт, что лишнее «proszę», а задание заранее предупреждает', async () => {
    const items = await tileItems();
    const thanks = items.find((i) => i.slug === 'waw-2-uprzejmosc' && i.type === 'BUILD_SENTENCE' && (i.data as OrderData).answer.join(' ') === 'Dziękuję bardzo')!;
    expect(thanks).toBeDefined();
    expect((toPublicItem(thanks, seededRandom(1)).data as { spare?: boolean }).spare).toBe(true);
    const r = checkAnswer(thanks, { tokens: ['Dziękuję', 'bardzo', 'proszę'] });
    expect(r).toMatchObject({ correct: false, extraWords: ['proszę'], correctAnswer: 'Dziękuję bardzo' });
  });

  it('каждое задание из плашек: признак лишних плашек верен; ответ «верный + все лишние» называет лишние, и без них ответ верен', async () => {
    const items = await tileItems();
    let withSpare = 0;
    for (const item of items) {
      const order = item.type === 'BUILD_SENTENCE' || item.type === 'WORD_ORDER';
      const tiles = order ? (item.data as OrderData).tokens : sentenceTiles(item.data as TextData);
      const answer = order ? (item.data as OrderData).answer : tileWords((item.data as TextData).accepted[0]);
      const accepted = order
        ? [answer, ...((item.data as OrderData).alternatives ?? []), ...orderVariants(answer).map((v) => [v])]
        : (item.data as TextData).accepted.map((a) => [a]);
      const label = `${item.slug} ${item.type} «${answer.join(' ')}» из ${tiles.join(' · ')}`;
      const spares = without(tiles, answer);
      expect(spares, `${label}: ответ не собрать из плашек`).not.toBeNull();
      const allUsed = accepted.some((a) => bag(a) === bag(tiles));
      const pub = toPublicItem(item, seededRandom(7)).data as { spare?: boolean };
      expect(!!pub.spare, `${label}: признак «есть лишние плашки»`).toBe(spares!.length > 0 && !allUsed);
      if (!pub.spare) continue;
      withSpare++;
      const given = [...answer, ...spares!];
      const r = order ? checkAnswer(item, { tokens: given }) : checkAnswer(item, { text: given.join(' ') });
      expect(r.correct, label).toBe(false);
      expect(r.extraWords, `${label}: лишние не названы`).toBeDefined();
      const rest = dropExtras(given, r.extraWords!);
      const again = order ? checkAnswer(item, { tokens: rest }) : checkAnswer(item, { text: rest.join(' ') });
      expect(again.correct, `${label}: без «${r.extraWords!.join(', ')}» ответ всё ещё неверен`).toBe(true);
    }
    expect(withSpare).toBeGreaterThan(100);
  });

  it('через API: задание приходит с признаком, а ответ со всеми плашками — с лишними словами', async () => {
    const { call } = await veteran();
    const s = await call('POST', '/api/sessions', { lessonId: await lessonId('waw-1-czesc') });
    expect(s.status).toBe(200);
    const full = await sessionItems(s.body.sessionId);
    // Перевод и диктант из плашек всегда с лишними плашками (sentenceTiles.ts); у сборки — если автор дал приманку.
    const tilesOf = (i: ExerciseItem) =>
      i.type === 'BUILD_SENTENCE' || i.type === 'WORD_ORDER'
        ? { order: true, tiles: (i.data as OrderData).tokens, answer: (i.data as OrderData).answer }
        : i.type === 'SENTENCE_TRANSLATION' || i.type === 'DICTATION'
          ? { order: false, tiles: sentenceTiles(i.data as TextData), answer: tileWords((i.data as TextData).accepted[0]) }
          : null;
    const item = full.find((i) => {
      const t = tilesOf(i);
      return t && without(t.tiles, t.answer)!.length > 0;
    });
    expect(item, 'в занятии есть задание из плашек с лишними плашками').toBeDefined();
    const { order, tiles, answer } = tilesOf(item!)!;
    const pub = (s.body.items as { key: string; data: { spare?: boolean; answer?: unknown; accepted?: unknown } }[]).find((x) => x.key === item!.key)!;
    expect(pub.data.spare).toBe(true);
    expect(pub.data.answer ?? pub.data.accepted).toBeUndefined();
    const r = await call('POST', `/api/sessions/${s.body.sessionId}/answer`, { key: item!.key, answer: order ? { tokens: tiles.slice() } : { text: tiles.join(' ') } });
    expect(r.status).toBe(200);
    expect(r.body.correct).toBe(false);
    expect(r.body.extraWords).toEqual(without(tiles, answer));
    expect(r.body.diagnosis).toBeUndefined();
  });
});

describe('миссии: лишние плашки в шагах «build»', () => {
  const builds = MISSIONS.flatMap((m) => m.steps.filter((s) => s.kind === 'build').map((s) => ({ m, key: `${m.slug}:${s.id}`, step: s })));

  it('каждый шаг: признак лишних плашек верен; «верная фраза + все лишние» называет лишние, и без них фраза верна', () => {
    let withSpare = 0;
    for (const { m, key, step } of builds) {
      const bank = bankTokens(step);
      const answer = tokensOf(step.answer!);
      const spares = bank.slice(answer.length);
      const allUsed = acceptedPhrases(step).some((p) => bag(tokensOf(p)) === bag(bank));
      const pub = publicStep(m, step, 'seed') as { spare?: boolean };
      expect(!!pub.spare, `${key}: признак «есть лишние плашки»`).toBe(spares.length > 0 && !allUsed);
      if (!pub.spare) continue;
      withSpare++;
      const text = [...answer, ...spares].join(' ');
      const extras = buildExtras(step, text);
      expect(extras, `${key}: лишние в «${text}» не названы`).not.toBeNull();
      const rest = dropExtras([...answer, ...spares], extras!);
      expect(acceptedPhrases(step).map((p) => normalize(tokensOf(p).join(' '))), `${key}: без лишних фраза неверна`).toContain(normalize(rest.join(' ')));
      const why = buildWhy(step, text);
      for (const e of extras!) expect(why.ru, key).toContain(`«${e}»`);
    }
    expect(withSpare).toBeGreaterThan(80);
  });

  it('через API (Żabka): шаг с приманками помечен; «…woda hot dog» — лишние «woda» и «hot dog» целыми плашками', async () => {
    const m = MISSIONS.find((x) => x.slug === 'zabka-first-order')!;
    const idx = m.steps.findIndex((s) => s.kind === 'build' && s.answer === 'Poproszę hot doga i wodę.');
    const { call } = await login();
    const start = await call('POST', `/api/missions/${m.slug}/start`);
    expect(start.body.mission.steps[idx].spare).toBe(true);
    const runId = start.body.runId as string;
    for (let i = 0; i < idx; i++) {
      const s = m.steps[i];
      const answer = s.kind === 'build' ? { text: s.answer } : { option: s.options!.findIndex((o) => o.ok) };
      expect((await call('POST', `/api/missions/runs/${runId}/answer`, { step: i, ...answer })).body.correct).toBe(true);
    }
    const r = await call('POST', `/api/missions/runs/${runId}/answer`, { step: idx, text: 'Poproszę hot doga i wodę woda hot dog' });
    expect(r.body.correct).toBe(false);
    expect(r.body.why.ru).toContain('«woda»');
    expect(r.body.why.ru).toContain('«hot dog»');
    expect(r.body.why.ru).toMatch(/Лишние слова/);
    // пастка вместо верной формы — по-прежнему объяснение падежа, без «лишних»
    const trap = await call('POST', `/api/missions/runs/${runId}/answer`, { step: idx, text: 'Poproszę hot doga i woda' });
    expect(trap.body.why.ru).toMatch(/падеж/);
    expect(trap.body.why.ru).not.toMatch(/Лишн/);
  });
});
