/**
 * «Карточки бота» (docs/specs/2026-11-24-engagement-design.md): одно сообщение бота в день — возвращение, новичок, миссия
 * недели приходят вместо вопроса дня. Здесь: включить / выключить, «как увидит игрок» и «прислать себе», отчёт по видам со сторожем
 * «отпугиваем?» (выключили карточки и заблокировали бота за 48 часов), мост «вопрос дня → разминка», первый урок новичков.
 */
import { useState } from 'react';
import { api } from './api';
import { Funnel } from './charts';
import { useFeedback } from './feedback';
import { Badge, Card, DataTable, Empty, LoadError, PageHeader, Segmented, Skeleton, fmt, useLoad, type Col } from './ui';

type Kind = 'start' | 'newcomer' | 'comeback' | 'mission' | 'channel';
type Lang = 'ru' | 'uk' | 'en';
type KindStats = { sent: number; delivered: number; opened: number; studiedSameDay: number; optedOut48h: number; blocked48h: number };
type Preview = { text: string; buttons: string[]; imageUrl: string; variants: { text: string; imageUrl: string }[] };
type Overview = {
  state: { enabled: boolean; channel: boolean; lesson: boolean };
  days: number;
  kinds: Record<Kind, KindStats>;
  bridge: { answered: number; warmupStarted: number; warmupFinished: number };
  firstLesson: { opened: number; answered1: number; reached4: number; finished: number; dropAt: { index: number; type: string; n: number }[] };
  chatLesson: {
    people: { started: number; asked: number; finished: number; entered: number; finishedEntered: number };
    lessons: { started: number; finished: number; avgScore: number | null; perfect: number; max: number };
    scenes: { id: string; title: string; level: string; started: number; finished: number }[];
    moves: { id: string; task: string; n: number; first: number; failed: number; verdict: 'easy' | 'hard' }[];
  };
  previews: Record<Lang, Record<Kind, Preview>>;
};

// Правила 2026-11-25 (владелец: «чтобы люди, которые не заходят в игру или нажали только «Старт», зашли в игру»).
const KINDS: { kind: Kind; title: string; when: string }[] = [
  { kind: 'start', title: 'Нажал «Старт», в игру не заходил', when: 'после 1, 3 и 7 дней от «Старта» (в ближайший день отправки), потом раз в неделю — всего не больше 3' },
  { kind: 'comeback', title: 'Возвращение', when: 'после 3, 7, 14 и 30 дней без занятий (в ближайший день отправки), дальше раз в месяц; с 7-го дня — подарок 50 злотков' },
  { kind: 'newcomer', title: 'Новичок', when: 'зашёл в игру, урок не прошёл: после 1, 3 и 7 дней (в ближайший день отправки), потом раз в неделю — всего не больше 3' },
  { kind: 'mission', title: 'Миссия недели', when: 'в выходные (пт–вс), не чаще раза в неделю — активным игрокам, которые 14 дней не открывали миссий' },
  // 2026-12-14, владелец: «чтобы бот каждому отправил одно сообщение с предложением подписаться на канал, если уроки не интересны».
  { kind: 'channel', title: 'Канал с уроками (разово)', when: 'один раз каждому, кто с нами 3+ дня и ещё не в канале (бот проверяет подписку перед отправкой), в ближайший день отправки; и тем, кому вопросы на паузе. Свой переключатель' },
];
const TYPE_NAMES: Record<string, string> = {
  WORD_TRANSLATION: 'перевод слова', PICTURE_WORD: 'слово по картинке', LISTENING: 'аудирование', MATCH_PAIRS: 'пары', FILL_GAP: 'вставка слова',
  DICTATION: 'диктант', READING: 'чтение', SENTENCE_TRANSLATION: 'перевод предложения', BUILD_SENTENCE: 'сборка предложения', PRONUNCIATION: 'произношение',
  DIALOGUE: 'диалог', SITUATION: 'ситуация', WORD_ORDER: 'порядок слов', FIND_ERROR: 'найди ошибку', ODD_ONE_OUT: 'лишнее слово',
};
const pct = (a: number, b: number) => (b ? `${Math.round((a * 100) / b)} %` : '—');
/** Доля выключивших или заблокировавших бота выше 5 % — красным: карточки, похоже, отпугивают. */
const alarm = (a: number, b: number) => b > 0 && a / b > 0.05;
const TEST_KEY = 'pg_admin_test_recipient';
const readTest = () => {
  try {
    return localStorage.getItem(TEST_KEY) ?? '';
  } catch {
    return '';
  }
};
const saveTest = (v: string) => {
  try {
    localStorage.setItem(TEST_KEY, v);
  } catch {
    /* приватное окно */
  }
};

type Row = KindStats & { kind: Kind; title: string };

export function EngageCards({ superadmin }: { superadmin: boolean }) {
  const [days, setDays] = useState(30);
  const [lang, setLang] = useState<Lang>('ru');
  /** Какой вариант карточки открыт (листается ‹ ›; «Прислать себе» шлёт его же). */
  const [pick, setPick] = useState<Record<Kind, number>>({ start: 0, newcomer: 0, comeback: 0, mission: 0, channel: 0 });
  const flip = (kind: Kind, n: number, step: number) => setPick((p) => ({ ...p, [kind]: (p[kind] + step + n) % n }));
  const { data: o, error, loading, reload } = useLoad(() => api<Overview>(`/engage?days=${days}`), [days]);
  const { confirm, run, ask, toast } = useFeedback();

  const setEnabled = async (enabled: boolean) => {
    const ok = await confirm(
      enabled
        ? { title: 'Включить карточки бота?', body: 'Бот по-прежнему пишет человеку одно сообщение раз в 3 дня: карточка приходит вместо вопроса дня. Тем, кто сегодня был в игре, карточки не приходят.', confirm: 'Включить' }
        : { title: 'Выключить карточки бота?', body: 'Со следующей минуты всем снова приходит только вопрос дня.', confirm: 'Выключить', danger: true },
    );
    if (ok && (await run(() => api('/engage/state', { method: 'PATCH', body: { enabled } }), enabled ? 'Карточки включены' : 'Карточки выключены'))) reload();
  };
  const setChannel = async (channel: boolean) => {
    const ok = await confirm(
      channel
        ? { title: 'Включить приглашение в канал?', body: 'Каждый, кто с нами 3+ дня и ещё не в канале, один раз получит приглашение вместо вопроса дня (в свой день отправки).', confirm: 'Включить' }
        : { title: 'Выключить приглашение в канал?', body: 'Кому приглашение ещё не ушло — не получат его, пока не включите снова.', confirm: 'Выключить', danger: true },
    );
    if (ok && (await run(() => api('/engage/state', { method: 'PATCH', body: { channel } }), channel ? 'Приглашение в канал включено' : 'Приглашение в канал выключено'))) reload();
  };
  const setLesson = async (lesson: boolean) => {
    const ok = await confirm(
      lesson
        ? { title: 'Включить разговор в чате?', body: 'Новичок после /start сразу выберет уровень и сыграет сценку: собеседник говорит голосом, ответ собирают из слов.', confirm: 'Включить' }
        : { title: 'Выключить разговор в чате?', body: 'Новички снова увидят обычное приветствие со списком возможностей. Начатые разговоры можно закончить.', confirm: 'Выключить', danger: true },
    );
    if (ok && (await run(() => api('/engage/state', { method: 'PATCH', body: { lesson } }), lesson ? 'Разговор в чате включён' : 'Разговор в чате выключен'))) reload();
  };
  const sendMe = async (kind: Kind, variant: number) => {
    let who = readTest();
    if (!who) {
      const v = await ask({ title: 'Прислать себе', label: 'Ваш Telegram ID или @username', confirm: 'Отправить', placeholder: '@username' });
      if (!v) return;
      who = v;
    }
    try {
      await api('/engage/test', { body: { who, kind, lang, variant } });
      saveTest(who);
      toast('Карточка отправлена');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  if (error) return <LoadError error={error} retry={reload} />;
  const rows: Row[] = o ? KINDS.map((k) => ({ ...o.kinds[k.kind], kind: k.kind, title: k.title })) : [];
  const cols: Col<Row>[] = [
    { key: 'title', label: 'Карточка', render: (r) => <b>{r.title}</b> },
    { key: 'sent', label: 'Отправлено', render: (r) => fmt(r.sent), align: 'right' },
    { key: 'delivered', label: 'Дошло', render: (r) => fmt(r.delivered), align: 'right' },
    { key: 'opened', label: 'Открыли', render: (r) => `${fmt(r.opened)} · ${pct(r.opened, r.delivered)}`, align: 'right' },
    { key: 'studied', label: 'Занимались в тот же день', render: (r) => `${fmt(r.studiedSameDay)} · ${pct(r.studiedSameDay, r.delivered)}`, align: 'right' },
    { key: 'opted', label: 'Выключили за 48 ч', render: (r) => <Badge tone={alarm(r.optedOut48h, r.delivered) ? 'red' : 'gray'}>{`${fmt(r.optedOut48h)} · ${pct(r.optedOut48h, r.delivered)}`}</Badge> },
    { key: 'blocked', label: 'Заблокировали за 48 ч', render: (r) => <Badge tone={alarm(r.blocked48h, r.delivered) ? 'red' : 'gray'}>{`${fmt(r.blocked48h)} · ${pct(r.blocked48h, r.delivered)}`}</Badge> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Карточки бота"
        subtitle="Одно сообщение в день: «Старт», возвращение, новичок или миссия недели приходят вместо вопроса дня — чтобы люди зашли в игру"
        actions={<Segmented label="Период" value={days} onChange={setDays} options={[[7, '7 дней'], [30, '30 дней'], [90, '90 дней']]} />}
      />

      <Card title={o ? `Карточки бота: ${o.state.enabled ? 'включены' : 'выключены'}` : 'Карточки бота'} subtitle="Пока выключены, всем приходит только вопрос дня">
        {!o ? (
          <Skeleton className="h-10" />
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={o.state.enabled ? 'green' : 'gray'} data-engage-state={o.state.enabled ? 'on' : 'off'}>
              {o.state.enabled ? 'Включены' : 'Выключены'}
            </Badge>
            {superadmin ? (
              <button className={o.state.enabled ? 'btn-d' : 'btn-p'} data-engage-toggle onClick={() => void setEnabled(!o.state.enabled)}>
                {o.state.enabled ? 'Выключить' : 'Включить'}
              </button>
            ) : (
              <span className="text-sm text-slate-400">Включает главный администратор</span>
            )}
          </div>
        )}
      </Card>

      <Card title={o ? `Приглашение в канал: ${o.state.channel ? 'включено' : 'выключено'}` : 'Приглашение в канал'} subtitle="Разовое сообщение «канал с уроками польского + секретная миссия за подписку». Не зависит от карточек выше">
        {!o ? (
          <Skeleton className="h-10" />
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={o.state.channel ? 'green' : 'gray'} data-engage-channel-state={o.state.channel ? 'on' : 'off'}>
              {o.state.channel ? 'Включено' : 'Выключено'}
            </Badge>
            {superadmin ? (
              <button className={o.state.channel ? 'btn-d' : 'btn-p'} data-engage-channel-toggle onClick={() => void setChannel(!o.state.channel)}>
                {o.state.channel ? 'Выключить' : 'Включить'}
              </button>
            ) : (
              <span className="text-sm text-slate-400">Включает главный администратор</span>
            )}
          </div>
        )}
      </Card>

      <Card title={o ? `Разговор в чате: ${o.state.lesson ? 'включён' : 'выключен'}` : 'Разговор в чате'} subtitle="Новичок после /start сразу говорит по-польски: уровень, шпаргалка со звуком, сценка из пяти реплик. Тесты и правила остаются в канале. Посмотреть самому: ссылка t.me/<бот>?start=lekcja" data-chat-lesson>
        {!o ? (
          <Skeleton className="h-40" />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={o.state.lesson ? 'green' : 'gray'} data-chat-lesson-state={o.state.lesson ? 'on' : 'off'}>
                {o.state.lesson ? 'Включён' : 'Выключен'}
              </Badge>
              {superadmin ? (
                <button className={o.state.lesson ? 'btn-d' : 'btn-p'} data-chat-lesson-toggle onClick={() => void setLesson(!o.state.lesson)}>
                  {o.state.lesson ? 'Выключить' : 'Включить'}
                </button>
              ) : (
                <span className="text-sm text-slate-400">Включает главный администратор</span>
              )}
            </div>
            {o.chatLesson.lessons.started === 0 ? (
              <Empty>За период никто не начинал.</Empty>
            ) : (
              <>
                <Funnel
                  steps={[
                    { label: 'Новичок выбрал уровень', value: o.chatLesson.people.started },
                    { label: 'Начал разговор', value: o.chatLesson.people.asked, base: o.chatLesson.people.started },
                    { label: 'Договорил до конца', value: o.chatLesson.people.finished, base: o.chatLesson.people.started },
                    { label: 'Договорил и вошёл в приложение', value: o.chatLesson.people.finishedEntered, base: o.chatLesson.people.started },
                  ]}
                />
                <p className="text-sm text-slate-400">
                  Всего разговоров: {fmt(o.chatLesson.lessons.started)}, закончено {fmt(o.chatLesson.lessons.finished)}
                  {o.chatLesson.lessons.avgScore !== null && ` · в среднем ${o.chatLesson.lessons.avgScore.toFixed(1).replace('.', ',')} из ${o.chatLesson.lessons.max} очков, без ошибок — ${fmt(o.chatLesson.lessons.perfect)}`}
                </p>
                <p className="text-sm text-slate-400">
                  {o.chatLesson.scenes.filter((s) => s.started).map((s) => `${s.title} (${s.level}): ${fmt(s.finished)} из ${fmt(s.started)}`).join(' · ')}
                </p>
                {o.chatLesson.moves.length > 0 && (
                  <ul className="space-y-1 text-sm" data-chat-lesson-moves>
                    {o.chatLesson.moves.map((q) => (
                      <li key={q.id}>
                        <Badge tone="red">{q.verdict === 'easy' ? 'слишком лёгкий' : 'слишком трудный'}</Badge> {q.task} — с первого раза {Math.round(q.first * 100)} %, не вышло у {Math.round(q.failed * 100)} % из {fmt(q.n)}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </Card>

      <Card title="Как увидит игрок" subtitle="Образцы с примерными цифрами. У каждой карточки несколько вариантов текста и картинки: человек и день выбирают один" actions={<Segmented label="Язык" value={lang} onChange={setLang} options={[['ru', 'RU'], ['uk', 'UK'], ['en', 'EN']]} />}>
        {!o ? (
          <Skeleton className="h-64" />
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            {KINDS.map((k) => {
              const pv = o.previews[lang][k.kind];
              const n = Math.max(1, pv.variants?.length ?? 1);
              const i = pick[k.kind] % n;
              const cur = pv.variants?.[i] ?? pv;
              return (
                <figure key={k.kind} className="overflow-hidden rounded-2xl border border-white/10 bg-white/5" data-engage-preview={k.kind}>
                  <img src={cur.imageUrl} alt="" className="aspect-square w-full object-cover" loading="lazy" />
                  <figcaption className="space-y-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-400">{k.title}</div>
                      {n > 1 && (
                        <div className="flex items-center gap-1" data-engage-flip={k.kind}>
                          <button type="button" className="btn-s min-h-8 min-w-8 px-2" aria-label={`${k.title}: предыдущий вариант`} onClick={() => flip(k.kind, n, -1)}>
                            ‹
                          </button>
                          <span className="min-w-14 text-center text-xs tabular-nums text-slate-300" aria-live="polite" data-engage-variant>
                            {i + 1} из {n}
                          </span>
                          <button type="button" className="btn-s min-h-8 min-w-8 px-2" aria-label={`${k.title}: следующий вариант`} onClick={() => flip(k.kind, n, 1)}>
                            ›
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="whitespace-pre-line text-sm leading-snug">{cur.text}</p>
                    <div className="space-y-1.5">
                      {pv.buttons.map((b) => (
                        <div key={b} className="rounded-lg bg-sky-500/15 px-2 py-1.5 text-center text-xs font-bold text-sky-200">
                          {b}
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-slate-400">Когда: {k.when}</p>
                    <button className="btn-s w-full" onClick={() => void sendMe(k.kind, i)}>
                      {n > 1 ? `Прислать себе вариант ${i + 1}` : 'Прислать себе'}
                    </button>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        )}
      </Card>

      <Card title="Как сработали" subtitle={`за ${days} дн. · красным — больше 5 % выключили или заблокировали бота: стоит выключить и разобраться`} data-engage-kinds>
        <DataTable cols={cols} rows={o ? rows : null} rowKey={(r) => r.kind} loading={loading && !o} caption="Карточки бота по видам" />
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Мост: вопрос дня → разминка" subtitle="после ответа первая кнопка — разминка на 5 заданий в игре">
          {!o ? (
            <Skeleton className="h-32" />
          ) : o.bridge.answered ? (
            <Funnel
              steps={[
                { label: 'Ответили на вопрос дня', value: o.bridge.answered },
                { label: 'Открыли разминку', value: o.bridge.warmupStarted, base: o.bridge.answered },
                { label: 'Закончили разминку', value: o.bridge.warmupFinished, base: o.bridge.answered },
              ]}
            />
          ) : (
            <Empty>За период на вопрос дня ещё не отвечали.</Empty>
          )}
        </Card>
        <Card title="Первый урок новичков: где бросают" subtitle="первый урок зарегистрированных за период (новичку — короткая версия)">
          {!o ? (
            <Skeleton className="h-32" />
          ) : o.firstLesson.opened ? (
            <div className="space-y-3">
              <Funnel
                steps={[
                  { label: 'Открыли первый урок', value: o.firstLesson.opened },
                  { label: 'Ответили на 1-е задание', value: o.firstLesson.answered1, base: o.firstLesson.opened },
                  { label: 'Дошли до 4-го задания', value: o.firstLesson.reached4, base: o.firstLesson.opened },
                  { label: 'Закончили урок', value: o.firstLesson.finished, base: o.firstLesson.opened },
                ]}
              />
              {o.firstLesson.dropAt.length > 0 && (
                <div className="text-sm">
                  <div className="mb-1 font-bold">Чаще всего уходят</div>
                  <ul className="space-y-1 text-slate-300">
                    {o.firstLesson.dropAt.map((d) => (
                      <li key={`${d.index}-${d.type}`}>
                        на задании №{d.index + 1} ({TYPE_NAMES[d.type] ?? d.type}) — {fmt(d.n)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <Empty>За период новички ещё не открывали уроков.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}
