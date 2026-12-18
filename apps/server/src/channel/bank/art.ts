/**
 * Картинки постов канала @polskigoo — свой набор, отдельно от сцен вопроса дня в боте (bot/quiz/scenes.ts) и картинок
 * карточек бота и приложения (public/channel/*.jpg). Стиль владельца 2026-12-16: яркий рисованный Бобек в городских
 * сценах, кадр 16:9 (1672×941), и квадратные карточки «Міні-правило» (1254×1254) — каждая к своему посту. «-2» — второй
 * вариант той же сцены: постов на тему больше, а картинка повторяется реже.
 * Файлы — apps/web/public/channel/posts/<имя>.jpg.
 *
 * Новая картинка: положить JPG в public/channel/posts/, добавить имя и подпись сюда, переназначить посты
 * (`node --import tsx scripts/channel-post-art.ts --write`), обновить версии (`node scripts/validate-assets.mjs --write-versions`).
 * Каталог и правила — docs/CHANNEL_ART_RU.md.
 */
import type { QuizScene } from '../../bot/quiz/scenes';

export const CHANNEL_ART = [
  'autobus',
  'bankomat',
  'basen',
  'biletomat',
  'budka',
  'ceramika',
  'dentysta',
  'dentysta-2',
  'dzialka',
  'fotobudka',
  'gory',
  'hotel',
  'hydraulik',
  'jarmark',
  'kemping',
  'kino',
  'kino-2',
  'krawcowa',
  'kregle',
  'ksiegarnia',
  'kuchnia',
  'kurs-polskiego',
  'kwiaciarnia',
  'kwiaciarnia-2',
  'lodowisko',
  'lotnisko',
  'mini-byc',
  'mini-gdzie-dokad',
  'mini-miec',
  'mini-musze-moge-chce',
  'muzeum',
  'nauka-jazdy',
  'obiad',
  'optyk',
  'park',
  'piknik',
  'poczta',
  'poczta-2',
  'praca-zdalna',
  'pralnia',
  'pralnia-2',
  'przeprowadzka',
  'rower-miejski',
  'salon-gsm',
  'segregacja',
  'sklep-odziezowy',
  'sprzatanie',
  'stadion',
  'straz-pozarna',
  'szewc',
  'szkola',
  'szkola-2',
  'taksowka',
  'teatr',
  'urodziny',
  'urzad-miasta',
  'urzad-miasta-2',
  'warsztat',
  'weterynarz',
  'wynajem',
] as const;

export type ChannelArt = (typeof CHANNEL_ART)[number];

/** Подписи для админки (выбор картинки при правке поста). */
export const CHANNEL_ART_LABELS: Record<ChannelArt, string> = {
  autobus: 'Автобус у Вавеля, Краков',
  bankomat: 'Банкомат, Краков',
  basen: 'Бассейн',
  biletomat: 'Билетный автомат на остановке, Варшава',
  budka: 'Хот-дог в киоске, Краков',
  ceramika: 'Роспись болеславецкой керамики с бабушкой',
  dentysta: 'Стоматолог',
  'dentysta-2': 'Стоматолог: осмотр в кресле (второй вариант)',
  dzialka: 'Działka: огород с бабушкой',
  fotobudka: 'Фотобудка: фото на документы',
  gory: 'Горы: поход в Татрах',
  hotel: 'Гостиница: ресепшен, Краков',
  hydraulik: 'Сантехник чинит кран на кухне',
  jarmark: 'Рождественская ярмарка, Краков',
  kemping: 'Кемпинг: палатка у моря',
  kino: 'Кино: билет и попкорн',
  'kino-2': 'Кино: попкорн в баре (второй вариант)',
  krawcowa: 'Портниха укорачивает джинсы',
  kregle: 'Боулинг с друзьями',
  ksiegarnia: 'Книжный магазин',
  kuchnia: 'Домашняя кухня: варим суп',
  'kurs-polskiego': 'Курс польского для взрослых',
  kwiaciarnia: 'Цветочный магазин',
  'kwiaciarnia-2': 'Цветочный магазин (второй вариант)',
  lodowisko: 'Каток на рождественской ярмарке, Варшава (зимняя)',
  lotnisko: 'Аэропорт Гданьска: регистрация и багаж',
  'mini-byc': 'Карточка «Міні-правило: być» (к своему посту)',
  'mini-gdzie-dokad': 'Карточка «Міні-правило: gdzie / dokąd» (к своему посту)',
  'mini-miec': 'Карточка «Міні-правило: mieć» (к своему посту)',
  'mini-musze-moge-chce': 'Карточка «Міні-правило: muszę / mogę / chcę» (к своему посту)',
  muzeum: 'Музей: корона и доспехи',
  'nauka-jazdy': 'Урок вождения: машина «L», Вроцлав',
  obiad: 'Обед в столовой: пироги и борщ',
  optyk: 'Оптика: примеряет очки, Варшава',
  park: 'Парк: кормит уток',
  piknik: 'Пикник у озера, Мазуры',
  poczta: 'Почта: посылка и письмо',
  'poczta-2': 'Почта: посылка (второй вариант)',
  'praca-zdalna': 'Кафе с ноутбуком: работа и учёба',
  pralnia: 'Прачечная',
  'pralnia-2': 'Прачечная (второй вариант)',
  przeprowadzka: 'Переезд: коробки и ключи от новой квартиры',
  'rower-miejski': 'Городской велосипед, Варшава',
  'salon-gsm': 'Салон связи: SIM-карта',
  segregacja: 'Сортировка мусора',
  'sklep-odziezowy': 'Магазин одежды: зимняя куртка',
  sprzatanie: 'Уборка двора с соседями',
  stadion: 'Стадион: болеем за Польшу',
  'straz-pozarna': 'Пожарная часть: экскурсия к пожарным',
  szewc: 'Сапожник чинит кроссовок',
  szkola: 'Урок польского в классе',
  'szkola-2': 'Урок польского в классе (второй вариант)',
  taksowka: 'Такси',
  teatr: 'Театр: перед спектаклем',
  urodziny: 'День рождения: торт и подарки',
  'urzad-miasta': 'Urząd Miasta: заполняет заявление',
  'urzad-miasta-2': 'Urząd Miasta: окошко, где подписать (второй вариант)',
  warsztat: 'Автосервис: замена шин, Варшава',
  weterynarz: 'Ветеринар',
  wynajem: 'Ключи от съёмной квартиры',
};

/**
 * Картинки, которые раскладка (scripts/channel-post-art.ts) сама не ставит: рождественская ярмарка и каток на ярмарке —
 * зимние, весной смотрелись бы странно (каток — у своих зимних постов `soon`, posts-6.ts); карточки «Міні-правило» — текст
 * правила на картинке, только к своему посту.
 */
export const CHANNEL_ART_MANUAL: ReadonlySet<ChannelArt> = new Set<ChannelArt>(['jarmark', 'lodowisko', 'mini-byc', 'mini-gdzie-dokad', 'mini-miec', 'mini-musze-moge-chce']);

export const isChannelArt = (value: unknown): value is ChannelArt => typeof value === 'string' && (CHANNEL_ART as readonly string[]).includes(value);

/** Путь для botImageUrl: картинки канала лежат в public/channel и отдаются как /channel/posts/<имя>.jpg?v=<хэш>. */
export const channelArtFile = (art: ChannelArt) => `channel/posts/${art}.jpg`;

/**
 * Свои посты владельца, сохранённые до 2026-12-16, хранят сцену бота (QuizScene). Чтобы и они вышли в новом стиле,
 * сцена заменяется ближайшей по смыслу картинкой канала.
 */
export const ART_FOR_SCENE: Record<QuizScene, ChannelArt> = {
  'bar-mleczny': 'budka',
  biuro: 'praca-zdalna',
  cukiernia: 'kuchnia',
  lidl: 'sklep-odziezowy',
  'lotnisko-lot': 'lotnisko',
  mieszkanie: 'wynajem',
  pierniki: 'jarmark',
  pierogarnia: 'budka',
  pkp: 'biletomat',
  przychodnia: 'dentysta-2',
  'recepcja-narty': 'hotel',
  'stop-cafe': 'praca-zdalna',
  tramwaj: 'autobus',
  urzad: 'urzad-miasta',
  'warszawa-starowka': 'park',
  zapiekanki: 'budka',
};
