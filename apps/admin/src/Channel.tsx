/**
 * «Канал» (1.0, этап 4; docs/specs/2026-11-23-channel-autopost-design.md). Автопостинг в @polskigoo:
 * 2 теста и 1 пост в день, ничего не выходит без одобрения владельца (кнопки в боте или здесь).
 *  • Шапка: включён ли автопостинг, предупреждения (Telegram не привязан, запас кончается, ошибка Telegram).
 *  • Настройки: время предпросмотра и слотов, привязка Telegram владельца (код «/kanal КОД» на 10 минут).
 *  • Не вышли и перенесённые: посты прошлых дней, которые можно перенести (или уже перенесены) на новое время.
 *  • План на 14 дней: карточки «в виде поста», одобрить / пропустить / другой / изменить / перенести / свой пост.
 *  • Переходы: сколько людей впервые пришло по кнопке под постами (метка tg_channel).
 *  • История: опубликованное со ссылками на пост в канале.
 * Менять может только суперадмин (сервер проверяет сам).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api';
import { useFeedback } from './feedback';
import { Badge, Card, DataTable, Empty, Field, LoadError, PageHeader, Skeleton, cx, shortDay, useLoad, type Col, type Tone } from './ui';

type Slot = 'test1' | 'post' | 'test2';
type Status = 'planned' | 'approved' | 'published' | 'skipped' | 'missed' | 'failed';
type TestContent = { kind: 'test'; id: string; question: string; options: string[]; explanation: string; level: string | null };
type PostContent = { kind: 'post'; id: string; html: string; image: string; rubric: string | null };
type PlanItem = {
  day: string;
  slot: Slot;
  time: string;
  outDay: string;
  moved: boolean;
  status: Status;
  itemId: string;
  own: boolean;
  edited: boolean;
  rubric: string | null;
  content: TestContent | PostContent | null;
  imageUrl: string | null;
  previewSent: boolean;
  error: string | null;
  publishedAt: number | null;
  link: string | null;
  editable: boolean;
  movable: boolean;
};
type Overview = {
  settings: { enabled: boolean; preview: string; times: Record<Slot, string>; owner: { linked: boolean; name: string | null }; botError: string | null; botErrorAt: number | null };
  channel: string;
  scenes: { id: string; label: string; imageUrl: string }[];
  stock: { days: number; daysWithPlan: number; free: Record<Slot, number> };
  visits: { week: number; total: number; app: number; lesson: number };
  warnings: string[];
  plan: PlanItem[];
  carried: PlanItem[];
  history: { day: string; slot: Slot; publishedAt: number | null; link: string | null; title: string }[];
};

const SLOTS: Slot[] = ['test1', 'post', 'test2'];
const SLOT_NAME: Record<Slot, string> = { test1: 'Тест A2–B1', post: 'Пост', test2: 'Тест B2–C1' };
const STATUS: Record<Status, [string, Tone]> = {
  planned: ['ждёт одобрения', 'gold'],
  approved: ['одобрен', 'green'],
  published: ['вышел', 'sky'],
  skipped: ['пропущен', 'gray'],
  missed: ['не вышел — не одобрен', 'gray'],
  failed: ['ошибка Telegram', 'red'],
};
const WEEKDAY = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('ru', { weekday: 'short', timeZone: 'UTC' });
const stripTags = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const stamp = (ms: number) => new Date(ms).toLocaleString('ru-RU', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Пост так, как его увидят в канале: тест — вопрос и варианты (верный отмечен только здесь), пост — картинка и подпись. */
function PostView({ item }: { item: PlanItem }) {
  const c = item.content;
  if (!c) return <p className="text-sm text-slate-500">Пост не найден в запасе.</p>;
  if (c.kind === 'test') {
    return (
      <div className="rounded-2xl bg-[#d7e6f2] p-3" data-channel-test>
        <div className="rounded-2xl bg-white px-3.5 py-2.5 text-[13px] leading-snug text-[#111827] shadow-sm">
          <p className="font-bold">{c.question}</p>
          <ul className="mt-2 space-y-1">
            {c.options.map((o, i) => (
              <li key={i} className={cx('rounded-lg border px-2 py-1', i === 0 ? 'border-[#1e8449] bg-[#eafaf1]' : 'border-[#d1d5db]')}>
                {i === 0 ? '✅ ' : ''}
                {o}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-[#4b5563]">💡 {c.explanation}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-2xl bg-[#d7e6f2] p-3" data-channel-post>
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
        {item.imageUrl && <img src={item.imageUrl} alt="" className="block w-full" loading="lazy" />}
        <div className="whitespace-pre-wrap break-words px-3.5 py-2.5 text-[13px] leading-snug text-[#111827]">{stripTags(c.html)}</div>
      </div>
    </div>
  );
}

/** Правка или свой пост: тест — вопрос, 2–4 варианта (первый — верный), пояснение; пост — подпись HTML и картинка. */
function Editor({ item, own, scenes, onDone }: { item: PlanItem; own: boolean; scenes: Overview['scenes']; onDone: () => void }) {
  const { toast } = useFeedback();
  const test = item.slot !== 'post';
  const c = own ? null : item.content;
  const [question, setQuestion] = useState(c?.kind === 'test' ? c.question : '');
  const [options, setOptions] = useState<string[]>(c?.kind === 'test' ? c.options : ['', '', '', '']);
  const [explanation, setExplanation] = useState(c?.kind === 'test' ? c.explanation : '');
  const [html, setHtml] = useState(c?.kind === 'post' ? c.html : '');
  const [image, setImage] = useState(c?.kind === 'post' ? c.image : scenes[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const opts = options.map((o) => o.trim()).filter(Boolean);
  const save = async () => {
    setBusy(true);
    try {
      const content = test ? { question: question.trim(), options: opts, explanation: explanation.trim() } : { html: html.trim(), image };
      if (own) await api(`/channel/plan/${item.day}/${item.slot}`, { method: 'PUT', body: content });
      else await api(`/channel/plan/${item.day}/${item.slot}`, { method: 'PATCH', body: { content } });
      toast(own ? 'Свой пост сохранён и одобрен' : 'Изменено и одобрено');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="mt-3 space-y-2"
      data-channel-editor
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {test ? (
        <>
          <Field label={`Вопрос (${question.length}/300)`} wide>
            <textarea className="inp min-h-[70px] w-full" maxLength={300} value={question} onChange={(e) => setQuestion(e.target.value)} />
          </Field>
          {options.map((o, i) => (
            <Field key={i} label={i === 0 ? 'Верный вариант' : `Вариант ${i + 1}${i >= 2 ? ' (можно оставить пустым)' : ''}`} wide>
              <input className="inp w-full" maxLength={100} value={o} onChange={(e) => setOptions(options.map((x, j) => (j === i ? e.target.value : x)))} />
            </Field>
          ))}
          <Field label={`Пояснение после ответа (${explanation.length}/200)`} wide>
            <textarea className="inp min-h-[60px] w-full" maxLength={200} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
          </Field>
        </>
      ) : (
        <>
          <Field label="Подпись (HTML Telegram: <b>, <i>, <u>, <s>, <a>, <code>; до 1024 знаков без тегов)" wide>
            <textarea className="inp min-h-[180px] w-full font-mono text-xs" value={html} onChange={(e) => setHtml(e.target.value)} />
          </Field>
          <Field label="Картинка" wide>
            <select className="inp" value={image} onChange={(e) => setImage(e.target.value)} data-channel-image>
              {scenes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            {scenes.find((s) => s.id === image) && (
              <img src={scenes.find((s) => s.id === image)!.imageUrl} alt="" className="mt-2 block w-full max-w-sm rounded-xl" loading="lazy" data-channel-image-preview />
            )}
          </Field>
        </>
      )}
      <div className="flex gap-2">
        <button className="btn-p" disabled={busy || (test ? !question.trim() || opts.length < 2 : !html.trim())}>
          {busy ? 'Сохраняю…' : own ? 'Сохранить свой пост' : 'Сохранить и одобрить'}
        </button>
        <button type="button" className="btn-s" onClick={onDone}>
          Отмена
        </button>
      </div>
    </form>
  );
}

/** Ближайшее удобное время для переноса: через час по Варшаве, до пяти минут. */
function soonWarsaw(): { day: string; time: string } {
  const at = new Date(Math.ceil((Date.now() + 3600_000) / 300_000) * 300_000);
  const [day, time] = at.toLocaleString('sv-SE', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).split(' ');
  return { day, time };
}

/** Перенос поста: день и время по Варшаве; перенос — это и одобрение. */
function Mover({ item, onDone }: { item: PlanItem; onDone: () => void }) {
  const { toast } = useFeedback();
  const [start] = useState(soonWarsaw);
  const [day, setDay] = useState(item.status === 'missed' ? start.day : item.outDay);
  const [time, setTime] = useState(item.status === 'missed' ? start.time : item.time);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/channel/plan/${item.day}/${item.slot}`, { method: 'PATCH', body: { move: { day, time } } });
      toast(`Перенесено: выйдет ${shortDay(day)} в ${time}`);
      onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="mt-3"
      data-channel-mover
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <Field label="День">
          <input type="date" className="inp" required min={start.day} value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Field label="Время (Варшава)">
          <input type="time" className="inp" required value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <p className="mt-1.5 text-xs text-slate-500">Пост будет одобрен и выйдет сам в это время.</p>
      <div className="mt-2 flex gap-2">
        <button className="btn-p" disabled={busy || !day || !time}>
          {busy ? 'Переношу…' : 'Перенести'}
        </button>
        <button type="button" className="btn-s" onClick={onDone}>
          Отмена
        </button>
      </div>
    </form>
  );
}

function SlotCard({ item, superadmin, scenes, reload }: { item: PlanItem; superadmin: boolean; scenes: Overview['scenes']; reload: () => void }) {
  const { toast, confirm } = useFeedback();
  const [mode, setMode] = useState<'view' | 'edit' | 'own' | 'move'>('view');
  const [busy, setBusy] = useState(false);
  const [label, tone] = STATUS[item.status];
  const act = async (action: 'approve' | 'skip' | 'replace') => {
    if (action === 'skip' && !(await confirm({ title: 'Пропустить пост?', body: 'Он не выйдет и вернётся в запас.', confirm: 'Пропустить' }))) return;
    setBusy(true);
    try {
      await api(`/channel/plan/${item.day}/${item.slot}`, { method: 'PATCH', body: { action } });
      toast(action === 'approve' ? 'Одобрено' : action === 'skip' ? 'Пропущено' : 'Заменено следующим из запаса');
      reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-2xl border border-line bg-white/[0.02] p-3" data-channel-slot={`${item.day}:${item.slot}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <b className="text-night">{SLOT_NAME[item.slot]}</b>
        <span className="text-slate-500">{item.outDay !== item.day ? `${shortDay(item.outDay)}, ${item.time}` : item.time}</span>
        <Badge tone={tone}>{label}</Badge>
        {item.rubric && <Badge tone="sky">{item.rubric}</Badge>}
        {item.moved && item.status !== 'missed' && <Badge tone="gold">перенесён</Badge>}
        {item.own && <Badge tone="gold">свой пост</Badge>}
        {item.edited && <Badge tone="gold">изменён</Badge>}
        {item.previewSent && item.status === 'planned' && <span className="text-xs text-slate-500">карточка в боте отправлена</span>}
      </div>
      {mode === 'view' || mode === 'move' ? <PostView item={item} /> : <Editor item={item} own={mode === 'own'} scenes={scenes} onDone={() => { setMode('view'); reload(); }} />}
      {mode === 'move' && <Mover item={item} onDone={() => { setMode('view'); reload(); }} />}
      {item.error && <p className="mt-2 text-xs font-semibold text-[#ff9aa8]">{item.error}</p>}
      {item.link && (
        <a className="link mt-2 inline-block text-sm" href={item.link} target="_blank" rel="noreferrer">
          Открыть в канале ↗
        </a>
      )}
      {superadmin && item.editable && mode === 'view' && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {item.status === 'planned' && (
            <button className="btn-p h-8 py-1 text-xs" disabled={busy} onClick={() => void act('approve')}>
              ✅ Одобрить
            </button>
          )}
          <button className="btn-s h-8 py-1 text-xs" disabled={busy} onClick={() => setMode('edit')}>
            ✏️ Изменить
          </button>
          <button className="btn-s h-8 py-1 text-xs" disabled={busy} onClick={() => void act('replace')}>
            🔁 Другой
          </button>
          <button className="btn-s h-8 py-1 text-xs" disabled={busy} onClick={() => setMode('own')}>
            ➕ Свой пост
          </button>
          <button className="btn-s h-8 py-1 text-xs" disabled={busy} onClick={() => void act('skip')}>
            ⏭ Пропустить
          </button>
          <button className="btn-s h-8 py-1 text-xs" disabled={busy} onClick={() => setMode('move')}>
            🕒 Перенести
          </button>
        </div>
      )}
      {superadmin && item.movable && !item.editable && mode === 'view' && (
        <button className="btn-p mt-2 h-8 py-1 text-xs" onClick={() => setMode('move')}>
          🕒 Перенести
        </button>
      )}
    </div>
  );
}

function Settings({ o, superadmin, reload }: { o: Overview; superadmin: boolean; reload: () => void }) {
  const { toast, confirm } = useFeedback();
  const s = o.settings;
  const [preview, setPreview] = useState(s.preview);
  const [times, setTimes] = useState(s.times);
  const [code, setCode] = useState<{ code: string; command: string; botUrl: string; expiresAt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const toggle = async () => {
    if (!s.enabled) {
      const ok = await confirm({
        title: 'Запустить автопостинг?',
        body: 'Каждое утро бот пришлёт вам посты на день. В канал выйдет только то, что вы одобрите.',
        confirm: 'Запустить',
      });
      if (!ok) return;
    }
    await run(() => api('/channel/settings', { method: 'PATCH', body: { enabled: !s.enabled } }), s.enabled ? 'Автопостинг остановлен' : 'Автопостинг запущен');
  };
  return (
    <Card title="Настройки" subtitle={`Канал ${o.channel} · время по Варшаве`} data-channel-settings>
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={s.enabled ? 'green' : 'gray'}>{s.enabled ? 'автопостинг включён' : 'автопостинг выключен'}</Badge>
        {superadmin && (
          <button className={s.enabled ? 'btn-s' : 'btn-p'} disabled={busy} onClick={() => void toggle()}>
            {s.enabled ? 'Остановить' : 'Запустить'}
          </button>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <Field label="Предпросмотр в бот">
          <input type="time" className="inp" value={preview} disabled={!superadmin} onChange={(e) => setPreview(e.target.value)} />
        </Field>
        {SLOTS.map((slot) => (
          <Field key={slot} label={SLOT_NAME[slot]}>
            <input type="time" className="inp" value={times[slot]} disabled={!superadmin} onChange={(e) => setTimes({ ...times, [slot]: e.target.value })} />
          </Field>
        ))}
        {superadmin && (
          <button className="btn-s" disabled={busy || (preview === s.preview && SLOTS.every((x) => times[x] === s.times[x]))} onClick={() => void run(() => api('/channel/settings', { method: 'PATCH', body: { preview, times } }), 'Время сохранено')}>
            Сохранить время
          </button>
        )}
      </div>
      <div className="mt-4 border-t border-line pt-3" data-channel-owner>
        {s.owner.linked ? (
          <p className="text-sm">
            Карточки на одобрение приходят: <b>{s.owner.name ?? 'владелец'}</b> в Telegram.{' '}
            {superadmin && (
              <button className="link" disabled={busy} onClick={() => void run(() => api('/channel/link', { method: 'DELETE' }), 'Telegram отвязан')}>
                Отвязать
              </button>
            )}
          </p>
        ) : (
          <p className="text-sm text-slate-700">Привяжите Telegram, куда бот будет присылать посты на одобрение: создайте код и отправьте его боту.</p>
        )}
        {superadmin && (
          <div className="mt-2">
            <button className="btn-s h-8 py-1 text-xs" disabled={busy} onClick={() => void run(async () => setCode(await api('/channel/link', { method: 'POST' })), 'Код создан')}>
              {s.owner.linked ? 'Привязать другой Telegram' : 'Привязать Telegram'}
            </button>
            {code && (
              <p className="mt-2 text-sm" data-channel-code>
                Отправьте боту{' '}
                <a className="link" href={code.botUrl} target="_blank" rel="noreferrer">
                  {code.botUrl.replace('https://', '')}
                </a>{' '}
                сообщение <code className="rounded bg-white/10 px-1.5 py-0.5 font-bold">{code.command}</code> — код действует до {stamp(code.expiresAt)}.
              </p>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

/** Пересобрать план с завтра: ждущие одобрения и пропущенные посты заменяются заново, не вышедшие встают первыми. */
function Rebuild({ reload }: { reload: () => void }) {
  const { toast, confirm } = useFeedback();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const ok = await confirm({
      title: 'Пересобрать план с завтра?',
      body: 'Посты с завтрашнего дня, которые ждут одобрения или пропущены, заменятся заново. Не вышедшие посты встанут первыми. Одобренные, изменённые и свои посты останутся на своих днях. Сегодняшние посты не изменятся.',
      confirm: 'Пересобрать',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api<{ added: number; returned: number; empty: number }>('/channel/rebuild', { method: 'POST' });
      toast(`План пересобран: ${r.added} постов, из них не вышедших раньше — ${r.returned}${r.empty ? `; пустых слотов — ${r.empty}` : ''}`);
      reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className="btn-s h-8 py-1 text-xs" disabled={busy} onClick={() => void run()} data-channel-rebuild>
      Пересобрать с завтра
    </button>
  );
}

export function Channel({ superadmin }: { superadmin: boolean }) {
  const { data: o, error, reload } = useLoad(() => api<Overview>('/channel'), []);
  if (error) return <LoadError error={error} retry={reload} />;
  if (!o) return <Skeleton className="h-96" />;
  const days = [...new Set(o.plan.map((p) => p.day))];
  const histCols: Col<Overview['history'][number]>[] = [
    { key: 'when', label: 'Когда', render: (r) => (r.publishedAt ? stamp(r.publishedAt) : shortDay(r.day)) },
    { key: 'slot', label: 'Слот', render: (r) => SLOT_NAME[r.slot] },
    { key: 'title', label: 'Пост', render: (r) => <span className="line-clamp-2">{r.title}</span> },
    { key: 'link', label: '', render: (r) => (r.link ? <a className="link" href={r.link} target="_blank" rel="noreferrer">в канале ↗</a> : '—') },
  ];
  return (
    <div className="space-y-4" data-channel-page>
      <PageHeader title="Канал" subtitle="2 теста и пост в день · в канал выходит только одобренное владельцем" />
      {o.warnings.length > 0 && (
        <div className="space-y-1.5" data-channel-warnings>
          {o.warnings.map((w, i) => (
            <p key={i} className="rounded-xl border border-[#ff9aa8]/40 bg-[#ff9aa8]/10 px-3 py-2 text-sm font-semibold text-[#ffc2cb]">
              ⚠️ {w}
            </p>
          ))}
        </div>
      )}
      <Settings o={o} superadmin={superadmin} reload={reload} />
      <Card title="Запас" subtitle="Свободные посты, которых нет ни в плане, ни среди вышедших" data-channel-stock>
        <div className="flex flex-wrap gap-4 text-sm">
          {SLOTS.map((slot) => (
            <span key={slot}>
              {SLOT_NAME[slot]}: <b>{o.stock.free[slot]}</b>
            </span>
          ))}
          <span>
            Хватит примерно на <b>{o.stock.daysWithPlan}</b> дн. вместе с планом
          </span>
        </div>
      </Card>
      <Card title="Переходы из канала" subtitle="Кто впервые пришёл по ссылке на бота с меткой канала (tg_channel)" data-channel-visits>
        <div className="flex flex-wrap gap-4 text-sm">
          <span>
            За 7 дней: <b>{o.visits.week}</b>
          </span>
          <span>
            Всего: <b>{o.visits.total}</b>
          </span>
          <span>
            Открыли приложение: <b>{o.visits.app}</b>
          </span>
          <span>
            Закончили урок: <b>{o.visits.lesson}</b>
          </span>
          <Link className="link" to="/traffic">
            Подробнее в «Источниках» →
          </Link>
        </div>
      </Card>
      {o.carried.length > 0 && (
        <Card title="Не вышли и перенесённые" subtitle="Посты прошлых дней: не вышедшие за неделю можно перенести на новое время" data-channel-carried>
          <div className="grid gap-3 lg:grid-cols-3">
            {o.carried.map((item) => (
              <div key={`${item.day}:${item.slot}`}>
                <p className="mb-1 text-xs text-slate-500">
                  из плана: {WEEKDAY(item.day)}, {shortDay(item.day)}
                </p>
                <SlotCard item={item} superadmin={superadmin} scenes={o.scenes} reload={reload} />
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card title="План на 14 дней" subtitle="Так посты выйдут в канале; верный ответ теста отмечен только здесь" actions={superadmin ? <Rebuild reload={reload} /> : undefined} data-channel-plan>
        {days.length === 0 ? (
          <Empty>План пуст: запас кончился.</Empty>
        ) : (
          <div className="space-y-5">
            {days.map((day) => (
              <section key={day} aria-label={`${WEEKDAY(day)}, ${shortDay(day)}`}>
                <h3 className="mb-2 text-sm font-bold text-night">
                  {WEEKDAY(day)}, {shortDay(day)}
                </h3>
                <div className="grid gap-3 lg:grid-cols-3">
                  {SLOTS.map((slot) => {
                    const item = o.plan.find((p) => p.day === day && p.slot === slot);
                    return item ? <SlotCard key={slot} item={item} superadmin={superadmin} scenes={o.scenes} reload={reload} /> : <Empty key={slot}>{SLOT_NAME[slot]}: пусто</Empty>;
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </Card>
      <Card title="История" subtitle="Последние 30 опубликованных" data-channel-history>
        <DataTable cols={histCols} rows={o.history} rowKey={(r) => `${r.day}:${r.slot}`} empty="Пока ничего не публиковалось" />
      </Card>
    </div>
  );
}
