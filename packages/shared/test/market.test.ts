import { describe, expect, it } from 'vitest';
import { marketSeason, pickScenery, sceneryChoice } from '../src/market';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h, 0, 0);

describe('рождественская ярмарка на главной', () => {
  it('сезон: с 1 декабря по 15 января включительно', () => {
    expect(marketSeason(at(2026, 11, 30, 23))).toBeNull();
    expect(marketSeason(at(2026, 12, 1, 0))).toBe(2026);
    expect(marketSeason(at(2026, 12, 31))).toBe(2026);
    expect(marketSeason(at(2027, 1, 15, 23))).toBe(2026);
    expect(marketSeason(at(2027, 1, 16, 0))).toBeNull();
    expect(marketSeason(at(2027, 2, 20))).toBeNull();
    expect(marketSeason(at(2027, 7, 10))).toBeNull();
  });

  it('без выбора: днём Варшава, с 16:00 до 7:00 Краков', () => {
    expect(pickScenery(null, at(2026, 12, 18, 7))).toBe('day');
    expect(pickScenery(null, at(2026, 12, 18, 15))).toBe('day');
    expect(pickScenery(null, at(2026, 12, 18, 16))).toBe('night');
    expect(pickScenery(null, at(2027, 1, 2, 6))).toBe('night');
  });

  it('выбор игрока держится весь сезон, включая январь', () => {
    const dec = at(2026, 12, 18, 21);
    for (const choice of ['day', 'night', 'normal'] as const) {
      const saved = sceneryChoice(choice, dec);
      expect(pickScenery(saved, dec)).toBe(choice);
      expect(pickScenery(saved, at(2027, 1, 10, 3))).toBe(choice);
    }
  });

  it('после сезона ярмарка не остаётся, даже если её выбрали; в следующем декабре выбор сбрасывается', () => {
    const saved = sceneryChoice('day', at(2026, 12, 18));
    expect(pickScenery(saved, at(2027, 1, 16))).toBe('normal');
    expect(pickScenery(saved, at(2027, 7, 10))).toBe('normal');
    expect(pickScenery(sceneryChoice('normal', at(2026, 12, 18)), at(2027, 12, 5, 20))).toBe('night');
  });

  it('старые и испорченные значения хранилища не ломают выбор', () => {
    for (const saved of ['day', 'night', 'normal', '', 'garbage@2026', 'day@', '@2026']) {
      expect(pickScenery(saved, at(2026, 12, 18, 10))).toBe('day');
      expect(pickScenery(saved, at(2027, 7, 10))).toBe('normal');
    }
  });
});
