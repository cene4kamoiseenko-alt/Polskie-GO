/**
 * Домик Бобека — общее для экрана домика и карточки на главной (2026-11-03, docs/HOUSING.md).
 * Сцену выбирает useRoutine по местному времени, цели дня и выбору игрока.
 */
import type { TKey } from '../i18n';
import { api, apiEarly } from './api';
import { artImage } from './assets';

export type HouseScene = import('./routine').Activity;

export const HOMES: Record<string, { pl: string; desc: TKey }> = {
  'housing-opole': { pl: 'Pokój w Opolu', desc: 'housing_opole_d' },
  'housing-lodz': { pl: 'Kawalerka w Łodzi', desc: 'housing_lodz_d' },
  'housing-krakow': { pl: 'Mieszkanie w Krakowie', desc: 'housing_krakow_d' },
  'housing-warszawa': { pl: 'Apartament w Warszawie', desc: 'housing_warszawa_d' },
};

/** Состояние дня с сервера (GET /api/house, services/house.ts). */
export type HouseState = {
  home: string;
  bonus: number;
  goalDone: boolean;
  claimed: boolean;
  xp: number;
  goalXp: number;
  next: { slug: string; price: number; bonus: number } | null;
  bonuses: Record<string, number>;
};
export const houseQuery = { queryKey: ['house'], queryFn: () => apiEarly<HouseState>('/house'), staleTime: 30_000 };

/** Картинка сцены квартиры или null, если файла нет (`housing-opole` + `read` → `housing-opole-read`). */
export function houseRoom(slug: string, scene: HouseScene) {
  if (!HOMES[slug]) return null;
  const local = ['read', 'work', 'sleep', 'tea'].includes(scene);
  return artImage('housing', local ? { file: slug + '-' + scene, width: 1200 } : { file: 'activity-' + scene, width: 512 });
}

/** 2500 → «2 500» (пробел как разделитель разрядов в любом языке интерфейса). */
export const num = (n: number) => n.toLocaleString('en-US').replace(/,/g, ' ');
