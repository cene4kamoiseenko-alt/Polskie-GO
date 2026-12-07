/**
 * Лишние плашки (жалоба игрока 2026-12, урок waw-2-uprzejmosc). В «собери предложение», переводе и диктанте из плашек часть плашек не нужна
 * ни одному верному ответу: приманка («proszę» к «Dziękuję bardzo»), слово другого варианта ответа, слово-заполнитель. Игрок, которому никто
 * не сказал, что лишние плашки бывают, собирает все — и получает «Неверно» без объяснения.
 *
 *  • `hasSpareTiles` — до ответа: в задании есть лишние плашки (клиент пишет «нужны не все слова»). Если какой-то верный ответ использует
 *    все плашки, подсказки нет: она бы обманула.
 *  • `spareWords` — после неверного ответа: если убрать из ответа игрока несколько плашек целиком и останется верная фраза, эти плашки и есть
 *    лишние (клиент называет их). Плашку нельзя разрезать: «wodę i» не превращается в «wodę».
 *
 * Сравнение по словам, как у остальной проверки (`normalize`): регистр и знаки препинания не важны, лишняя плашка называется так, как написана.
 */
import { normalize } from './text';

const words = (s: string): string[] => normalize(s).split(' ').filter(Boolean);

const countWords = (ws: string[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const w of ws) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
};

const sameCount = (a: Map<string, number>, b: Map<string, number>): boolean => a.size === b.size && [...a].every(([k, n]) => b.get(k) === n);

/** Ответ длиннее этого числа плашек не разбираем: в заданиях плашек единицы, длинный список может прислать только испорченный клиент. */
const MAX_TILES = 64;

/**
 * Номера плашек, без которых оставшиеся плашки по порядку дают фразу `target`, — как можно меньше; null, если так фразу не собрать.
 * Перебор с запоминанием: состояние — (номер плашки, сколько слов фразы уже собрано).
 */
function fewestSpares(target: readonly string[], tiles: readonly string[][]): number[] | null {
  const memo = new Map<number, number[] | null>();
  const go = (i: number, pos: number): number[] | null => {
    if (i === tiles.length) return pos === target.length ? [] : null;
    const key = i * (target.length + 1) + pos;
    if (memo.has(key)) return memo.get(key)!;
    const tile = tiles[i];
    let best: number[] | null = null;
    if (tile.every((w, k) => target[pos + k] === w)) best = go(i + 1, pos + tile.length);
    // Пустая плашка (одни знаки препинания) ни лишней, ни нужной не бывает.
    if (tile.length) {
      const skip = go(i + 1, pos);
      if (skip && (!best || skip.length + 1 < best.length)) best = [i, ...skip];
    }
    memo.set(key, best);
    return best;
  };
  return go(0, 0);
}

/**
 * Лишние плашки в ответе игрока или null. `accepted` — все верные фразы (каждая — плашки или части, как у `diagnoseOrder`), `given` — плашки
 * ответа игрока. null, если лишних нет (ответ верный или ошибка в другом: не хватает слова, порядок, замена).
 */
export function spareWords(accepted: readonly (readonly string[])[], given: readonly string[]): string[] | null {
  if (given.length > MAX_TILES) return null;
  const tiles = given.map(words);
  let best: number[] | null = null;
  for (const option of accepted) {
    const spare = fewestSpares(option.flatMap(words), tiles);
    if (spare && (!best || spare.length < best.length)) best = spare;
  }
  return best && best.length ? best.map((i) => given[i]) : null;
}

/** Есть ли в задании плашки, которые не нужны ни одному верному ответу: ни один верный ответ не складывается ровно из всех плашек. */
export function hasSpareTiles(tiles: readonly string[], accepted: readonly (readonly string[])[]): boolean {
  const all = countWords(tiles.flatMap(words));
  return !accepted.some((option) => sameCount(countWords(option.flatMap(words)), all));
}
