/**
 * Вопросы бота (вопрос дня и /quiz) — банк по темам в ./bank/*.ts, правила автора — ./bank/types.ts.
 * Темы — магазин, кафе, транспорт, город и urząd, работа, здоровье, быт, грамматика в контексте, общение.
 * Механики — ситуация («что скажешь»), значение слова, вставка формы или предлога, ответ на реплику, понимание объявления.
 * Качество (4 варианта одной формы, длины, «не из приложения», картинка, длина подписи) проверяет apps/server/test/quiz-bank.test.ts.
 */
import type { UiLang } from '@polski-go/shared';
import { A1_PART_1 } from './bank/a1-1';
import { A1_PART_2 } from './bank/a1-2';
import { A1_PART_3 } from './bank/a1-3';
import { A1_PART_4 } from './bank/a1-4';
import { A1_PART_5 } from './bank/a1-5';
import { A2_PART_1 } from './bank/a2-1';
import { A2_PART_2 } from './bank/a2-2';
import { A2_PART_3 } from './bank/a2-3';
import { A2_PART_4 } from './bank/a2-4';
import { B1_PART_1 } from './bank/b1-1';
import { B1_PART_2 } from './bank/b1-2';
import { B1_PART_3 } from './bank/b1-3';
import { B1_PART_4 } from './bank/b1-4';
import { B2_PART_1 } from './bank/b2-1';
import { B2_PART_2 } from './bank/b2-2';
import { B2_PART_3 } from './bank/b2-3';
import { B2_PART_4 } from './bank/b2-4';
import { ADVANCED } from './bank/advanced';
import { CITY } from './bank/city';
import { EVERYDAY } from './bank/everyday';
import { FOOD } from './bank/food';
import { GRAMMAR_Q } from './bank/grammar';
import { HEALTH } from './bank/health';
import { SHOPPING } from './bank/shopping';
import { TALK } from './bank/talk';
import { TRANSPORT } from './bank/transport';
import type { L4, QuizCategory, QuizQuestion } from './bank/types';
import { WORK } from './bank/work';

export type { L4, QuizCategory, QuizKind, QuizLevel, QuizQuestion } from './bank/types';

export const CATEGORY_NAMES: Record<QuizCategory, L4> = {
  shopping: { ru: 'Покупки', uk: 'Покупки', en: 'Shopping' },
  food: { ru: 'Еда и кафе', uk: 'Їжа і кафе', en: 'Food and cafés' },
  transport: { ru: 'Транспорт', uk: 'Транспорт', en: 'Transport' },
  city: { ru: 'Город и urząd', uk: 'Місто й urząd', en: 'City and offices' },
  work: { ru: 'Работа', uk: 'Робота', en: 'Work' },
  health: { ru: 'Здоровье', uk: "Здоров'я", en: 'Health' },
  everyday: { ru: 'Быт', uk: 'Побут', en: 'Everyday life' },
  grammar: { ru: 'Грамматика', uk: 'Граматика', en: 'Grammar' },
  talk: { ru: 'Общение', uk: 'Спілкування', en: 'Small talk' },
};

export const QUIZ_QUESTIONS: QuizQuestion[] = [...SHOPPING, ...FOOD, ...TRANSPORT, ...CITY, ...WORK, ...HEALTH, ...EVERYDAY, ...GRAMMAR_Q, ...TALK, ...ADVANCED,
  // 1.0, этап 3: добор банка до 250 на уровень партиями.
  ...A1_PART_1,
  ...A1_PART_2,
  ...A1_PART_3,
  ...A1_PART_4,
  ...A1_PART_5,
  ...A2_PART_1,
  ...A2_PART_2,
  ...A2_PART_3,
  ...A2_PART_4,
  ...B1_PART_1,
  ...B1_PART_2,
  ...B1_PART_3,
  ...B1_PART_4,
  ...B2_PART_1,
  ...B2_PART_2,
  ...B2_PART_3,
  ...B2_PART_4,
];

/** Вопрос по идентификатору (для ответа на отправленный раньше вопрос). */
export const QUESTION_BY_ID = new Map(QUIZ_QUESTIONS.map((x) => [x.id, x]));

export function optionsOf(question: QuizQuestion, lang: UiLang): string[] {
  return Array.isArray(question.options) ? question.options : question.options[lang];
}

/**
 * Польские фразы вопроса — для проверки «не из приложения»: варианты (если они польские), польские цитаты «…» из текста вопроса
 * и, для вопросов с пропуском `___`, фраза с подставленным верным вариантом.
 */
export function polishPhrases(question: QuizQuestion): string[] {
  const polish = Array.isArray(question.options) ? question.options : null;
  const out = polish ? [...polish] : [];
  for (const m of question.prompt.en.matchAll(/«([^»]+)»/g)) {
    const fragment = m[1];
    if (!/[a-ząćęłńóśźż]/i.test(fragment)) continue;
    if (fragment.includes('___')) {
      if (polish) out.push(fragment.replace('___', polish[question.answer]));
    } else out.push(fragment);
  }
  return out;
}
