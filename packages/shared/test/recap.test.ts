import { describe, expect, it } from 'vitest';
import { longestRun, plural, RECAP_STYLES, recapPoster, recapSeason, recapStyle, type RecapFacts } from '../src';

const facts = (f: Partial<RecapFacts> = {}): RecapFacts => ({ days: 12, streak: 3, cities: 1, words: 40, exercises: 200, accuracy: 0.75, sessions: 20, night: 0, morning: 0, ...f });

describe('итоги года: сезон', () => {
  it('с 15 декабря по 15 января; в январе — про прошедший год', () => {
    expect(recapSeason('2026-12-14')).toBeNull();
    expect(recapSeason('2026-12-15')).toBe(2026);
    expect(recapSeason('2026-12-31')).toBe(2026);
    expect(recapSeason('2027-01-01')).toBe(2026);
    expect(recapSeason('2027-01-15')).toBe(2026);
    expect(recapSeason('2027-01-16')).toBeNull();
    expect(recapSeason('2027-06-01')).toBeNull();
  });
  it('год без нарисованных постеров не открывается', () => {
    expect(recapSeason('2025-12-20')).toBeNull();
    expect(recapSeason('2027-12-20')).toBeNull();
  });
});

describe('итоги года: образ по цифрам игрока', () => {
  it('каждый образ достижим своей цифрой', () => {
    expect(recapStyle(facts({ cities: 4 }))).toBe('obiezyswiat');
    expect(recapStyle(facts({ streak: 14 }))).toBe('husarz');
    expect(recapStyle(facts({ night: 0.5 }))).toBe('sowa');
    expect(recapStyle(facts({ morning: 0.5 }))).toBe('ptaszek');
    expect(recapStyle(facts({ words: 200 }))).toBe('lowca');
    expect(recapStyle(facts({ accuracy: 0.95 }))).toBe('wirtuoz');
    expect(recapStyle(facts())).toBe('bobr');
    expect(recapStyle(facts({ days: 1, exercises: 10, sessions: 1, words: 6 }))).toBe('smialek');
  });
  it('мало занятий — ночь и точность не считаются привычкой', () => {
    expect(recapStyle(facts({ days: 2, sessions: 2, night: 1, exercises: 20, accuracy: 1 }))).toBe('smialek');
  });
  it('побеждает самое выраженное; слова не перевешивают всё у того, кто занимается много', () => {
    expect(recapStyle(facts({ words: 900, night: 0.85 }))).toBe('sowa');
    expect(recapStyle(facts({ words: 160, streak: 18 }))).toBe('husarz');
  });
  it('у каждого образа — польское имя и постеры', () => {
    expect(Object.keys(RECAP_STYLES)).toHaveLength(8);
    expect(recapPoster(2026, 'sowa', 'card')).toBe('recap/2026/sowa-card.jpg');
  });
});

describe('итоги года: счёт', () => {
  it('самая длинная цепочка дней переходит через месяц и не зависит от порядка', () => {
    expect(longestRun([])).toBe(0);
    expect(longestRun(['2026-11-30', '2026-12-02', '2026-12-01', '2026-10-05', '2026-12-01'])).toBe(3);
  });
  it('формы слов при числах', () => {
    const ru = ['день', 'дня', 'дней'];
    expect([1, 2, 5, 11, 12, 21, 22, 111, 0].map((n) => plural('ru', n, ru))).toEqual(['день', 'дня', 'дней', 'дней', 'дней', 'день', 'дня', 'дней', 'дней']);
    const pl = ['słowo', 'słowa', 'słów'];
    // Польский, в отличие от русского: 21 słów, 22 słowa.
    expect([1, 3, 5, 12, 21, 22, 101].map((n) => plural('pl', n, pl))).toEqual(['słowo', 'słowa', 'słów', 'słów', 'słów', 'słowa', 'słów']);
    expect([1, 0, 21].map((n) => plural('en', n, ['day', 'days']))).toEqual(['day', 'days', 'days']);
  });
});
