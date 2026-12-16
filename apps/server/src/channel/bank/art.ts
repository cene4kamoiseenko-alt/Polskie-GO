/**
 * Картинки постов канала @polskigoo — свой набор, отдельно от сцен вопроса дня в боте (bot/quiz/scenes.ts) и картинок
 * карточек бота и приложения (public/channel/*.jpg). Стиль владельца 2026-12-16: яркий рисованный Бобек в городских
 * сценах, кадр 16:9 (1672×941), и квадратные карточки «Міні-правило» (1254×1254) — каждая к своему посту.
 * Файлы — apps/web/public/channel/posts/<имя>.jpg.
 *
 * Новая картинка: положить JPG в public/channel/posts/, добавить имя и подпись сюда, переназначить посты
 * (`node --import tsx scripts/channel-post-art.ts --write`), обновить версии (`node scripts/validate-assets.mjs --write-versions`).
 * Каталог и правила — docs/CHANNEL_ART_RU.md.
 */
import type { QuizScene } from '../../bot/quiz/scenes';

export const CHANNEL_ART = [
  'bankomat',
  'biletomat',
  'budka',
  'fotobudka',
  'jarmark',
  'kino',
  'kwiaciarnia',
  'mini-byc',
  'mini-gdzie-dokad',
  'mini-miec',
  'mini-musze-moge-chce',
  'obiad',
  'park',
  'poczta',
  'praca-zdalna',
  'pralnia',
  'rower-miejski',
  'salon-gsm',
  'segregacja',
  'sklep-odziezowy',
  'sprzatanie',
  'szkola',
  'taksowka',
  'weterynarz',
] as const;

export type ChannelArt = (typeof CHANNEL_ART)[number];

/** Подписи для админки (выбор картинки при правке поста). */
export const CHANNEL_ART_LABELS: Record<ChannelArt, string> = {
  bankomat: 'Банкомат, Краков',
  biletomat: 'Билетный автомат на остановке, Варшава',
  budka: 'Хот-дог в киоске, Краков',
  fotobudka: 'Фотобудка: фото на документы',
  jarmark: 'Рождественская ярмарка, Краков',
  kino: 'Кино: билет и попкорн',
  kwiaciarnia: 'Цветочный магазин',
  'mini-byc': 'Карточка «Міні-правило: być» (к своему посту)',
  'mini-gdzie-dokad': 'Карточка «Міні-правило: gdzie / dokąd» (к своему посту)',
  'mini-miec': 'Карточка «Міні-правило: mieć» (к своему посту)',
  'mini-musze-moge-chce': 'Карточка «Міні-правило: muszę / mogę / chcę» (к своему посту)',
  obiad: 'Обед в столовой: пироги и борщ',
  park: 'Парк: кормит уток',
  poczta: 'Почта: посылка и письмо',
  'praca-zdalna': 'Кафе с ноутбуком: работа и учёба',
  pralnia: 'Прачечная',
  'rower-miejski': 'Городской велосипед, Варшава',
  'salon-gsm': 'Салон связи: SIM-карта',
  segregacja: 'Сортировка мусора',
  'sklep-odziezowy': 'Магазин одежды: зимняя куртка',
  sprzatanie: 'Уборка двора с соседями',
  szkola: 'Урок польского в классе',
  taksowka: 'Такси',
  weterynarz: 'Ветеринар',
};

/**
 * Картинки, которые раскладка (scripts/channel-post-art.ts) сама не ставит: рождественская ярмарка — сезонная, весной
 * смотрелась бы странно; карточки «Міні-правило» — текст правила на картинке, только к своему посту.
 */
export const CHANNEL_ART_MANUAL: ReadonlySet<ChannelArt> = new Set<ChannelArt>(['jarmark', 'mini-byc', 'mini-gdzie-dokad', 'mini-miec', 'mini-musze-moge-chce']);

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
  cukiernia: 'jarmark',
  lidl: 'sklep-odziezowy',
  'lotnisko-lot': 'taksowka',
  mieszkanie: 'sprzatanie',
  pierniki: 'jarmark',
  pierogarnia: 'budka',
  pkp: 'biletomat',
  przychodnia: 'weterynarz',
  'recepcja-narty': 'sklep-odziezowy',
  'stop-cafe': 'praca-zdalna',
  tramwaj: 'biletomat',
  urzad: 'fotobudka',
  'warszawa-starowka': 'park',
  zapiekanki: 'budka',
};
