import type { Motive } from '../routine';

export const thoughts: Record<Motive, Record<'ru' | 'uk' | 'en', string>> = {
  water: {
    ru: 'Земля подсохла. Пора полить цветок!',
    uk: 'Земля підсохла. Час полити квітку!',
    en: 'The soil is dry. Time to water my plant!',
  },
  lounge: {
    ru: 'Вытяну лапы и немного отдохну.',
    uk: 'Витягну лапи й трохи відпочину.',
    en: 'Time to put my feet up for a bit.',
  },
  plan: {
    ru: 'В какой город поедем дальше?',
    uk: 'До якого міста поїдемо далі?',
    en: 'Which city should we visit next?',
  },
  bedtime: {
    ru: 'Завтра рано вставать. Доброй ночи!',
    uk: 'Завтра рано вставати. На добраніч!',
    en: 'Early start tomorrow. Good night!',
  },
  wake: { ru: 'Как там сегодня за окном?', uk: 'Що там сьогодні за вікном?', en: 'What’s it like outside today?' },
  hungry: {
    ru: 'Живот урчит. Пора перекусить!',
    uk: 'Живіт бурчить. Час перекусити!',
    en: 'My tummy’s rumbling. Snack time!',
  },
  breakfast: {
    ru: 'Начну утро с завтрака.',
    uk: 'Почну ранок зі сніданку.',
    en: 'Let’s start the day with breakfast.',
  },
  lunch: {
    ru: 'Уже полдень! Пора обедать.',
    uk: 'Уже полудень! Час обідати.',
    en: 'It’s noon already! Time for lunch.',
  },
  dinner: {
    ru: 'Ужин готов. Как вкусно пахнет!',
    uk: 'Вечеря готова. Як смачно пахне!',
    en: 'Dinner’s ready. Smells delicious!',
  },
  tired: {
    ru: 'Сил мало. Вздремну немного.',
    uk: 'Сил обмаль. Трохи подрімаю.',
    en: 'I’m running low on energy. Quick nap!',
  },
  stretch: { ru: 'Лапы затекли. Разомнусь!', uk: 'Лапи затерпли. Розімнуся!', en: 'My paws need a stretch!' },
  focus: {
    ru: 'Хочу выучить пару польских слов.',
    uk: 'Хочу вивчити кілька польських слів.',
    en: 'I want to learn a few Polish words.',
  },
  break: {
    ru: 'Дам глазам отдохнуть от экрана.',
    uk: 'Дам очам відпочити від екрана.',
    en: 'My eyes need a screen break.',
  },
  fun: { ru: 'Хочу побить свой рекорд!', uk: 'Хочу побити свій рекорд!', en: 'Let’s beat my high score!' },
  build: {
    ru: 'А если добавить ещё одну башню?',
    uk: 'А якщо додати ще одну вежу?',
    en: 'What if I add another tower?',
  },
  decorate: {
    ru: 'На этой ветке не хватает шарика.',
    uk: 'На цій гілці бракує кульки.',
    en: 'This branch could use a bauble.',
  },
  quiet: { ru: 'Ещё одну главу перед сном…', uk: 'Ще один розділ перед сном…', en: 'One more chapter before bed…' },
  sip: { ru: 'Согрею лапы о кружку чая.', uk: 'Зігрію лапи об горнятко чаю.', en: 'A cup of tea will warm my paws.' },
  freshAir: {
    ru: 'Посмотрю, что там на улице.',
    uk: 'Гляну, що там надворі.',
    en: 'I wonder what’s happening outside.',
  },
  story: {
    ru: 'Интересно, чем закончится история.',
    uk: 'Цікаво, чим закінчиться історія.',
    en: 'I wonder how the story ends.',
  },
  nap: {
    ru: 'После обеда так клонит в сон…',
    uk: 'Після обіду так хочеться спати…',
    en: 'Feeling sleepy after lunch…',
  },
  reward: {
    ru: 'Цель дня выполнена. Можно поиграть!',
    uk: 'Ціль дня виконано. Можна пограти!',
    en: 'Daily goal reached. Game time!',
  },
};
