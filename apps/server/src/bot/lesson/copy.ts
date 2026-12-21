/** Тексты разговора в чате (ru / uk / en). Обращение на «ты», без форм, выдающих пол. */
import type { UiLang } from '@polski-go/shared';
import type { LessonLevel } from './types';

export type LessonCopy = {
  /** Приветствие новичка вместо списка возможностей. name уже экранировано и с запятой; word — строка о присланном слове или null. */
  hello: (name: string, word: string | null) => string;
  /** Тот же выбор уровня для тех, кто бота уже знает (ссылка ?start=lekcja, кнопка в карточке). */
  again: (name: string) => string;
  word: (pl: string, tr: string, total: number) => string;
  levels: Record<LessonLevel, string>;
  app: string;
  facts: string;
  sheet: string;
  introHint: string;
  noSound: string;
  go: string;
  header: (title: string, step: number, total: number) => string;
  you: string;
  tapWords: string;
  tapDigits: string;
  hear: (who: string) => string;
  sayIt: string;
  emptyWords: string;
  emptyDigits: string;
  /** Первая ошибка: собеседник переспросил; часть реплики уже верна или нет. */
  againPart: (who: string) => string;
  againNone: (who: string) => string;
  againDial: string;
  first: string;
  second: string;
  shown: string;
  forkRight: string;
  forkWrong: string;
  right: string;
  listen: string;
  next: string;
  finish: string;
  winFirst: string;
  winMore: string;
  doneFirst: string;
  doneMore: string;
  score: (pts: number, total: number) => string;
  perfect: string;
  harder: string;
  good: string;
  low: string;
  talk: string;
  talkMine: string;
  xp: (n: number) => string;
  xpWaits: (n: number) => string;
  claim: (n: number) => string;
  open: string;
  learn: string;
  more: (title: string) => string;
  /** Канал — тесты и правила по теме сценки; ссылка на вышедший пост, а если такого ещё нет — на сам канал. */
  channelPost: string;
  channel: string;
  allDone: string;
  toastRight: string;
  toastAgain: string;
  toastShown: string;
  already: string;
  expired: string;
  soundOff: string;
  failed: string;
};

export const LESSON_COPY: Record<UiLang, LessonCopy> = {
  ru: {
    hello: (name, word) => [
      `🇵🇱 Cześć${name}! 👋`,
      ...(word ? ['', word] : []),
      '',
      'Я Бобек 🦫 Давай не читать, что я умею, а сразу поговорим по-польски. Разыграем сценку прямо здесь: собеседник говорит голосом, а отвечаешь ты — за меня. Пара минут — и первый разговор твой.',
      '',
      '<b>Как у тебя с польским?</b>',
      '',
      '🔕 Сам пишу редко — не чаще раза в три дня, и только по делу.',
    ].join('\n'),
    again: (name) => `🎬 <b>Разговор прямо в чате</b>${name}\n\nСценка из жизни: собеседник говорит голосом, а отвечаешь ты — за Бобека. Пять реплик, пара минут.\n\n<b>С какого уровня начнём?</b>`,
    word: (pl, tr, n) => `📩 Тебе прислали слово <b>${pl}</b> — ${tr}. Здесь таких больше ${n}, большинство — с озвучкой.`,
    levels: { A1: '🌱 С нуля', A2: '🙂 Кое-что понимаю', B1: '💬 Говорю, хочу лучше' },
    app: '🚀 Сразу в приложение',
    facts: 'Что известно',
    sheet: 'Шпаргалка',
    introHint: 'Послушай фразы — они пригодятся. Дальше разговор: реплики собираешь из слов, а числа ловишь на слух.',
    noSound: 'Прочитай фразы вслух — они пригодятся. Дальше разговор: реплики собираешь из слов, а числа ловишь на слух.',
    go: '🗣 Начать разговор',
    header: (title, step, total) => `${title} · реплика ${step} из ${total}`,
    you: 'Ты',
    tapWords: 'Собери ответ из слов. Есть и лишние.',
    tapDigits: 'Набери цифрами. Слушать можно сколько угодно раз.',
    hear: (who) => `🔊 ${who}`,
    sayIt: '🗣 Сказать',
    emptyWords: 'Сначала собери ответ из слов',
    emptyDigits: 'Сначала набери все цифры',
    againPart: (who) => `${who} переспрашивает: «Słucham?» Начало верное, дальше — иначе.`,
    againNone: (who) => `${who} переспрашивает: «Słucham?» Попробуй начать иначе.`,
    againDial: 'Не совпало. Послушай ещё раз и набери заново.',
    first: 'Тебя поняли с первого раза!',
    second: 'Со второй попытки — поняли!',
    shown: 'Почти. Вот как это сказать:',
    forkRight: 'Точный ответ!',
    forkWrong: 'Разговор свернул не туда.',
    right: 'Нужно было',
    listen: '🔊 Послушать ответ',
    next: 'Дальше ▶️',
    finish: '🏁 Чем всё кончилось',
    winFirst: 'Твой первый разговор по-польски!',
    winMore: 'Ещё один разговор — твой!',
    doneFirst: 'Первый разговор позади!',
    doneMore: 'Разговор позади!',
    score: (pts, total) => `${pts} из ${total}`,
    perfect: 'Ни разу не переспросили!',
    harder: 'Следующую сценку возьму посложнее.',
    good: 'Тебя поняли, а это главное.',
    low: 'Наугад здесь не пройти, так что каждая верная реплика — настоящая.',
    talk: 'Весь разговор:',
    talkMine: 'Твои реплики:',
    xp: (n) => `⭐ +${n} XP`,
    xpWaits: (n) => `⭐ ${n} XP уже ждут тебя в приложении.`,
    claim: (n) => `🚀 Забрать ${n} XP и играть`,
    open: '🚀 Открыть POLSKI GO',
    learn: '▶️ Продолжить обучение',
    more: (title) => `🎬 Ещё сценка: ${title}`,
    channelPost: '📣 Слова по этой теме — в канале',
    channel: '📣 Тесты и правила — в канале',
    allDone: '👏 <b>Все сценки в чате сыграны.</b>\n\nДальше интереснее: города, диалоги и уроки ждут в приложении, а тесты и правила — в канале.',
    toastRight: '✅ Поняли!',
    toastAgain: '🤨 Słucham?',
    toastShown: 'Смотри, как это сказать',
    already: 'Эта реплика уже позади',
    expired: 'Этот разговор уже закрыт. Напиши /start — начнём новый',
    soundOff: 'Звук сейчас недоступен, попробуй чуть позже',
    failed: 'Не получилось, попробуй ещё раз через минуту',
  },
  uk: {
    hello: (name, word) => [
      `🇵🇱 Cześć${name}! 👋`,
      ...(word ? ['', word] : []),
      '',
      'Я Бобек 🦫 Давай не читати, що я вмію, а одразу поговоримо польською. Розіграємо сценку просто тут: співрозмовник говорить голосом, а відповідаєш ти — за мене. Кілька хвилин — і перша розмова твоя.',
      '',
      '<b>Як у тебе з польською?</b>',
      '',
      '🔕 Сам пишу рідко — не частіше ніж раз на три дні, і лише у справі.',
    ].join('\n'),
    again: (name) => `🎬 <b>Розмова просто в чаті</b>${name}\n\nСценка з життя: співрозмовник говорить голосом, а відповідаєш ти — за Бобека. П’ять реплік, кілька хвилин.\n\n<b>З якого рівня почнемо?</b>`,
    word: (pl, tr, n) => `📩 Тобі надіслали слово <b>${pl}</b> — ${tr}. Тут таких понад ${n}, більшість — з озвучкою.`,
    levels: { A1: '🌱 З нуля', A2: '🙂 Дещо розумію', B1: '💬 Говорю, хочу краще' },
    app: '🚀 Одразу в застосунок',
    facts: 'Що відомо',
    sheet: 'Шпаргалка',
    introHint: 'Послухай фрази — вони знадобляться. Далі розмова: репліки складаєш зі слів, а числа ловиш на слух.',
    noSound: 'Прочитай фрази вголос — вони знадобляться. Далі розмова: репліки складаєш зі слів, а числа ловиш на слух.',
    go: '🗣 Почати розмову',
    header: (title, step, total) => `${title} · репліка ${step} з ${total}`,
    you: 'Ти',
    tapWords: 'Склади відповідь зі слів. Є й зайві.',
    tapDigits: 'Набери цифрами. Слухати можна скільки завгодно.',
    hear: (who) => `🔊 ${who}`,
    sayIt: '🗣 Сказати',
    emptyWords: 'Спершу склади відповідь зі слів',
    emptyDigits: 'Спершу набери всі цифри',
    againPart: (who) => `${who} перепитує: «Słucham?» Початок правильний, далі — інакше.`,
    againNone: (who) => `${who} перепитує: «Słucham?» Спробуй почати інакше.`,
    againDial: 'Не збіглося. Послухай ще раз і набери заново.',
    first: 'Тебе зрозуміли з першого разу!',
    second: 'З другої спроби — зрозуміли!',
    shown: 'Майже. Ось як це сказати:',
    forkRight: 'Точна відповідь!',
    forkWrong: 'Розмова звернула не туди.',
    right: 'Треба було',
    listen: '🔊 Послухати відповідь',
    next: 'Далі ▶️',
    finish: '🏁 Чим усе скінчилося',
    winFirst: 'Твоя перша розмова польською!',
    winMore: 'Ще одна розмова — твоя!',
    doneFirst: 'Перша розмова позаду!',
    doneMore: 'Розмова позаду!',
    score: (pts, total) => `${pts} з ${total}`,
    perfect: 'Жодного разу не перепитали!',
    harder: 'Наступну сценку візьму складнішу.',
    good: 'Тебе зрозуміли, а це головне.',
    low: 'Навмання тут не пройти, тож кожна правильна репліка — справжня.',
    talk: 'Уся розмова:',
    talkMine: 'Твої репліки:',
    xp: (n) => `⭐ +${n} XP`,
    xpWaits: (n) => `⭐ ${n} XP уже чекають на тебе в застосунку.`,
    claim: (n) => `🚀 Забрати ${n} XP і грати`,
    open: '🚀 Відкрити POLSKI GO',
    learn: '▶️ Продовжити навчання',
    more: (title) => `🎬 Ще сценка: ${title}`,
    channelPost: '📣 Слова на цю тему — у каналі',
    channel: '📣 Тести й правила — у каналі',
    allDone: '👏 <b>Усі сценки в чаті зіграно.</b>\n\nДалі цікавіше: міста, діалоги й уроки чекають у застосунку, а тести й правила — у каналі.',
    toastRight: '✅ Зрозуміли!',
    toastAgain: '🤨 Słucham?',
    toastShown: 'Дивись, як це сказати',
    already: 'Ця репліка вже позаду',
    expired: 'Цю розмову вже закрито. Напиши /start — почнемо нову',
    soundOff: 'Звук зараз недоступний, спробуй трохи пізніше',
    failed: 'Не вийшло, спробуй ще раз за хвилину',
  },
  en: {
    hello: (name, word) => [
      `🇵🇱 Cześć${name}! 👋`,
      ...(word ? ['', word] : []),
      '',
      'I’m Bobek 🦫 Instead of reading what I can do, let’s just talk in Polish. We’ll act out a scene right here: the other person speaks out loud, and you answer for me. A couple of minutes and your first conversation is done.',
      '',
      '<b>How is your Polish?</b>',
      '',
      '🔕 I rarely write first: at most once every three days, and only when it matters.',
    ].join('\n'),
    again: (name) => `🎬 <b>A conversation right in the chat</b>${name}\n\nA scene from real life: the other person speaks out loud and you answer for Bobek. Five lines, a couple of minutes.\n\n<b>Which level shall we start with?</b>`,
    word: (pl, tr, n) => `📩 Someone sent you the word <b>${pl}</b> — ${tr}. There are over ${n} like it here, most of them with audio.`,
    levels: { A1: '🌱 From scratch', A2: '🙂 I know a little', B1: '💬 I speak, want better' },
    app: '🚀 Straight to the app',
    facts: 'What we know',
    sheet: 'Cheat sheet',
    introHint: 'Listen to the phrases, you will need them. Then you talk: you build your lines from words and catch the numbers by ear.',
    noSound: 'Read the phrases aloud, you will need them. Then you talk: you build your lines from words and catch the numbers by ear.',
    go: '🗣 Start talking',
    header: (title, step, total) => `${title} · line ${step} of ${total}`,
    you: 'You',
    tapWords: 'Build your answer from the words. Some are extra.',
    tapDigits: 'Dial the digits. Listen as many times as you like.',
    hear: (who) => `🔊 ${who}`,
    sayIt: '🗣 Say it',
    emptyWords: 'Build your answer from the words first',
    emptyDigits: 'Dial all the digits first',
    againPart: (who) => `${who} asks again: “Słucham?” The start is right, the rest is not.`,
    againNone: (who) => `${who} asks again: “Słucham?” Try a different start.`,
    againDial: 'That is not it. Listen again and dial once more.',
    first: 'Understood the first time!',
    second: 'Understood on the second try!',
    shown: 'Almost. Here is how to say it:',
    forkRight: 'Spot on!',
    forkWrong: 'The conversation took a wrong turn.',
    right: 'The right reply',
    listen: '🔊 Hear the reply',
    next: 'Next ▶️',
    finish: '🏁 How it ended',
    winFirst: 'Your first conversation in Polish!',
    winMore: 'Another conversation done!',
    doneFirst: 'First conversation behind you!',
    doneMore: 'Conversation behind you!',
    score: (pts, total) => `${pts} of ${total}`,
    perfect: 'Nobody had to ask twice!',
    harder: 'The next scene will be harder.',
    good: 'They understood you, and that is what matters.',
    low: 'You can’t guess your way through, so every line you got right is a real one.',
    talk: 'The whole conversation:',
    talkMine: 'Your lines:',
    xp: (n) => `⭐ +${n} XP`,
    xpWaits: (n) => `⭐ ${n} XP are waiting for you in the app.`,
    claim: (n) => `🚀 Take ${n} XP and play`,
    open: '🚀 Open POLSKI GO',
    learn: '▶️ Continue learning',
    more: (title) => `🎬 One more scene: ${title}`,
    channelPost: '📣 Words on this topic: our channel',
    channel: '📣 Quizzes and rules: our channel',
    allDone: '👏 <b>You have played every scene in the chat.</b>\n\nIt gets better: cities, dialogues and lessons are waiting in the app, quizzes and rules in the channel.',
    toastRight: '✅ Understood!',
    toastAgain: '🤨 Słucham?',
    toastShown: 'Here is how to say it',
    already: 'This line is already behind you',
    expired: 'This conversation is closed. Send /start to begin a new one',
    soundOff: 'Audio is unavailable right now, try again a bit later',
    failed: 'That didn’t work, try again in a minute',
  },
};
