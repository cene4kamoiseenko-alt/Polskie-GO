/**
 * Правило «одно сообщение бота в день отправки» (docs/specs/2026-11-24-engagement-design.md, раздел 1; с 10.12 — раз в 3 дня): по старшинству
 * возвращение → новичок → миссия недели → вопрос дня; карточки не идут тем, кто сегодня был в приложении, кто их выключил,
 * и пока владелец не включил их в админке.
 */
import { describe, expect, it } from 'vitest';
import { kindPaused, needsMissionFacts, pickDailyMessage, pickFreeMission, type CardHistory, type MissionFacts, type PickInput } from '../src/bot/engage/pick';

const free = { slug: 'zabka-first-order', title: 'Первый заказ в Żabce', minutes: 10, category: 'shop' };
const mission = (over: Partial<MissionFacts> = {}): MissionFacts => ({ daysSinceMissionStart: null, freeMission: free, ...over });

// 2026-12-05 — суббота (weekday 6).
const base: PickInput = {
  today: '2026-12-05',
  weekday: 6,
  enabled: true,
  hasUser: true,
  optedOut: false,
  seenToday: false,
  registeredDay: '2026-10-01',
  contactDay: '2026-10-01',
  lessonsCompleted: 5,
  lastActiveDay: '2026-12-04',
  history: [],
  mission: null,
};
const pick = (over: Partial<PickInput>) => pickDailyMessage({ ...base, ...over });

describe('одно сообщение бота в день', () => {
  it('выключено / выключил карточки / сегодня был в игре → вопрос', () => {
    const away = { lastActiveDay: '2026-11-28' };
    expect(pick({ ...away })).toEqual({ kind: 'comeback' });
    expect(pick({ ...away, enabled: false })).toEqual({ kind: 'quiz' });
    // Без аккаунта — своя карточка «Старт» (ниже); без даты «Старта» — вопрос.
    expect(pick({ ...away, hasUser: false, contactDay: null })).toEqual({ kind: 'quiz' });
    expect(pick({ ...away, optedOut: true })).toEqual({ kind: 'quiz' });
    expect(pick({ ...away, seenToday: true })).toEqual({ kind: 'quiz' });
  });

  // С 10.12 бот пишет раз в 3 дня (bot/cadence.ts): карточка — в первый день отправки после отметки, по одной на отметку.
  it('возвращение: по карточке на отметку 3 и 7 дней без занятий, в первый день отправки после неё', () => {
    expect(pick({ lastActiveDay: '2026-11-28' })).toEqual({ kind: 'comeback' });
    expect(pick({ lastActiveDay: '2026-11-21' })).toEqual({ kind: 'comeback' });
    // 7 дней без занятий: за отметку 3 карточка была, за 7 — ещё нет; были обе — вопрос.
    expect(pick({ lastActiveDay: '2026-11-28', history: [{ kind: 'comeback', day: '2026-12-01', opened: false }] })).toEqual({ kind: 'comeback' });
    expect(pick({ lastActiveDay: '2026-11-28', history: [{ kind: 'comeback', day: '2026-12-01', opened: false }, { kind: 'comeback', day: '2026-12-04', opened: false }] })).toEqual({ kind: 'quiz' });
    // 6 дней: отметка 3 уже обслужена, до 7 ещё день — вопрос; 2 дня — рано.
    expect(pick({ lastActiveDay: '2026-11-29', history: [{ kind: 'comeback', day: '2026-12-02', opened: false }] })).toEqual({ kind: 'quiz' });
    expect(pick({ lastActiveDay: '2026-12-03' })).toEqual({ kind: 'quiz' });
    // Карточки прошлой паузы (до последнего занятия) не считаются.
    expect(pick({ lastActiveDay: '2026-12-02', history: [{ kind: 'comeback', day: '2026-11-20', opened: true }] })).toEqual({ kind: 'comeback' });
  });

  // Владелец 2026-11-25: «нужно, чтобы люди, которые не заходят в игру, зашли» — новичку 1-й, 3-й, 7-й день, дальше раз в неделю, всего 3.
  it('новичок (урок не пройден): отметки 1, 3, 7 дней, потом раз в неделю; не больше трёх карточек', () => {
    const fresh = { lessonsCompleted: 0, lastActiveDay: null };
    const card = (day: string): CardHistory => ({ kind: 'newcomer', day, opened: false });
    expect(pick({ ...fresh, registeredDay: '2026-12-04' })).toEqual({ kind: 'newcomer' });
    expect(pick({ ...fresh, registeredDay: '2026-12-03', history: [card('2026-12-04')] })).toEqual({ kind: 'quiz' });
    expect(pick({ ...fresh, registeredDay: '2026-12-02', history: [card('2026-12-03')] })).toEqual({ kind: 'newcomer' });
    expect(pick({ ...fresh, registeredDay: '2026-11-28', history: [card('2026-11-29'), card('2026-12-02')] })).toEqual({ kind: 'newcomer' });
    expect(pick({ ...fresh, registeredDay: '2026-11-30', history: [card('2026-12-01'), card('2026-12-04')] })).toEqual({ kind: 'quiz' });
    expect(pick({ ...fresh, registeredDay: '2026-12-05' })).toEqual({ kind: 'quiz' });
    // Зарегистрировался давно и карточек не было — карточка; последняя была 3 дня назад — нет; 7 дней назад — да.
    expect(pick({ ...fresh, registeredDay: '2026-11-01' })).toEqual({ kind: 'newcomer' });
    expect(pick({ ...fresh, registeredDay: '2026-11-01', history: [{ kind: 'newcomer', day: '2026-12-02', opened: true }] })).toEqual({ kind: 'quiz' });
    expect(pick({ ...fresh, registeredDay: '2026-11-01', history: [{ kind: 'newcomer', day: '2026-11-28', opened: true }] })).toEqual({ kind: 'newcomer' });
    const three: CardHistory[] = [
      { kind: 'newcomer', day: '2026-11-21', opened: true },
      { kind: 'newcomer', day: '2026-11-14', opened: true },
      { kind: 'newcomer', day: '2026-11-07', opened: true },
    ];
    expect(pick({ ...fresh, registeredDay: '2026-11-01', history: three })).toEqual({ kind: 'quiz' });
  });

  it('нажал «Старт» в боте, в игру не заходил: отметки 1, 3, 7 дней после «Старта», потом раз в неделю; не больше трёх', () => {
    const botOnly = { hasUser: false, lessonsCompleted: 0, lastActiveDay: null, registeredDay: null };
    const card = (day: string): CardHistory => ({ kind: 'start', day, opened: false });
    expect(pick({ ...botOnly, contactDay: '2026-12-04' })).toEqual({ kind: 'start' });
    expect(pick({ ...botOnly, contactDay: '2026-12-01', history: [card('2026-12-02')] })).toEqual({ kind: 'start' });
    expect(pick({ ...botOnly, contactDay: '2026-11-28', history: [card('2026-11-29'), card('2026-12-02')] })).toEqual({ kind: 'start' });
    expect(pick({ ...botOnly, contactDay: '2026-12-03', history: [card('2026-12-04')] })).toEqual({ kind: 'quiz' });
    expect(pick({ ...botOnly, contactDay: '2026-12-05' })).toEqual({ kind: 'quiz' });
    // Нажал давно: карточка раз в неделю, всего три.
    expect(pick({ ...botOnly, contactDay: '2026-10-01' })).toEqual({ kind: 'start' });
    expect(pick({ ...botOnly, contactDay: '2026-10-01', history: [{ kind: 'start', day: '2026-12-01', opened: false }] })).toEqual({ kind: 'quiz' });
    expect(pick({ ...botOnly, contactDay: '2026-10-01', history: [{ kind: 'start', day: '2026-11-28', opened: false }] })).toEqual({ kind: 'start' });
    const three: CardHistory[] = [
      { kind: 'start', day: '2026-11-28', opened: true },
      { kind: 'start', day: '2026-11-21', opened: true },
      { kind: 'start', day: '2026-11-14', opened: true },
    ];
    expect(pick({ ...botOnly, contactDay: '2026-10-01', history: three })).toEqual({ kind: 'quiz' });
    // Выключил карточки или всё выключено — вопрос дня, как раньше; без даты «Старта» — тоже вопрос.
    expect(pick({ ...botOnly, contactDay: '2026-12-04', optedOut: true })).toEqual({ kind: 'quiz' });
    expect(pick({ ...botOnly, contactDay: '2026-12-04', enabled: false })).toEqual({ kind: 'quiz' });
    expect(pick({ ...botOnly, contactDay: null })).toEqual({ kind: 'quiz' });
  });

  it('пропал после уроков: отметки 3, 7, 14, 30 дней, дальше раз в месяц', () => {
    for (const d of ['2026-12-02', '2026-11-28', '2026-11-21', '2026-11-05']) expect(pick({ lastActiveDay: d }), d).toEqual({ kind: 'comeback' });
    expect(pick({ lastActiveDay: '2026-12-03' })).toEqual({ kind: 'quiz' });
    // 14 дней без занятий: за 3 и 7 карточки были — третья; были все три — вопрос до отметки 30.
    const cb = (day: string): CardHistory => ({ kind: 'comeback', day, opened: true });
    expect(pick({ lastActiveDay: '2026-11-21', history: [cb('2026-11-24'), cb('2026-11-28')] })).toEqual({ kind: 'comeback' });
    expect(pick({ lastActiveDay: '2026-11-21', history: [cb('2026-11-24'), cb('2026-11-28'), cb('2026-12-04')] })).toEqual({ kind: 'quiz' });
    // Пропал давно: раз в месяц (последняя карточка возвращения — 31 день назад — да, 10 дней назад — нет).
    expect(pick({ lastActiveDay: '2026-09-01', history: [{ kind: 'comeback', day: '2026-11-04', opened: false }] })).toEqual({ kind: 'comeback' });
    expect(pick({ lastActiveDay: '2026-09-01', history: [{ kind: 'comeback', day: '2026-11-25', opened: false }] })).toEqual({ kind: 'quiz' });
  });

  it('старшинство: возвращение раньше новичка и миссии', () => {
    expect(pick({ lessonsCompleted: 0, registeredDay: '2026-12-04', lastActiveDay: '2026-11-28', mission: mission() })).toEqual({ kind: 'comeback' });
  });

  it('миссия недели — в выходные (пт–вс), не чаще раза в неделю и только активным', () => {
    const active = { lastActiveDay: '2026-12-03', lessonsCompleted: 3 };
    expect(pick({ ...active, mission: mission() })).toEqual({ kind: 'mission', mission: free });
    expect(pick({ ...active, today: '2026-12-04', weekday: 5, mission: mission() })).toEqual({ kind: 'mission', mission: free });
    expect(pick({ ...active, today: '2026-12-06', weekday: 0, lastActiveDay: '2026-12-04', mission: mission() })).toEqual({ kind: 'mission', mission: free });
    expect(pick({ ...active, today: '2026-12-03', weekday: 4, lastActiveDay: '2026-12-02', mission: mission() })).toEqual({ kind: 'quiz' });
    // Миссия была в пятницу — в воскресенье уже нет.
    expect(pick({ ...active, today: '2026-12-06', weekday: 0, lastActiveDay: '2026-12-05', mission: mission(), history: [{ kind: 'mission', day: '2026-12-04', opened: true }] })).toEqual({ kind: 'quiz' });
    expect(pick({ ...active, mission: mission({ daysSinceMissionStart: 10 }) })).toEqual({ kind: 'quiz' });
    expect(pick({ ...active, mission: mission({ daysSinceMissionStart: 15 }) })).toEqual({ kind: 'mission', mission: free });
    expect(pick({ ...active, mission: mission({ freeMission: null }) })).toEqual({ kind: 'quiz' });
    expect(pick({ ...active, mission: null })).toEqual({ kind: 'quiz' });
    // Не занимался неделю — миссия не приходит: у него своя карточка (возвращение) или вопрос.
    expect(pick({ lastActiveDay: '2026-11-27', lessonsCompleted: 3, mission: mission() })).toEqual({ kind: 'comeback' });
    expect(pick({ lastActiveDay: '2026-11-27', lessonsCompleted: 3, mission: mission(), history: [{ kind: 'comeback', day: '2026-11-30', opened: false }, { kind: 'comeback', day: '2026-12-04', opened: false }] })).toEqual({ kind: 'quiz' });
  });

  it('карточки «вернуть в игру» (старт, новичок, возвращение) молчат 30 дней после трёх неоткрытых подряд, а не двух', () => {
    const two: CardHistory[] = [
      { kind: 'comeback', day: '2026-11-28', opened: false },
      { kind: 'comeback', day: '2026-11-21', opened: false },
    ];
    expect(kindPaused(two, 'comeback', '2026-12-05')).toBe(false);
    expect(kindPaused([...two, { kind: 'comeback', day: '2026-11-05', opened: false }], 'comeback', '2026-12-05')).toBe(true);
    expect(kindPaused([...two, { kind: 'comeback', day: '2026-11-05', opened: true }], 'comeback', '2026-12-05')).toBe(false);
  });

  it('две неоткрытые карточки миссии подряд → миссия молчит 30 дней', () => {
    const ignored: CardHistory[] = [
      { kind: 'mission', day: '2026-11-28', opened: false },
      { kind: 'mission', day: '2026-11-21', opened: false },
    ];
    expect(kindPaused(ignored, 'mission', '2026-12-05')).toBe(true);
    expect(kindPaused([ignored[0], { ...ignored[1], opened: true }], 'mission', '2026-12-05')).toBe(false);
    expect(kindPaused([{ ...ignored[0], day: '2026-10-31' }, { ...ignored[1], day: '2026-10-24' }], 'mission', '2026-12-05')).toBe(false);
    expect(kindPaused([ignored[0]], 'mission', '2026-12-05')).toBe(false);
    // Карточки другого вида не считаются.
    expect(kindPaused(ignored, 'comeback', '2026-12-05')).toBe(false);
    expect(pick({ lastActiveDay: '2026-12-03', lessonsCompleted: 3, mission: mission(), history: ignored })).toEqual({ kind: 'quiz' });
  });

  it('факты о миссиях нужны только в выходные (пт–вс) активному игроку', () => {
    const { history: _h, mission: _m, ...rest } = base;
    expect(needsMissionFacts({ ...rest, lastActiveDay: '2026-11-30' })).toBe(true);
    expect(needsMissionFacts({ ...rest, lastActiveDay: '2026-11-28' })).toBe(false);
    expect(needsMissionFacts({ ...rest, weekday: 5, today: '2026-12-04' })).toBe(true);
    expect(needsMissionFacts({ ...rest, weekday: 4, today: '2026-12-03' })).toBe(false);
    expect(needsMissionFacts({ ...rest, hasUser: false })).toBe(false);
    expect(needsMissionFacts({ ...rest, seenToday: true })).toBe(false);
    expect(needsMissionFacts({ ...rest, lessonsCompleted: 0 })).toBe(false);
    expect(needsMissionFacts({ ...rest, enabled: false })).toBe(false);
  });
});

describe('какую миссию предложить в «Миссии недели» (владелец 2026-11-24: «постоянно только за миссию в Жабке»)', () => {
  const m = (slug: string) => ({ slug, title: slug, minutes: 10, category: 'shop' });
  const list = [m('zabka'), m('biedronka'), m('lidl')];
  const sent = (slug: string, day: string): CardHistory => ({ kind: 'mission', day, opened: false, variant: slug });
  it('первая — первая непройденная по списку', () => {
    expect(pickFreeMission(list, [])?.slug).toBe('zabka');
  });
  it('уже присылали — следующая, которую ещё не присылали', () => {
    expect(pickFreeMission(list, [sent('zabka', '2026-12-05')])?.slug).toBe('biedronka');
    expect(pickFreeMission(list, [sent('zabka', '2026-12-05'), sent('biedronka', '2026-12-12')])?.slug).toBe('lidl');
  });
  it('все уже присылали — та, что приходила давнее всех; другие виды карточек не мешают', () => {
    const h = [sent('lidl', '2026-12-05'), sent('zabka', '2026-12-12'), sent('biedronka', '2026-12-19'), { kind: 'comeback' as const, day: '2026-12-20', opened: false, variant: 'gift' }];
    expect(pickFreeMission(list, h)?.slug).toBe('lidl');
  });
  it('нет непройденных — нет миссии', () => {
    expect(pickFreeMission([], [])).toBeNull();
  });
});
