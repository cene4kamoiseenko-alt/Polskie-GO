/**
 * Лишние плашки (жалоба игрока 2026-12, урок waw-2-uprzejmosc): «Большое спасибо» из плашек «Dziękuję», «bardzo», «proszę». Игрок собрал все три —
 * «Dziękuję bardzo proszę» — и получил «Неверно» без объяснения: на экране не было сказано, что одна плашка лишняя, а после ответа — какая.
 *  • `hasSpareTiles` — есть ли плашки, которые не нужны ни одному верному ответу (тогда задание говорит «есть лишние слова»);
 *  • `spareWords` — если убрать из ответа игрока несколько плашек и получится верная фраза, это и есть лишние слова (их называем после ответа).
 */
import { describe, expect, it } from 'vitest';
import { checkAnswer, hasSpareTiles, spareWords, toPublicItem, seededRandom, type ExerciseItem } from '../src';

const THANKS: ExerciseItem = {
  key: 'waw-2#6',
  type: 'BUILD_SENTENCE',
  skill: 'grammar.sentence',
  data: { translation: { uk: 'Дуже дякую', ru: 'Большое спасибо', en: 'Thank you very much' }, tokens: ['Dziękuję', 'bardzo', 'proszę'], answer: ['Dziękuję', 'bardzo'], alternatives: [['Bardzo', 'dziękuję']] },
};
const THANKS_OK = [['Dziękuję', 'bardzo'], ['Bardzo', 'dziękuję']];

describe('лишние слова в ответе игрока', () => {
  it('случай из жалобы: все три плашки — лишнее «proszę»', () => {
    expect(spareWords(THANKS_OK, ['Dziękuję', 'bardzo', 'proszę'])).toEqual(['proszę']);
  });

  it('лишнее слово в середине и при другом верном порядке тоже находится', () => {
    expect(spareWords(THANKS_OK, ['Dziękuję', 'proszę', 'bardzo'])).toEqual(['proszę']);
    expect(spareWords(THANKS_OK, ['bardzo', 'proszę', 'Dziękuję'])).toEqual(['proszę']);
  });

  it('без лишнего слова (не хватает, замена, только порядок) — null: тут дело не в лишней плашке', () => {
    expect(spareWords(THANKS_OK, ['Dziękuję'])).toBeNull();
    expect(spareWords(THANKS_OK, ['Dziękuję', 'proszę'])).toBeNull();
    expect(spareWords([['Mam', 'kota']], ['kota', 'Mam'])).toBeNull();
    expect(spareWords(THANKS_OK, ['Dziękuję', 'bardzo'])).toBeNull();
  });

  it('плашка из нескольких слов и регистр: лишняя плашка называется так, как написана', () => {
    expect(spareWords([['Poproszę wodę i hot doga']], ['Poproszę', 'wodę', 'i', 'hot doga', 'woda'])).toEqual(['woda']);
    expect(spareWords([['Poproszę wodę i hot doga']], ['poproszę', 'Wodę', 'I', 'hot doga', 'Teraz'])).toEqual(['Teraz']);
  });

  it('плашка, которую нужно разрезать пополам, — не «лишняя»: null', () => {
    expect(spareWords([['Poproszę wodę']], ['Poproszę', 'wodę i'])).toBeNull();
  });
});

describe('есть ли в задании лишние плашки', () => {
  it('«собери предложение» с плашкой-приманкой — да; без приманки — нет', () => {
    expect(hasSpareTiles(['Dziękuję', 'bardzo', 'proszę'], THANKS_OK)).toBe(true);
    expect(hasSpareTiles(['bardzo', 'Dziękuję'], THANKS_OK)).toBe(false);
  });

  it('если какой-то верный ответ использует все плашки — подсказки нет (она бы обманула)', () => {
    expect(hasSpareTiles(['Mam', 'kota', 'Ja'], [['Mam kota'], ['Ja mam kota']])).toBe(false);
    expect(hasSpareTiles(['Mam', 'kota', 'teraz'], [['Mam kota'], ['Ja mam kota']])).toBe(true);
  });
});

describe('проверка ответа и задание для клиента', () => {
  it('ответ со всеми плашками неверен, но игрок узнаёт, какое слово лишнее', () => {
    const r = checkAnswer(THANKS, { tokens: ['Dziękuję', 'bardzo', 'proszę'] });
    expect(r.correct).toBe(false);
    expect(r.extraWords).toEqual(['proszę']);
    expect(r.correctAnswer).toBe('Dziękuję bardzo');
  });

  it('верный ответ лишних слов не получает; неверный без лишних — тоже', () => {
    expect(checkAnswer(THANKS, { tokens: ['Bardzo', 'dziękuję'] }).extraWords).toBeUndefined();
    expect(checkAnswer(THANKS, { tokens: ['proszę'] }).extraWords).toBeUndefined();
  });

  it('перевод из плашек: лишнее слово тоже называется', () => {
    const item: ExerciseItem = { key: 't', type: 'SENTENCE_TRANSLATION', skill: 's', data: { source: { uk: 'Маю кота', ru: 'У меня есть кот', en: 'I have a cat' }, accepted: ['Mam kota'] } };
    const r = checkAnswer(item, { text: 'Mam kota bardzo' });
    expect(r.correct).toBe(false);
    expect(r.extraWords).toEqual(['bardzo']);
  });

  it('клиент получает признак «есть лишние плашки», но не сами лишние плашки и не ответ', () => {
    const pub = toPublicItem(THANKS, seededRandom(1)).data as Record<string, unknown>;
    expect(pub.spare).toBe(true);
    expect(pub.answer).toBeUndefined();
    const plain = toPublicItem({ ...THANKS, data: { ...THANKS.data, tokens: ['Dziękuję', 'bardzo'] } }, seededRandom(1)).data as Record<string, unknown>;
    expect(plain.spare).toBeUndefined();
    const order = toPublicItem({ ...THANKS, type: 'WORD_ORDER', data: { ...THANKS.data, tokens: ['bardzo', 'Dziękuję'] } }, seededRandom(1)).data as Record<string, unknown>;
    expect(order.spare).toBeUndefined();
  });
});
