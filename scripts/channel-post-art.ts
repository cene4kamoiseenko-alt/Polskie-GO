/**
 * Картинки постов канала: каждому посту запаса — картинка из CHANNEL_ART (apps/server/src/channel/bank/art.ts) по теме текста.
 *
 *   node --import tsx scripts/channel-post-art.ts           # показать раскладку, файлы не меняются
 *   node --import tsx scripts/channel-post-art.ts --write   # записать картинки в posts-*.ts
 *
 * Как выбирается:
 *  1. посты с темой в заголовке («на пошті», «у ресторані») — картинка вручную (OVERRIDES);
 *  2. остальные — по словам темы картинки в тексте поста (польские примеры и объяснение, TOPICS): побеждает картинка
 *     с наибольшим числом совпадений, но у картинки не больше CAP постов, чтобы канал не повторялся;
 *  3. посты без темы (чистая грамматика, вимова) — наименее занятым картинкам.
 * Картинки CHANNEL_ART_MANUAL (ярмарка, карточки «Міні-правило») сами не ставятся; пост, у которого такая картинка уже
 * стоит, её сохраняет. Раскладка одна и та же при каждом запуске. Новая картинка: добавить её в CHANNEL_ART (art.ts) и
 * слова темы сюда, запустить с --write.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CHANNEL_POSTS } from '../apps/server/src/channel/bank';
import { CHANNEL_ART, CHANNEL_ART_MANUAL, type ChannelArt } from '../apps/server/src/channel/bank/art';

/**
 * Слова темы. «слово» — начало слова (poczt → poczta, poczcie), «слово=» — слово целиком, «два слова» — фраза.
 * Польские и украинские формы: в постах польские примеры и украинское объяснение.
 */
const TOPICS: Record<ChannelArt, string[]> = {
  autobus: ['autobus', 'tramwaj', 'przystan', 'jechać', 'jadę', 'jedzie', 'jeżdż', 'jeździ', 'pasażer', 'wysiad', 'wsiad', 'ustąp', 'miejsce', 'przesiad', 'linia=', 'linii', 'автобус', 'трамва', 'зупинк', 'їхати', 'їду', 'пасажир'],
  bankomat: ['bankomat', 'pieniądz', 'pieniędzy', 'gotówk', 'złot', 'zł=', 'grosz', 'konto', 'bank=', 'banku', 'kredyt', 'pożycz', 'rachun', 'wypłac', 'płacić', 'płacę', 'zapłac', 'reszt', 'drobn', 'karta=', 'kartą', 'kartę', 'гроші', 'грош', 'банк', 'готівк', 'картк', 'рахун'],
  basen: ['basen', 'pływa', 'woda', 'wody', 'kąpiel', 'ręcznik', 'plaż', 'morze', 'morza', 'lato', 'latem', 'upał', 'ciało', 'басейн', 'плава', 'вода', 'пляж', 'море', 'літо', 'спек', 'тіло'],
  biletomat: ['bilet', 'pociąg', 'dworzec', 'dworc', 'peron', 'skasow', 'kontroler', 'квиток', 'поїзд', 'вокзал'],
  budka: ['hot dog', 'zapiekan', 'jedzeni', 'zjeść', 'jeść', 'jem=', 'głodn', 'kanapk', 'na wynos', 'smaczn', 'pyszn', 'frytk', 'kebab', 'chleb', 'bułk', 'kawa', 'kawę', 'herbat', 'їж', 'їсти', 'смачн', 'кав'],
  ceramika: ['ceramik', 'bolesław', 'glin', 'kubek', 'kubk', 'filiżank', 'dzban', 'misk', 'półmis', 'malow', 'wzór', 'wzor', 'rękodzieł', 'керамік', 'глин', 'горнят', 'посуд', 'візерун'],
  'dentysta-2': [],
  dzialka: ['działk', 'działc', 'ogród', 'ogrod', 'grządk', 'sadzi', 'podlew', 'konewk', 'chwast', 'pomidor', 'altank', 'дач', 'город', 'грядк', 'садити', 'бур’ян'],
  dentysta: ['dentyst', 'stomatolog', 'ząb', 'zęb', 'plomb', 'szczotecz', 'uśmiech', 'зуб', 'стоматолог', 'пломб', 'усміш'],
  fotobudka: ['zdjęci', 'fotograf', 'biometr', 'dokument', 'paszport', 'dowód', 'dowodu', 'фото', 'документ', 'паспорт'],
  gory: ['gór', 'góry', 'szlak', 'wędr', 'tatr', 'zakopan', 'schronisk', 'wycieczk', 'wakacj', 'podróż', 'natur', 'las=', 'lesie', 'гор', 'гори', 'похід', 'подорож', 'канікул', 'природ'],
  hotel: ['hotel', 'recepcj', 'pokój', 'pokoju', 'nocleg', 'rezerw', 'walizk', 'śniadani', 'doba', 'готел', 'бронюван', 'валіз', 'сніданок'],
  hydraulik: ['hydraulik', 'kran=', 'kranu', 'ciekn', 'zlew', 'rura', 'rury', 'awari', 'zalać', 'zalał', 'łazienk', 'prysznic', 'elektryk', 'сантехнік', 'кран', 'тече', 'труб', 'аварі'],
  jarmark: ['święt', 'wigili', 'choink', 'boże narodzenie', 'gwiazdk', 'mikołaj', 'piernik', 'jarmark', 'grudni', 'grudzień', 'opłat', 'kolęd', 'sylwest', 'nowy rok', 'prezent', 'życzeni', 'різдв', 'свят', 'ялинк', 'подарун', 'грудн'],
  kemping: ['namiot', 'kemping', 'camping', 'biwak', 'śpiwór', 'śpiwor', 'karimat', 'latark', 'ognisk', 'komar', 'намет', 'кемпінг', 'спальник', 'вогнищ', 'комар'],
  kino: ['kino', 'kina=', 'kinie', 'film', 'seans', 'serial', 'oglądać', 'ogląda', 'bajk', 'кіно', 'фільм', 'серіал', 'дивит'],
  'kino-2': [],
  krawcowa: ['krawc', 'krawiec', 'skróci', 'zwęzi', 'poszerz', 'nogawk', 'szyć', 'uszyć', 'zszyć', 'przyszy', 'guzik', 'igł', 'nitk', 'przymiark', 'кравч', 'кравц', 'вкорот', 'ґудзик', 'гудзик', 'шити', 'пришит'],
  kregle: ['kręgl', 'grać', 'gramy', 'gra=', 'zabaw', 'wygra', 'przegra', 'impreza', 'imprez', 'rozrywk', 'super', 'fajn', 'гра=', 'грати', 'вигра', 'розваг', 'клас'],
  ksiegarnia: ['książk', 'książek', 'czyta', 'księgar', 'bibliotek', 'gazet', 'czasopism', 'słownik', 'powieść', 'autor', 'zdanie', 'zdaniem', 'книж', 'книг', 'чита', 'бібліотек', 'газет', 'журнал', 'словник', 'думк'],
  kuchnia: ['kuchni', 'kuchnia', 'gotow', 'gotuj', 'garn', 'przepis', 'zup', 'warzyw', 'ziemniak', 'kroi', 'piec', 'ciasto', 'ciasta', 'sałat', 'ogór', 'кухн', 'готува', 'варит', 'рецепт', 'суп', 'овоч', 'тісто', 'салат'],
  'kurs-polskiego': ['kurs=', 'kursie', 'kursu', 'kursy=', 'lektor', 'cudzoziem', 'obcokrajow', 'nie rozumiem', 'powtórzy', 'wolniej', 'poziom', 'certyfikat', 'курс=', 'курси', 'курсах', 'іноземц', 'повтор', 'повільн'],
  kwiaciarnia: ['kwiat', 'kwiaciar', 'bukiet', 'róż', 'tulip', 'gratul', 'kocham', 'randk', 'квіт', 'букет', 'вітаю'],
  'kwiaciarnia-2': [],
  lodowisko: [],
  lotnisko: ['lotnisk', 'samolot', 'lot=', 'lotu', 'odpraw', 'bagaż', 'nadbagaż', 'odlot', 'przylot', 'wylot', 'pokład', 'linie lotnicze', 'аеропорт', 'літак', 'рейс', 'багаж', 'посадк'],
  'mini-byc': [],
  'mini-gdzie-dokad': [],
  'mini-miec': [],
  'mini-musze-moge-chce': [],
  muzeum: ['muzeum', 'muzeów', 'zabyt', 'histori', 'król', 'zamek', 'zamku', 'wystaw', 'obraz', 'zwiedza', 'przewodnik', 'pomnik', 'pamiątk', 'музей', 'історі', 'король', 'замок', 'виставк', 'екскурс', 'пам’ят'],
  'nauka-jazdy': ['prawo jazdy', 'prawa jazdy', 'szkoła jazdy', 'szkole jazdy', 'instruktor', 'kierowc', 'kierownic', 'jazd', 'egzaminator', 'manewr', 'zdałem', 'zdałam', 'oblał', 'водій', 'водін', 'інструктор', 'керм', 'права='],
  obiad: ['obiad', 'pierog', 'zup', 'barszcz', 'mięs', 'ziemniak', 'kotlet', 'restaurac', 'bar=', 'stołówk', 'kelner', 'zamów', 'danie', 'deser', 'smacznego', 'talerz', 'обід', 'вареник', 'борщ', 'ресторан', 'їдальн', 'замов', 'страв'],
  optyk: ['optyk', 'optycz', 'okular', 'soczewk', 'wzrok', 'oko=', 'oka=', 'oczy=', 'oczu', 'oczami', 'ślep', 'окуляр', 'лінз', 'зір=', 'зору', 'очі=', 'очей', 'око='],
  park: ['park', 'spacer', 'kaczk', 'ławk', 'słońc', 'pogod', 'weekend', 'odpoczyw', 'odpocząć', 'jezior', 'przyjaci', 'koleżank', 'kolega=', 'znajom', 'парк', 'прогулян', 'погод', 'вихідн', 'друз', 'подруг'],
  piknik: ['piknik', 'jezior', 'mazur', 'koc=', 'kocu', 'grill', 'majówk', 'żaglów', 'nad morze', 'nad jezior', 'пікнік', 'озер'],
  poczta: ['poczt', 'przesyłk', 'paczk', 'paczkomat', 'list=', 'listu', 'listy=', 'znaczek', 'kurier', 'adres', 'koperta', 'kopert', 'wysłać', 'wysyła', 'odebrać', 'odbior', 'пошт', 'посилк', 'лист=', 'листа', 'адрес', 'кур\'єр'],
  'poczta-2': [],
  'praca-zdalna': ['prac', 'biur', 'szef', 'spotkani', 'zebrani', 'mail', 'komputer', 'laptop', 'zdaln', 'projekt', 'umow', 'urlop', 'wypłat', 'pensj', 'firm', 'klient', 'kawiar', 'робот', 'офіс', 'начальник', 'колег'],
  pralnia: ['pral', 'prać', 'pranie', 'pierz', 'proszek', 'brudn', 'czyst', 'susz', 'żelazk', 'prasow', 'pościel', 'ręcznik', 'skarpet', 'plam', 'прал', 'прання', 'брудн', 'чист', 'білизн', 'рушник', 'шкарпет'],
  'pralnia-2': [],
  przeprowadzka: ['przeprowadz', 'karton', 'pudł', 'parapetówk', 'wprowadz', 'wyprowadz', 'nowe mieszkanie', 'nowym mieszkaniu', 'переїзд', 'переїха', 'коробк', 'новосілл'],
  'rower-miejski': ['rower', 'ścieżk', 'kask', 'sport', 'trening', 'trenuj', 'biega', 'ulic', 'przejść', 'skrzyżow', 'miasto', 'mieście', 'centrum', 'велосипед', 'спорт', 'тренуван', 'вулиц', 'місто', 'міст'],
  'salon-gsm': ['telefon', 'sim=', 'internet', 'abonament', 'zadzwo', 'dzwoni', 'dzwonię', 'sms', 'wiadomoś', 'aplikacj', 'smartfon', 'numer', 'doładow', 'operator', 'wifi', 'wi-fi', 'ładowar', 'телефон', 'дзвон', 'інтернет', 'номер', 'повідомлен', 'застосун'],
  segregacja: ['śmieci', 'segreg', 'odpad', 'butelk', 'plastik', 'szkło', 'szkła', 'makulatur', 'kosz=', 'kosza', 'koszu', 'wyrzuc', 'recykl', 'ekolog', 'сміт', 'пляшк', 'сортув', 'викин'],
  'sklep-odziezowy': ['ubra', 'ubiór', 'kurtk', 'buty', 'butów', 'sweter', 'swetr', 'rozmiar', 'przymierz', 'czapk', 'szalik', 'rękawicz', 'spodni', 'koszul', 'sukienk', 'zimno', 'zimą', 'zima=', 'mróz', 'mroz', 'ciepł', 'sklep', 'kupić', 'kupuj', 'kupię', 'kasa=', 'kasie', 'promocj', 'одяг', 'куртк', 'взутт', 'розмір', 'холод', 'магазин', 'купит'],
  sprzatanie: ['sąsiad', 'sprząt', 'porządk', 'pomóc', 'pomoc', 'pomagam', 'wolontar', 'podwórk', 'blok=', 'bloku', 'osiedl', 'wspóln', 'babci', 'babcia', 'dziadek', 'dziadk', 'rodzin', 'dzieci', 'dziecko', 'сусід', 'прибира', 'допомог', 'бабус', 'дідус', 'родин', 'діт'],
  stadion: ['mecz', 'stadion', 'kibic', 'piłk', 'gol=', 'bramk', 'drużyn', 'reprezentac', 'wygrali', 'kibicuj', 'głowa do góry', 'dasz radę', 'матч', 'стадіон', 'вболів', 'футбол', 'команд'],
  'straz-pozarna': ['straż', 'strażak', 'pożar', 'gaśnic', 'pali się', 'ratunk', 'na pomoc', 'karetk', 'pogotowi', 'alarm', 'dym=', 'dymu', 'пожеж', 'вогнегасн', 'рятуй', 'швидк', 'екстрен'],
  szewc: ['szewc', 'szewsk', 'podeszw', 'obcas', 'flek', 'zelów', 'sznurówk', 'napraw', 'шевц', 'шевець', 'підошв', 'каблук', 'полагод'],
  szkola: ['szkoł', 'szkol', 'lekcj', 'nauczyciel', 'uczeń', 'ucznia', 'uczniów', 'klas', 'zeszyt', 'egzamin', 'nauk', 'uczyć', 'uczę', 'studi', 'uczelni', 'liter', 'alfabet', 'przedszkol', 'школ', 'вчител', 'урок', 'учн', 'іспит', 'навчан', 'літер', 'садоч'],
  'szkola-2': [],
  taksowka: ['taksówk', 'taxi', 'kierowc', 'samochod', 'samochód', 'auto=', 'auta=', 'podwieźć', 'podwiez', 'zawieźć', 'parking', 'korek', 'korki', 'skręć', 'prosto', 'w lewo', 'w prawo', 'таксі', 'водій', 'машин', 'праворуч', 'ліворуч'],
  teatr: ['teatr', 'spektakl', 'sztuk', 'przedstawieni', 'aktor', 'scen', 'kurtyn', 'widowni', 'opera', 'oper=', 'premier', 'balet', 'антракт', 'театр', 'вистав', 'сцен', 'актор', 'опер'],
  urodziny: ['urodzin', 'tort', 'świeczk', 'solenizant', 'imienin', 'sto lat', 'wszystkiego najlepszego', 'niespodziank', 'день народження', 'торт', 'іменин', 'свічк', 'сюрприз'],
  'urzad-miasta': ['urząd', 'urzęd', 'urzędzie', 'wniosek', 'wniosk', 'karta pobytu', 'karty pobytu', 'pesel', 'formularz', 'zameldow', 'meldun', 'okienk', 'podpis', 'pieczątk', 'zaświadcz', 'numerek', 'urzędnik', 'уженд', 'установ', 'заяв', 'анкет', 'довідк', 'віконц', 'підпис'],
  'urzad-miasta-2': [],
  warsztat: ['warsztat', 'mechanik', 'opon', 'wulkaniz', 'przegląd', 'serwis', 'silnik', 'hamul', 'zepsu', 'stuka', 'механік', 'шин', 'автосервіс', 'техогляд', 'двигун'],
  weterynarz: ['weteryn', 'zwierz', 'pies', 'psa=', 'psem', 'psy=', 'kot=', 'kota', 'koty=', 'kotek', 'chory', 'chora', 'boli', 'bolą', 'lekarz', 'lekarstw', 'zdrow', 'przychodni', 'apteka', 'apteki', 'aptece', 'szczepi', 'тварин', 'собак', 'кіт', 'кішк', 'ветерин', 'лікар', 'хвор', 'болить', 'аптек', 'здоров'],
  wynajem: ['wynaj', 'najm', 'mieszkani', 'mieszkam', 'czynsz', 'kaucj', 'właściciel', 'klucz', 'umeblow', 'kawalerk', 'dywan', 'kanapa', 'оренд', 'квартир', 'власник', 'ключ'],
};

/** Посты, у которых уже стоит ручная картинка (своя карточка «Міні-правило», ярмарка), её сохраняют. */
const KEEP = CHANNEL_POSTS.filter((p) => CHANNEL_ART_MANUAL.has(p.image));
const AUTO_ART = CHANNEL_ART.filter((a) => !CHANNEL_ART_MANUAL.has(a));
/** Второй вариант сцены («-2») — те же слова темы, что у первого. */
for (const a of CHANNEL_ART) if (a.endsWith('-2')) TOPICS[a] = TOPICS[a.slice(0, -2) as ChannelArt];

const CAP = Math.ceil((CHANNEL_POSTS.length - KEEP.length) / AUTO_ART.length) + 2;

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').toLowerCase();
const words = (t: string) => t.match(/[\p{L}'-]+/gu) ?? [];

function score(html: string, keys: string[]): number {
  const t = text(html);
  const ws = words(t);
  const joined = ` ${ws.join(' ')} `;
  let s = 0;
  for (const k of keys) {
    let n: number;
    if (k.includes(' ')) n = joined.split(` ${k}`).length - 1;
    else if (k.endsWith('=')) n = ws.filter((w) => w === k.slice(0, -1)).length;
    else n = ws.filter((w) => w.startsWith(k)).length;
    s += Math.min(n, 3);
  }
  return s;
}

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const scored = CHANNEL_POSTS.map((p) => {
  const s = CHANNEL_ART.map((a) => ({ a, s: score(p.html, TOPICS[a]) })).sort((x, y) => y.s - x.s || hash(`${p.id}|${x.a}`) - hash(`${p.id}|${y.a}`));
  return { p, s, best: s[0].s, margin: s[0].s - s[1].s };
});

/**
 * Посты, у которых тема видна по заголовку, — картинка вручную (ключевые слова здесь ошибаются: «у ресторані» с ценами
 * ушёл бы на банкомат). Поликлиника — у стоматолога (второй вариант), аптека — пока ветеринар: картинок врача и аптеки в
 * новом стиле ещё нет.
 */
const OVERRIDES: Record<string, ChannelArt> = {
  'ch-p-niche-bank': 'bankomat', 'ch-p-pron-liczby': 'bankomat', 'ch-p-niche-podatki': 'bankomat',
  'ch-p-niche-pociag': 'biletomat', 'ch-p-rule-isc-chodzic': 'autobus', 'ch-p-ff-pamiatka': 'muzeum', 'ch-p-native-zachwyt': 'kregle',
  'ch-p-niche-restauracja': 'obiad', 'ch-p-native-przy-stole': 'obiad', 'ch-p-ff-kuchnia': 'kuchnia', 'ch-p-ff-ciasto': 'kuchnia',
  'ch-p-niche-urzad': 'urzad-miasta', 'ch-p-ff-rzad': 'urzad-miasta', 'ch-p-niche-zus': 'urzad-miasta-2',
  'ch-p-native-gratulacje': 'kwiaciarnia-2', 'ch-p-ff-slub': 'kwiaciarnia', 'ch-p-native-komplementy': 'kwiaciarnia',
  'ch-p-native-zaproszenie': 'kwiaciarnia-2', 'ch-p-native-zyczenia': 'urodziny',
  'ch-p-native-pogoda': 'park', 'ch-p-native-weekend': 'dzialka', 'ch-p-ff-mecz': 'stadion', 'ch-p-native-pocieszanie': 'stadion',
  'ch-p-niche-poczta': 'poczta', 'ch-p-ff-pismo': 'ksiegarnia', 'ch-p-native-opinia': 'ksiegarnia', 'ch-p-niche-magazyn': 'poczta-2',
  'ch-p-niche-umowa': 'praca-zdalna', 'ch-p-ff-praca': 'praca-zdalna', 'ch-p-niche-praca-szukam': 'praca-zdalna',
  'ch-p-niche-it': 'praca-zdalna',
  'ch-p-ff-lustro': 'pralnia',
  'ch-p-niche-silownia': 'basen', 'ch-p-ff-cialo': 'basen', 'ch-p-rule-przedrostki': 'rower-miejski',
  'ch-p-ff-szkola': 'szkola-2', 'ch-p-niche-szkola': 'szkola', 'ch-p-niche-przedszkole': 'szkola-2', 'ch-p-pron-alfabet': 'szkola',
  'ch-p-native-telefon': 'salon-gsm',
  'ch-p-ff-dom': 'wynajem',
  'ch-p-ff-zakupy': 'sklep-odziezowy', 'ch-p-ff-zywnosc': 'sklep-odziezowy', 'ch-p-ff-ubrania': 'krawcowa',
  'ch-p-ff-uroda': 'sklep-odziezowy', 'ch-p-niche-fryzjer': 'sklep-odziezowy',
  'ch-p-ff-osiedle': 'sprzatanie', 'ch-p-niche-awaria': 'hydraulik', 'ch-p-niche-wynajem': 'wynajem',
  'ch-p-niche-budowa': 'sprzatanie',
  'ch-p-niche-auto': 'nauka-jazdy', 'ch-p-niche-lotnisko': 'lotnisko', 'ch-p-ff-wypadek': 'warsztat', 'ch-p-niche-hotel': 'hotel',
  'ch-p-niche-weterynarz': 'weterynarz', 'ch-p-niche-przychodnia': 'dentysta-2', 'ch-p-niche-apteka': 'weterynarz',
  'ch-p-niche-dentysta': 'dentysta',
  // Посты к картинкам 2026-12-18 (posts-6.ts).
  'ch-p-niche-szewc': 'szewc', 'ch-p-native-naprawa': 'szewc', 'ch-p-native-fachowiec': 'hydraulik',
  'ch-p-niche-piknik': 'piknik', 'ch-p-rule-nad-morzem': 'piknik', 'ch-p-niche-optyk': 'optyk', 'ch-p-native-oko': 'optyk',
  'ch-p-niche-przeprowadzka': 'przeprowadzka', 'ch-p-native-parapetowka': 'przeprowadzka', 'ch-p-niche-warsztat': 'warsztat',
  'ch-p-niche-nauka-jazdy': 'nauka-jazdy', 'ch-p-niche-ceramika': 'ceramika', 'ch-p-ff-naczynia': 'ceramika',
  'ch-p-niche-urodziny': 'urodziny',
  // Посты к картинкам 2026-12-18, вторая партия (posts-7.ts).
  'ch-p-niche-straz': 'straz-pozarna', 'ch-p-native-ratunku': 'straz-pozarna', 'ch-p-niche-teatr': 'teatr', 'ch-p-ff-teatr': 'teatr',
  'ch-p-niche-kemping': 'kemping', 'ch-p-native-namiot': 'kemping', 'ch-p-native-na-lekcji': 'kurs-polskiego',
  'ch-p-niche-kurs': 'kurs-polskiego', 'ch-p-native-okienko': 'urzad-miasta-2', 'ch-p-niche-krawcowa': 'krawcowa',
  'ch-p-niche-dzialka': 'dzialka', 'ch-p-native-dentysta': 'dentysta-2', 'ch-p-native-odprawa': 'lotnisko',
};

const count = new Map<ChannelArt, number>(CHANNEL_ART.map((a) => [a, 0]));
const pick = new Map<string, { art: ChannelArt; why: string }>();
for (const p of KEEP) {
  pick.set(p.id, { art: p.image, why: 'своя' });
  count.set(p.image, count.get(p.image)! + 1);
}
for (const [id, art] of Object.entries(OVERRIDES)) {
  if (!CHANNEL_POSTS.some((p) => p.id === id)) throw new Error(`OVERRIDES: нет поста ${id}`);
  if (pick.has(id)) throw new Error(`OVERRIDES: у ${id} своя картинка`);
  pick.set(id, { art, why: 'вручную' });
  count.set(art, count.get(art)! + 1);
}
// Остальные: сначала самые уверенные — у кого тема ярче и отрыв больше.
for (const x of [...scored].sort((a, b) => b.best - a.best || b.margin - a.margin || a.p.id.localeCompare(b.p.id))) {
  if (pick.has(x.p.id)) continue;
  const top = x.s.find((c) => c.s > 0 && !CHANNEL_ART_MANUAL.has(c.a) && count.get(c.a)! < CAP);
  if (!top) continue;
  pick.set(x.p.id, { art: top.a, why: `тема (${top.s})` });
  count.set(top.a, count.get(top.a)! + 1);
}
// Посты без темы — наименее занятым картинкам.
for (const x of scored) {
  if (pick.has(x.p.id)) continue;
  const art = [...AUTO_ART].sort((a, b) => count.get(a)! - count.get(b)! || hash(`${x.p.id}|${a}`) - hash(`${x.p.id}|${b}`))[0];
  pick.set(x.p.id, { art, why: 'без темы' });
  count.set(art, count.get(art)! + 1);
}

for (const a of CHANNEL_ART) {
  const ids = CHANNEL_POSTS.filter((p) => pick.get(p.id)!.art === a);
  console.log(`\n${a} — ${ids.length}`);
  for (const p of ids) console.log(`  ${pick.get(p.id)!.why.padEnd(10)} ${p.id}  ${text(p.html).split('\n')[0].trim().slice(0, 70)}`);
}

if (process.argv.includes('--write')) {
  const dir = resolve(import.meta.dirname, '../apps/server/src/channel/bank');
  let changed = 0;
  for (const f of readdirSync(dir).filter((n) => /^posts-\d+\.ts$/.test(n))) {
    const file = resolve(dir, f);
    const src = readFileSync(file, 'utf8');
    const out = src.replace(/^(  p\('([^']+)', '[^']+', ')([^']+)(')/gm, (m, head: string, id: string, _old: string, tail: string) => {
      const art = pick.get(id)?.art;
      if (!art) throw new Error(`нет картинки для ${id}`);
      if (pick.get(id)!.why === 'своя') return m;
      changed++;
      return `${head}${art}${tail}`;
    });
    writeFileSync(file, out);
  }
  const expected = CHANNEL_POSTS.length - KEEP.length;
  if (changed !== expected) throw new Error(`записано ${changed} из ${expected}`);
  console.log(`\nзаписано: ${changed} постов`);
}
