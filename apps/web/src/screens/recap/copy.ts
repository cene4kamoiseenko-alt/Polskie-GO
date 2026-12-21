/**
 * Тексты отрывного календаря «Мой год». Лежат рядом с экраном, а не в общих словарях: нужны месяц в году и не должны
 * утяжелять старт приложения. Формы слов — [1, 2–4, 5+] (русский, украинский, польский) и [1, остальные] (английский).
 * В русском и украинском — без прошедшего времени про игрока: пол мы не знаем.
 */
import type { I18n, RecapStyle } from '@polski-go/shared';

const t = (uk: string, ru: string, en: string): I18n => ({ uk, ru, en });

export const COPY = {
  close: t('Закрити', 'Закрыть', 'Close'),
  sheetOf: t('Листок {n} з {total}', 'Листок {n} из {total}', 'Page {n} of {total}'),
  tear: t('Відірвати листок', 'Оторвать листок', 'Tear off the page'),
  back: t('Повернути листок', 'Вернуть листок', 'Put the page back'),
  cover: t('{name}, це твій відривний календар за рік. Кожен листок — одна твоя цифра.', '{name}, это твой отрывной календарь за год. Каждый листок — одна твоя цифра.', '{name}, this is your tear-off calendar for the year. Every page holds one number of yours.'),
  coverHint: t('Потягни листок убік або натисни кнопку.', 'Потяни листок в сторону или нажми кнопку.', 'Pull the page aside or press the button.'),
  days1: t('Один день — і календар уже почато.', 'Один день — и календарь уже начат.', 'One day, and the calendar has begun.'),
  days: t('Стільки днів цього року в тебе була польська. Найдовша серія: {n}.', 'Столько дней в этом году у тебя был польский. Самая длинная серия: {n}.', 'That is how many days you spent with Polish this year. Your longest streak: {n}.'),
  best: t('Найсильніший день року: {bits}.', 'Самый сильный день года: {bits}.', 'Your strongest day of the year: {bits}.'),
  proverb: t('Без труда нема плода.', 'Без труда не вытащишь и рыбку из пруда.', 'No pain, no gain.'),
  trains: t('Це як {n} доїхати потягом з Варшави до Кракова.', 'Это как {n} доехать на поезде из Варшавы в Краков.', 'Enough for {n} by train from Warsaw to Kraków.'),
  pie: t('За цей час саме спечеться szarlotka, польський яблучний пиріг.', 'За это время как раз испечётся szarlotka, польский яблочный пирог.', 'Just long enough to bake a szarlotka, the Polish apple pie.'),
  coffee: t('Це чашка кави й один pączek. Непоганий початок.', 'Это чашка кофе и один pączek. Неплохое начало.', 'That is a cup of coffee and one pączek. Not a bad start.'),
  hour: t('Найчастіше Бобек чекає на тебе близько {h}:00.', 'Чаще всего Бобек ждёт тебя около {h}:00.', 'Bobek usually expects you around {h}:00.'),
  words: t('Стільки нових слів тепер із тобою. Натисни на будь-яке й послухай.', 'Столько новых слов теперь с тобой. Нажми на любое и послушай.', 'That is how many new words you carry now. Tap one to hear it.'),
  nut: t('Одне слово опиралося найдовше. Вгадаєш яке?', 'Одно слово сопротивлялось дольше всех. Угадаешь какое?', 'One word held out the longest. Can you guess which?'),
  nutYes: t('Так, це воно! Помилок із ним: {n}. І все одно воно вже майже твоє.', 'Да, это оно! Ошибок с ним: {n}. И всё равно оно уже почти твоё.', 'That is the one! Mistakes with it: {n}. And still, it is almost yours.'),
  nutNo: t('Ні, це {w}. Помилок із ним: {n}. Хитре слово.', 'Нет, это {w}. Ошибок с ним: {n}. Хитрое слово.', 'No, it is {w}. Mistakes with it: {n}. A sly one.'),
  cities: t('Тут пройдено твої уроки. Штемпель — за складений іспит.', 'Здесь пройдены твои уроки. Штемпель — за сданный экзамен.', 'You finished lessons here. A postmark means a passed exam.'),
  who: t('Рік пораховано. За віконцем — хто ти в польській.', 'Год посчитан. За окошком — кто ты в польском.', 'The year is counted. Behind the window is who you are in Polish.'),
  door: t('Відчинити', 'Открыть', 'Open'),
  next: t('Мій листок', 'Мой листок', 'My page'),
  send: t('Надіслати другові', 'Отправить другу', 'Send to a friend'),
  story: t('В історію', 'В историю', 'Add to story'),
  home: t('На головну', 'На главную', 'Home'),
  learn: t('Вчитися далі', 'Учиться дальше', 'Keep learning'),
  left: t('До кінця року ще {n}: цифри можуть підрости.', 'До конца года ещё {n}: цифры могут подрасти.', '{n} left this year: the numbers can still grow.'),
  done: t('Рік закрито. Побачимось у новому!', 'Год закрыт. Увидимся в новом!', 'The year is closed. See you in the new one!'),
  empty: t('Листків за {year} рік ще немає. Один урок — і з’явиться перший.', 'Листков за {year} год пока нет. Один урок — и появится первый.', 'No pages for {year} yet. One lesson and the first will appear.'),
  emptyDone: t('За {year} рік листків немає. Новий календар починається зараз.', 'За {year} год листков нет. Новый календарь начинается сейчас.', 'There are no pages for {year}. The new calendar starts now.'),
} satisfies Record<string, I18n>;

/** Почему именно этот образ: {n} — число из ответа сервера (Recap.why). */
export const WHY: Record<RecapStyle, I18n> = {
  obiezyswiat: t('Міст на маршруті: {n}. Валізу можна не розпаковувати.', 'Городов на маршруте: {n}. Чемодан можно не разбирать.', 'Cities on your route: {n}. No point unpacking the suitcase.'),
  husarz: t('Днів поспіль: {n}. Таку оборону не проб’єш.', 'Дней подряд: {n}. Такую оборону не пробить.', 'Days in a row: {n}. Nothing breaks that line.'),
  sowa: t('{n}% занять починаються після 22:00. Місто спить, а в тебе польська.', '{n}% занятий начинаются после 22:00. Город спит, а у тебя польский.', '{n}% of your sessions start after 10 pm. The city sleeps, you do Polish.'),
  ptaszek: t('{n}% занять починаються до 9:00. Спершу польська, потім кава.', '{n}% занятий начинаются до 9:00. Сначала польский, потом кофе.', '{n}% of your sessions start before 9 am. Polish first, coffee second.'),
  lowca: t('Нових слів за рік: {n}. Жодне не втекло.', 'Новых слов за год: {n}. Ни одно не ушло.', 'New words this year: {n}. Not one got away.'),
  wirtuoz: t('Правильних відповідей: {n}%. Чисто, як по нотах.', 'Верных ответов: {n}%. Чисто, как по нотам.', 'Correct answers: {n}%. Every note in tune.'),
  bobr: t('Вправ за рік: {n}. Гребля росте по колоді, мова — по вправі.', 'Упражнений за год: {n}. Плотина растёт по брёвнышку, язык — по упражнению.', 'Exercises this year: {n}. A dam grows log by log, a language one exercise at a time.'),
  smialek: t('Почати — найважче, і це вже позаду.', 'Начать — самое трудное, и это уже позади.', 'Starting is the hardest part, and it is behind you.'),
};

export const FORMS = {
  streak: { uk: ['день', 'дні', 'днів'], ru: ['день', 'дня', 'дней'], en: ['day', 'days'] },
  lesson: { uk: ['урок', 'уроки', 'уроків'], ru: ['урок', 'урока', 'уроков'], en: ['lesson', 'lessons'] },
  word: { uk: ['нове слово', 'нові слова', 'нових слів'], ru: ['новое слово', 'новых слова', 'новых слов'], en: ['new word', 'new words'] },
  time: { uk: ['раз', 'рази', 'разів'], ru: ['раз', 'раза', 'раз'], en: ['trip', 'trips'] },
} as const;

/** Польский на самих листках: крупный заголовок страницы всегда на языке, который учат. */
export const PL = {
  days: ['dzień z polskim', 'dni z polskim', 'dni z polskim'],
  hours: ['godzina nauki', 'godziny nauki', 'godzin nauki'],
  minutes: ['minuta nauki', 'minuty nauki', 'minut nauki'],
  words: ['nowe słowo', 'nowe słowa', 'nowych słów'],
  cities: ['miasto na trasie', 'miasta na trasie', 'miast na trasie'],
  streak: ['dzień z rzędu', 'dni z rzędu', 'dni z rzędu'],
  proverb: 'Bez pracy nie ma kołaczy.',
} as const;
export const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
/** Родительный: «14 grudnia» — так дату пишут на листке. */
export const MONTHS_GEN = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
export const WEEKDAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
export const WEEK_SHORT = ['pn', 'wt', 'śr', 'cz', 'pt', 'so', 'nd'];
