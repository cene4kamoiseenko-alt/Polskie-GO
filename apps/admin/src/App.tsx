import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';
import { api, apiBlob, hasToken, setToken } from './api';
import { RESOURCES } from './resources';
import { Card, PageHeader, ago, cx, useLoad } from './ui';
import Dashboard, { sourceLabel } from './Dashboard';
import Traffic, { ChannelChip, type ChannelKey } from './Traffic';
import Errors from './Errors';
import Speed from './Speed';
import Readiness from './Readiness';
import Money, { PaymentLog } from './Money';
import Campaigns from './Campaigns';
import { DailyQuiz } from './DailyQuiz';
import { Channel } from './Channel';
import { EngageCards } from './EngageCards';
import { Engagement, ScoreBadge, SEG_META, SEG_ORDER } from './Engagement';
import { League } from './League';
import { ResourceEdit, ResourceList } from './Content';
import { Reports, Support } from './Inbox';
import { ExerciseReports } from './ExerciseReports';
import { Admins, Audit, Bot, ROLE_RU, Rewards } from './System';
import { useFeedback } from './feedback';

type Admin = { id: string; email: string; name: string; role: 'SUPERADMIN' | 'EDITOR' | 'SUPPORT' };

const get = (o: any, path: string) => path.split('.').reduce((a, k) => a?.[k], o);
const show = (v: unknown, i18n?: boolean): string => {
  if (v == null) return '—';
  if (i18n && typeof v === 'object') return (v as any).ru || (v as any).uk || '';
  if (typeof v === 'boolean') return v ? '✓' : '—';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 80);
  return String(v);
};

function Login({ onLogin }: { onLogin: (a: Admin) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  return (
    <div className="grid min-h-screen place-items-center p-4">
      <form
        className="panel w-full max-w-sm space-y-4 p-7 shadow-2xl"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api<{ token: string; admin: Admin }>('/login', { body: { email, password } });
            setToken(r.token);
            onLogin(r.admin);
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <div className="space-y-3">
          <Brand />
          <div className="neon-line" />
          <h1 className="text-lg font-bold text-night">Вход в центр управления</h1>
        </div>
        <input className="inp" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
        <input className="inp" type="password" placeholder="Пароль" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        {error && <p className="text-sm font-semibold text-[#ff9aa8]">{error}</p>}
        <button className="btn-p w-full">Войти</button>
      </form>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="panel p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-black tracking-tight text-night">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

const TTS_WARNINGS: Record<string, string> = {
  voice_not_in_official_list: 'голоса нет в официальном списке провайдера',
  voice_not_polish: 'голос не польский',
  premade_english_voice: 'готовый английский голос — польский будет звучать с акцентом',
  model_without_polish: 'модель не поддерживает польский',
};
const TTS_FALLBACK: Record<string, string> = {
  invalid_tts_provider: 'у TTS_PROVIDER неизвестное значение — работает auto',
  requested_provider_not_configured: 'для TTS_PROVIDER нет ключа — работает auto',
  no_provider_configured: 'ключей нет — приложение говорит польским голосом устройства',
  disabled: 'TTS_PROVIDER=off — серверная озвучка выключена',
};

/** Попередній синтез польської озвучки для всього контенту (частинами). Спершу показує, який голос і скільки це коштує. */
function WarmAudio() {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: st, reload } = useLoad<any>(() => api('/tts/status'), []);
  const run = async () => {
    const w = st?.warm;
    const cost = w?.usd ? `≈ $${w.usd.freeTierLeft} в пределах бесплатного объёма, ≈ $${w.usd.freeTierUsed}, если он уже израсходован` : 'цена неизвестна';
    const ask = w
      ? `Голос: ${st.provider} · ${st.voiceId} (${st.model}).\nК синтезу: до ${w.left.toLocaleString('ru')} символов (${w.phrases} фраз × 2 скорости, без уже закэшированного).\nОриентировочно ${cost}.\n\nЭто платные запросы к провайдеру. Продолжить?`
      : 'Это платные запросы к провайдеру. Продолжить?';
    if (!window.confirm(ask)) return;
    setBusy(true);
    let offset = 0;
    let made = 0;
    try {
      for (;;) {
        const r: any = await api('/tts/warm', { body: { offset } });
        made += r.synthesized;
        setMsg(`Озвучено ${r.next} из ${r.total} фраз (новых записей: ${made})${r.failed.length ? `, ошибки: ${r.failed.length}` : ''}`);
        if (r.done) break;
        offset = r.next;
      }
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
      reload();
    }
  };
  const migrate = async () => {
    setBusy(true);
    let cursor: string | null = null;
    let moved = 0;
    try {
      for (;;) {
        const r: any = await api('/tts/migrate-cache', { body: { cursor } });
        moved += r.migrated;
        setMsg(`Перенесено записей кэша: ${moved}`);
        if (r.done) break;
        cursor = r.next;
      }
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
      reload();
    }
  };
  return (
    <div className="panel space-y-3 p-4" data-tts-status={st?.provider ?? 'none'}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <div className="font-bold">Польская озвучка контента</div>
          <div className="text-sm text-slate-500">{msg || 'Синтезирует и кэширует все слова и фразы (обычная и замедленная скорость). Перед запуском покажет голос и оценку стоимости.'}</div>
        </div>
        {st?.library?.available ? (
          <NavLink className="btn-s" to="/audio">🎧 Аудиобиблиотека</NavLink>
        ) : (
          <button className="btn-p" disabled={busy || !st?.configured} onClick={run}>{busy ? 'Подождите…' : 'Озвучить весь контент'}</button>
        )}
      </div>
      {st && (
        <div className="grid gap-1 text-sm md:grid-cols-2">
          <div>
            Сейчас звучит: <b>{st.configured ? `${st.provider} · ${st.voiceId} · ${st.model}` : 'голос устройства (серверного синтеза нет)'}</b>
            {' '}<span className="text-slate-500">({st.selection === 'explicit' ? `TTS_PROVIDER=${st.requested}` : st.selection})</span>
          </div>
          <div>
            Кэш: {st.cache.rows} записей, {(st.cache.bytes / 1048576).toFixed(1)} МБ
            {st.cache.legacyRows > 0 && <> · старых ключей: {st.cache.legacyRows} <button className="underline" disabled={busy} onClick={migrate}>перенести</button></>}
          </div>
          {st.fallbackReason && <div className="text-amber-700">{TTS_FALLBACK[st.fallbackReason] ?? st.fallbackReason}</div>}
          {st.warnings.map((w: string) => <div key={w} className="text-rose-600">Внимание: {TTS_WARNINGS[w] ?? w}</div>)}
          {st.lastError && <div className="text-rose-600">Последняя ошибка провайдера: {st.lastError.reason} ({new Date(st.lastError.at).toLocaleString('ru')})</div>}
          {st.warm && <div className="text-slate-500">Прогрев: {st.warm.phrases} фраз, к синтезу до {st.warm.left.toLocaleString('ru')} символов</div>}
          {st.spend && (
            <div className="text-slate-500" data-tts-spend>
              Платный синтез сегодня: игроки {st.spend.today.user.chars.toLocaleString('ru')} из {st.spend.limit.toLocaleString('ru')} символов
              {' '}(TTS_GLOBAL_DAILY_CHARS), админка {st.spend.today.admin.chars.toLocaleString('ru')} · за 30 дней {(st.spend.last30.user.chars + st.spend.last30.admin.chars).toLocaleString('ru')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Аудиобиблиотека ElevenLabs: готовые MP3 в R2 для всего польского контента (docs/AUDIO_LIBRARY_RU.md) ──
type AudioUnit = { id: string; text: string; kind: string; group: number; chars: number; usages: string[] };
type AudioStrategy = 'economy' | 'balanced' | 'quality';
const AUDIO_STRATEGIES: Record<AudioStrategy, string> = {
  economy: 'Экономно: Flash v2.5, числа и аббревиатуры — Multilingual v2',
  balanced: 'Сбалансированно: предложения и диалоги — Multilingual v2, слова — Flash v2.5',
  quality: 'Качество: всё Multilingual v2',
};
const audioRisky = (t: string) => /\d/.test(t) || /(?<!\p{L})\p{Lu}{2,}(?!\p{L})/u.test(t);
const audioModel = (u: AudioUnit, s: AudioStrategy) =>
  s === 'quality' || audioRisky(u.text) ? 'eleven_multilingual_v2' : s === 'economy' || !(u.kind === 'sentence' || u.kind === 'dialogue') ? 'eleven_flash_v2_5' : 'eleven_multilingual_v2';
const AUDIO_STATUS: Record<string, string> = { generated: 'создано', adopted: 'взято из кэша', exists: 'уже было', locked: 'занято другим запуском', budget: 'не вошло в бюджет', failed: 'ошибка' };

type AudioJob = { id: string; title: string; status: string; stopReason: string | null; maxCredits: number; spent: number; total: number; processed: number; pending: number; failed: number; results: Record<string, number>; lastError: string | null; createdAt: string; finishedAt: string | null };
const JOB_STATUS: Record<string, string> = { queued: 'в очереди', running: 'идёт', done: 'готово', stopped: 'остановлено' };
const JOB_STOP: Record<string, string> = { admin: 'вручную', budget: 'закончился лимит кредитов', auth: 'ElevenLabs отклонил ключ', error: 'ошибка настроек' };

/** Задания озвучки: прогресс, кредиты, итоги; работают на сервере — окно можно свернуть или закрыть. */
function AudioJobsPanel({ jobs, canManage, onStop, onResume }: { jobs: AudioJob[]; canManage: boolean; onStop: (id: string) => void; onResume: (j: AudioJob) => void }) {
  if (!jobs.length) return null;
  const running = jobs.some((j) => j.status === 'queued' || j.status === 'running');
  return (
    <div className="panel space-y-3 p-4" data-audio-jobs>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-bold">Задания озвучки</div>
        {running && <div className="text-xs font-bold text-emerald-700">Идёт на сервере: окно можно свернуть или закрыть — озвучка продолжится (раз в минуту, а пока страница открыта — быстрее)</div>}
      </div>
      {jobs.map((j) => {
        const pct = j.total ? Math.round((100 * j.processed) / j.total) : 0;
        const live = j.status === 'queued' || j.status === 'running';
        return (
          <div key={j.id} className="rounded-xl border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 font-bold">{j.title}</div>
              <div className="text-xs text-slate-500">{new Date(j.createdAt).toLocaleString('ru')}</div>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"><div className={`h-full rounded-full ${live ? 'bg-sky-500' : j.status === 'done' ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} /></div>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span><b>{JOB_STATUS[j.status] ?? j.status}</b>{j.status === 'stopped' && j.stopReason ? ` — ${JOB_STOP[j.stopReason] ?? j.stopReason}` : ''}</span>
              <span>{j.processed} / {j.total} фраз ({pct}%)</span>
              <span>кредиты ≈ {Math.ceil(j.spent).toLocaleString('ru')} из {j.maxCredits.toLocaleString('ru')}</span>
              {Object.entries(j.results).map(([k, n]) => <span key={k}>{AUDIO_STATUS[k] ?? k}: {n}</span>)}
            </div>
            {j.lastError && <div className="mt-1 text-xs text-rose-600">Последняя ошибка: {j.lastError}</div>}
            {canManage && (live || j.status === 'stopped') && (
              <div className="mt-2 flex gap-2">
                {live && <button className="btn-s" onClick={() => onStop(j.id)}>Остановить</button>}
                {j.status === 'stopped' && j.pending > 0 && <button className="btn-p" onClick={() => onResume(j)}>Продолжить ({j.pending})</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function AudioLibrary({ admin }: { admin: Admin }) {
  const { data: acc, error: accError, reload: reloadAcc } = useLoad<any>(() => api('/audio/account'), []);
  const { data: summary, reload: reloadSummary } = useLoad<any>(() => api('/audio/summary'), []);
  const [units, setUnits] = useState<AudioUnit[] | null>(null);
  const [groups, setGroups] = useState<Record<string, string>>({});
  const [ready, setReady] = useState<Set<string>>(new Set());
  const [strategy, setStrategy] = useState<AudioStrategy>('economy');
  const [budget, setBudget] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  // Ручний вибір: розділ, пошук за текстом, позначені фрази без файлу.
  const [pickGroup, setPickGroup] = useState('all');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const say = (m: string) => setLog((l) => [m, ...l].slice(0, 40));
  // Задания озвучки на сервере (services/audio-jobs.ts): идут по cron и быстрее — пока страница открыта (tick).
  const [jobs, setJobs] = useState<AudioJob[]>([]);
  const loadJobs = useCallback(async () => {
    try {
      setJobs((await api<{ jobs: AudioJob[] }>('/audio/jobs')).jobs);
    } catch (e) {
      say((e as Error).message);
    }
  }, []);
  useEffect(() => { void loadJobs(); }, [loadJobs]);
  const active = jobs.find((j) => j.status === 'queued' || j.status === 'running');
  const ticking = useRef(false);
  // Обновить баланс, сводку и «готово» — всегда свежими функциями (цикл ниже живёт дольше одного рендера).
  const refreshAll = useRef<() => void>(() => {});
  useEffect(() => {
    if (!active || admin.role !== 'SUPERADMIN') return;
    let cancelled = false;
    // Пока вкладка видна — озвучиваем часть за частью сразу; свернули — цикл замирает, а cron на сервере продолжает раз в минуту.
    const run = async () => {
      if (ticking.current) return;
      ticking.current = true;
      let errors = 0;
      let passes = 0;
      try {
        while (!cancelled && document.visibilityState === 'visible') {
          let r: { job: AudioJob | null };
          try {
            r = await api<{ job: AudioJob | null }>(`/audio/jobs/${active.id}/tick`, { body: {} });
            errors = 0;
          } catch (e) {
            // Сеть или лимит запросов: пауза и ещё раз; после трёх подряд — ждём cron (он всё равно продолжит).
            if (++errors >= 3) { say(`${(e as Error).message} — озвучка продолжится на сервере раз в минуту`); break; }
            await new Promise((ok) => setTimeout(ok, 10_000));
            continue;
          }
          if (r.job) setJobs((js) => js.map((j) => (j.id === r.job!.id ? r.job! : j)));
          if (!r.job || (r.job.status !== 'running' && r.job.status !== 'queued')) {
            refreshAll.current();
            break;
          }
          if (++passes % 6 === 0) refreshAll.current();
        }
      } finally {
        ticking.current = false;
      }
    };
    void run();
    const onVisible = () => { if (document.visibilityState === 'visible') { void loadJobs(); void run(); } };
    document.addEventListener('visibilitychange', onVisible);
    // Прогресс от cron (когда цикл страницы стоит) — обновляем раз в 20 секунд.
    const poll = window.setInterval(() => { if (!ticking.current && document.visibilityState === 'visible') { void loadJobs(); void run(); } }, 20_000);
    return () => { cancelled = true; window.clearInterval(poll); document.removeEventListener('visibilitychange', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id]);

  useEffect(() => {
    fetch('/admin/audio-manifest.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`каталог: ${r.status}`)))).then((m) => { setUnits(m.units); setGroups(m.groups); }).catch((e) => say(e.message));
  }, []);
  const refreshReady = useCallback(async () => {
    if (!units || !acc?.voiceId) return;
    const ids = units.map((u) => u.id);
    const got = new Set<string>();
    for (let i = 0; i < ids.length; i += 1000) (await api('/audio/status', { body: { ids: ids.slice(i, i + 1000) } })).ready.forEach((id: string) => got.add(id));
    setReady(got);
  }, [units, acc]);
  useEffect(() => { void refreshReady(); }, [refreshReady]);
  refreshAll.current = () => { reloadAcc(); reloadSummary(); void refreshReady(); };

  const rates: Record<string, number> = { eleven_multilingual_v2: 1, eleven_flash_v2_5: 0.5 };
  for (const m of acc?.models ?? []) if (m.creditsPerChar != null && m.id in rates) rates[m.id] = m.creditsPerChar;
  const cost = (u: AudioUnit, s: AudioStrategy = strategy) => u.chars * rates[audioModel(u, s)];
  const todo = (units ?? []).filter((u) => !ready.has(u.id));
  const left = acc?.credits?.left ?? 0;
  const plan = (cap: number) => {
    const out: AudioUnit[] = [];
    let sum = 0;
    for (const u of todo) {
      if (sum + cost(u) > cap) break;
      sum += cost(u);
      out.push(u);
    }
    return { out, sum };
  };
  const fits = plan(Math.min(budget, left || budget));
  const rows = Object.entries(groups).map(([g, label]) => {
    const us = (units ?? []).filter((u) => String(u.group) === g);
    const sum = (s: AudioStrategy) => Math.ceil(us.filter((u) => !ready.has(u.id)).reduce((n, u) => n + cost(u, s), 0));
    return { g, label, units: us.length, ready: us.filter((u) => ready.has(u.id)).length, chars: us.reduce((n, u) => n + u.chars, 0), economy: sum('economy'), balanced: sum('balanced'), quality: sum('quality') };
  });

  const voiceOk = acc?.voice?.isKamil && acc?.voice?.male;
  // Генерації потрібні лише R2, ключ і id голосу; відмови ElevenLabs на допоміжних запитах показуються, але не блокують.
  const blockers = [
    admin.role !== 'SUPERADMIN' && 'генерация — только для суперадмина',
    accError && `аккаунт не загрузился: ${accError}`,
    acc && !acc.library?.r2 && 'R2 не подключено (binding AUDIO)',
    acc && !acc.configured && 'нет ключа ELEVENLABS_API_KEY',
    acc && !acc.voiceId && 'не задан ELEVENLABS_VOICE_ID',
    acc?.library?.generation === 'off' && 'генерация выключена (AUDIO_GENERATION_MODE=off)',
    !units && 'каталог не загрузился',
  ].filter(Boolean) as string[];
  const canGenerate = !!acc && !blockers.length;

  /** Поставить задание озвучки: дальше оно идёт на сервере, окно можно свернуть или закрыть. */
  const generate = async (items: AudioUnit[], cap: number, title: string) => {
    if (!items.length) return;
    if (!voiceOk && !window.confirm(acc?.voice ? `Голос «${acc.voice.name ?? '?'}» не похож на мужской голос Kamil. Всё равно генерировать?` : `ElevenLabs не показал описание голоса ${acc?.voiceId}, проверить, что это Kamil, нельзя. Начните с «Тест: 10 фраз» и послушайте. Генерировать?`)) return;
    if (!window.confirm(`${title}\n\n${items.length} фраз, до ${Math.ceil(cap)} кредитов ElevenLabs (остаток ${acc?.credits ? left : 'неизвестен'}). Уже готовые файлы не оплачиваются. Озвучка пойдёт на сервере — окно можно свернуть. Продолжить?`)) return;
    setBusy(true);
    try {
      // allowOtherVoice — админ уже подтвердил голос, который ElevenLabs не описывает как мужской Kamil (сервер иначе откажет).
      const r = await api<{ id: string; total: number }>('/audio/jobs', { body: { title, items: items.map((u) => ({ id: u.id, text: u.text, model: audioModel(u, strategy) })), maxCredits: Math.max(0, Math.floor(cap)), rates, allowOtherVoice: !voiceOk } });
      say(`Задание поставлено: ${r.total} фраз — «${title}»`);
      setPicked(new Set());
      await loadJobs();
    } catch (e) {
      say((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const stopJob = async (id: string) => {
    await api(`/audio/jobs/${id}/stop`, { body: {} }).catch((e) => say((e as Error).message));
    await loadJobs();
  };
  const resumeJob = async (j: AudioJob) => {
    let maxCredits: number | undefined;
    if (j.stopReason === 'budget') {
      const v = window.prompt(`Лимит кредитов закончился (потрачено ≈ ${Math.ceil(j.spent)} из ${j.maxCredits}). Новый общий лимит для задания:`, String(Math.ceil(j.maxCredits * 2)));
      if (v == null) return;
      maxCredits = Math.max(0, Number(v) || 0);
    }
    await api(`/audio/jobs/${j.id}/resume`, { body: maxCredits != null ? { maxCredits } : {} }).catch((e) => say((e as Error).message));
    await loadJobs();
  };

  const verify = async () => {
    if (!units) return;
    setBusy(true);
    const bad: any[] = [];
    try {
      const ids = units.filter((u) => ready.has(u.id)).map((u) => u.id);
      for (let i = 0; i < ids.length; i += 200) bad.push(...(await api('/audio/verify', { body: { ids: ids.slice(i, i + 200) } })).problems);
      say(bad.length ? `Проблемных файлов: ${bad.length} (${[...new Set(bad.map((b) => b.problem))].join(', ')})` : `Проверено ${ids.length} файлов: проблем нет`);
    } catch (e) {
      say((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Минимальный тест: 10 коротких фраз с числами, диакритикой и названиями — по первым из каталога каждой категории.
  const sample = (units ?? []).filter((u) => !ready.has(u.id) && u.chars <= 40 && (audioRisky(u.text) || /[łąęśćńźżó]/i.test(u.text))).slice(0, 10);
  const q = query.trim().toLocaleLowerCase('pl');
  const found = todo.filter((u) => (pickGroup === 'all' || String(u.group) === pickGroup) && (!q || u.text.toLocaleLowerCase('pl').includes(q)));
  const pickedUnits = todo.filter((u) => picked.has(u.id));
  const pickedCost = pickedUnits.reduce((n, u) => n + cost(u), 0);
  const textOf = new Map((units ?? []).map((u) => [u.id, u.text]));
  const togglePick = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-4">
      <PageHeader title="Аудиобиблиотека" subtitle="Озвучка ElevenLabs: готовые файлы, генерация недостающих, проверка голоса" />
      <WarmAudio />
      <CompareVoices />
      <div className="panel space-y-1 p-4 text-sm">
        {accError && <div className="text-rose-600">{accError}</div>}
        {acc && (
          <>
            <div>Голос: <b>{acc.voice ? `${acc.voice.name ?? '?'} (${acc.voice.id})` : acc.voiceId ? `${acc.voiceId} (описание не получено)` : 'не задан — ELEVENLABS_VOICE_ID'}</b>{acc.voice && <> · пол: {acc.voice.gender ?? '?'} · {voiceOk ? <span className="text-emerald-700">мужской Kamil ✓</span> : <span className="text-rose-600">не Kamil / не мужской</span>}</>}</div>
            {acc.voice && <div>Польский проверен для моделей: {acc.voice.polishModels.join(', ') || '—'}</div>}
            {(acc.kamilVoices ?? []).length > 0 && (
              <div>
                Голоса «Kamil» в аккаунте (голос библиотеки — переменная ELEVENLABS_VOICE_ID в Cloudflare):
                {acc.kamilVoices.map((v: any) => (
                  <div key={v.id} className="ml-2">
                    {v.id === acc.voiceId ? '✓ ' : '· '}{v.name} — <code>{v.id}</code> ({v.gender ?? 'пол ?'}{v.polishModels.length ? `, польский: ${v.polishModels.join(', ')}` : ''})
                    {v.id !== acc.voiceId && <button className="ml-2 text-xs font-bold text-sky-700" onClick={() => void navigator.clipboard?.writeText(v.id)}>скопировать ID</button>}
                  </div>
                ))}
              </div>
            )}
            {(acc.problems ?? []).map((p: string) => <div key={p} className="text-amber-700">ElevenLabs — {p}</div>)}
            {acc.configured && !(acc.problems ?? []).some((p: string) => p.startsWith('список')) && !(acc.kamilVoices ?? []).length && <div className="text-amber-700">В аккаунте нет голоса с именем Kamil: добавьте его из Voice Library ElevenLabs.</div>}
            {acc.credits && <div>Кредиты: использовано {acc.credits.used.toLocaleString('ru')} из {acc.credits.limit.toLocaleString('ru')}, остаток <b>{acc.credits.left.toLocaleString('ru')}</b>{acc.credits.resetAt && <>, обновление {new Date(acc.credits.resetAt).toLocaleDateString('ru')}</>}</div>}
            <div>Модели с польским: {acc.models.filter((m: any) => m.polish).map((m: any) => `${m.name} (${m.creditsPerChar ?? '?'} кр./символ)`).join(', ') || '—'}</div>
            <div>R2: {acc.library.r2 ? <span className="text-emerald-700">подключено</span> : <span className="text-rose-600">не подключено (binding AUDIO)</span>} · игроки: <b>{acc.library.mode === 'library' ? 'только готовые MP3, без генерации' : 'озвучки нет (нужны R2 и ELEVENLABS_VOICE_ID)'}</b> · генерация: <b>{acc.library.generation === 'off' ? 'выключена' : 'только из админки'}</b></div>
          </>
        )}
      </div>

      <div className="panel overflow-x-auto p-4">
        <div className="mb-2 font-bold">Каталог: {units ? `${units.length.toLocaleString('ru')} уникальных фраз, ${units.reduce((n, u) => n + u.chars, 0).toLocaleString('ru')} символов; готово ${ready.size}` : 'загрузка…'}</div>
        <table className="w-full min-w-[620px] text-sm">
          <thead><tr className="whitespace-nowrap text-left text-slate-500"><th>Раздел</th><th>Фраз</th><th>Готово</th><th>Символов</th><th>Экономно</th><th>Сбаланс.</th><th>Качество</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.g} className="border-t"><td>{r.g}. {r.label}</td><td>{r.units}</td><td>{r.ready}</td><td>{r.chars.toLocaleString('ru')}</td><td>{r.economy.toLocaleString('ru')}</td><td>{r.balanced.toLocaleString('ru')}</td><td>{r.quality.toLocaleString('ru')}</td>
                <td className="text-right">{r.ready < r.units && <button className="whitespace-nowrap text-xs font-bold text-sky-700 disabled:text-slate-400" disabled={busy || !canGenerate || !!active} onClick={() => { const us = todo.filter((u) => String(u.group) === r.g); const need = Math.ceil(us.reduce((n, u) => n + cost(u), 0)) + 1; void generate(us, left ? Math.min(need, left) : need, `Раздел ${r.g}. ${r.label}`); }}>озвучить раздел</button>}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-slate-500">Кредиты на оставшееся (без готовых). Медленная скорость — тот же файл, отдельно не оплачивается.</p>
      </div>

      <div className="panel space-y-3 p-4">
        <label className="block text-sm">Модели
          <select className="inp mt-1 max-w-full" value={strategy} onChange={(e) => setStrategy(e.target.value as AudioStrategy)}>
            {Object.entries(AUDIO_STRATEGIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="block text-sm">Лимит кредитов на запуск
          <input className="inp mt-1 max-w-xs" type="number" min={0} value={budget} onChange={(e) => setBudget(Math.max(0, Number(e.target.value)))} />
        </label>
        <div className="text-sm">В лимит войдут <b>{fits.out.length}</b> из {todo.length} фраз очереди (≈ {Math.ceil(fits.sum).toLocaleString('ru')} кредитов). Следующие: {todo.slice(fits.out.length, fits.out.length + 5).map((u) => `«${u.text}»`).join(', ') || '—'}</div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-s" disabled={busy || !canGenerate || !sample.length || !!active} onClick={() => generate(sample, sample.reduce((n, u) => n + cost(u), 0) + 1, 'Тест: 10 коротких фраз (числа, диакритика). Послушайте их в приложении или в «Сравнении голосов».')}>Тест: 10 фраз</button>
          <button className="btn-p" disabled={busy || !canGenerate || !fits.out.length || !!active} onClick={() => generate(fits.out, Math.min(budget, left || budget), 'Очередь по приоритету в пределах лимита')}>Озвучить в пределах лимита: {fits.out.length}</button>
          <button className="btn-s" disabled={busy || !ready.size} onClick={verify}>Проверить файлы</button>
        </div>
        {blockers.length > 0 && <div className="text-sm text-rose-600">Кнопки недоступны: {blockers.join('; ')}.</div>}
        {active && <div className="text-sm text-slate-600">Пока идёт задание, новое поставить нельзя — остановите текущее или дождитесь конца.</div>}
        {log.length > 0 && <div className="max-h-48 overflow-auto rounded bg-slate-50 p-2 font-mono text-xs">{log.map((l, i) => <div key={i}>{l}</div>)}</div>}
      </div>

      <AudioJobsPanel jobs={jobs} canManage={admin.role === 'SUPERADMIN'} onStop={stopJob} onResume={resumeJob} />

      <div className="panel space-y-3 p-4">
        <div className="font-bold">Выбрать фразы вручную</div>
        <div className="flex flex-wrap gap-2">
          <select className="inp w-auto max-w-full" value={pickGroup} onChange={(e) => setPickGroup(e.target.value)}>
            <option value="all">Все разделы</option>
            {Object.entries(groups).map(([g, label]) => <option key={g} value={g}>{g}. {label}</option>)}
          </select>
          <input className="inp min-w-0 flex-1" placeholder="Поиск по тексту" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="text-sm">
          Без файла найдено: <b>{found.length}</b> ·{' '}
          <button className="font-bold text-sky-700" disabled={!found.length} onClick={() => setPicked((p) => new Set([...p, ...found.map((u) => u.id)]))}>отметить все найденные ({found.length})</button> ·{' '}
          <button className="font-bold text-sky-700" disabled={!picked.size} onClick={() => setPicked(new Set())}>снять отметки</button>
        </div>
        <div className="max-h-64 overflow-auto rounded border">
          {found.slice(0, 300).map((u) => (
            <label key={u.id} className="flex items-center gap-2 border-b px-2 py-1 text-sm last:border-0">
              <input type="checkbox" checked={picked.has(u.id)} onChange={() => togglePick(u.id)} />
              <span className="min-w-0 flex-1 truncate">{u.text}</span>
              <span className="whitespace-nowrap text-xs text-slate-500">{u.group} · ≈ {Math.ceil(cost(u))} кр.</span>
            </label>
          ))}
          {found.length > 300 && <div className="px-2 py-1 text-xs text-slate-500">…и ещё {found.length - 300} — они тоже отмечаются кнопкой «отметить все найденные»</div>}
        </div>
        <button className="btn-p" disabled={busy || !canGenerate || !pickedUnits.length || !!active} onClick={() => generate(pickedUnits, pickedCost + 1, `Выбранные фразы (${pickedUnits.length})`)}>
          Озвучить выбранные: {pickedUnits.length} (≈ {Math.ceil(pickedCost).toLocaleString('ru')} кредитов)
        </button>
      </div>

      {summary && (
        <div className="panel p-4 text-sm">
          <div className="mb-1 font-bold">Файлы по статусам</div>
          {summary.byStatus.length ? summary.byStatus.map((r: any) => <div key={`${r.voice}${r.status}`}>{r.voice} · {r.status}: {r.n} файлов, {Math.round(r.credits).toLocaleString('ru')} кредитов, {(r.bytes / 1048576).toFixed(1)} МБ</div>) : <div className="text-slate-500">Пока пусто</div>}
          <div className="mb-1 mt-3 font-bold">Очередь и ошибки ({(summary.queue ?? []).length})</div>
          {(summary.queue ?? []).length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-xs">
                <thead><tr className="text-left text-slate-500"><th>Фраза</th><th>Статус</th><th>Ошибка</th><th>Попыток</th></tr></thead>
                <tbody>{summary.queue.map((r: any) => <tr key={r.id} className="border-t"><td>{r.text}</td><td>{r.status}</td><td className="text-rose-600">{r.error ?? ''}</td><td>{r.attempts}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <div className="text-slate-500">Нет</div>}
          <div className="mb-1 mt-3 font-bold">Журнал расходов (UTC, синтез; файлы из кэша — бесплатно)</div>
          {(summary.spend ?? []).length ? summary.spend.map((d: any) => <div key={d.day}>{d.day}: {d.files} файлов, {Math.round(d.credits).toLocaleString('ru')} кредитов, {Number(d.chars).toLocaleString('ru')} символов</div>) : <div className="text-slate-500">Пока пусто</div>}
          <div className="mb-1 mt-3 font-bold">Просили, но файла нет ({summary.misses.length})</div>
          {summary.misses.map((m: any) => <div key={m.unitId}>{m.count}× «{m.text || textOf.get(m.unitId) || m.unitId}»</div>)}
        </div>
      )}
    </div>
  );
}

const BLIND = 'ABCDEFGH';

/**
 * Порівняння польських голосів на слух: до 4 голосів, фрази бенчмарку і ризиковані фрази контенту (час, ціни, лінії…).
 * Слепой режим — голоси під літерами у випадковому порядку, назви відкриваються кнопкою. Кожен новий зразок — платний
 * запит на символи фрази (облік admin), повтор — з кешу. Протокол оцінки — docs/POLISH_TTS_BENCHMARK.md, кроки — docs/GOOGLE_TTS_SETUP_RU.md.
 */
function CompareVoices() {
  const [open, setOpen] = useState(false);
  const { data, error, reload } = useLoad<any>(() => (open ? api('/tts/compare') : Promise.resolve(null)), [open]);
  const [picked, setPicked] = useState<string[]>([]);
  const [blind, setBlind] = useState(true);
  const [reveal, setReveal] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const key = (v: any) => `${v.provider}|${v.voice}|${v.model}`;
  useEffect(() => {
    if (!data || picked.length) return;
    const pref = ['pl-PL-Chirp3-HD-Kore', 'pl-PL-Chirp3-HD-Charon', 'pl-PL-Wavenet-F', 'pl-PL-Wavenet-G'];
    const start = data.voices.filter((v: any) => pref.includes(v.voice) || v.current).slice(0, 4).map(key);
    setPicked(start.length ? start : data.voices.slice(0, 4).map(key));
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setOrder([...picked].sort(() => Math.random() - 0.5));
    setReveal(false);
  }, [picked, blind]);
  const voices: any[] = order.map((k) => data?.voices.find((v: any) => key(v) === k)).filter(Boolean);
  const name = (v: any, i: number) => (blind && !reveal ? `Голос ${BLIND[i]}` : `${v.voice.replace(/^pl-PL-/, '')} · ${v.model}`);
  const play = async (v: any, i: number, text: string, rate: 'normal' | 'slow') => {
    const id = `${key(v)}|${rate}|${text}`;
    setBusy(id);
    try {
      const blob = await apiBlob('/tts/sample', { provider: v.provider, voice: v.voice, model: v.model, text, rate });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
      setMsg(`Звучит: ${name(v, i)}${rate === 'slow' ? ' (медленно)' : ''}`);
    } catch (e) {
      setMsg(`${name(v, i)}: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };
  const row = (text: string, hint: string, rates: ('normal' | 'slow')[] = ['normal', 'slow']) => (
    <div key={text} className="border-b py-2 last:border-0">
      <div className="font-medium" lang="pl">{text}</div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
      <div className="mt-1 flex flex-wrap gap-1">
        {voices.map((v, i) =>
          rates.map((r) => (
            <button key={`${key(v)}${r}`} className="rounded border px-2 py-1 text-xs disabled:opacity-50" disabled={!!busy} onClick={() => play(v, i, text, r)}>
              {busy === `${key(v)}|${r}|${text}` ? '…' : '▶'} {blind && !reveal ? BLIND[i] : v.voice.replace(/^pl-PL-(Chirp3-HD-)?/, '')}{r === 'slow' ? ' 🐢' : ''}
            </button>
          )),
        )}
      </div>
    </div>
  );
  return (
    <div className="panel p-4" data-tts-compare>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <div className="font-bold">Сравнение голосов (на слух)</div>
          <div className="text-sm text-slate-500">До 4 польских голосов на фразах теста и рискованных фразах контента. Новый образец — платный запрос на символы фразы; повтор — из кэша.</div>
        </div>
        <button className="btn-p" onClick={() => (open ? reload() : setOpen(true))}>{open ? 'Обновить' : 'Открыть'}</button>
      </div>
      {error && <p className="mt-2 text-rose-600">{error}</p>}
      {open && data && !data.voices.length && <p className="mt-2 text-amber-700">Ключа провайдера нет: сравнивать нечего. Шаги подключения — docs/GOOGLE_TTS_SETUP_RU.md.</p>}
      {open && data && data.voices.length > 0 && (
        <div className="mt-3 space-y-3">
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Голоса для сравнения: {picked.length} из 4</summary>
            <div className="mt-2 grid max-h-64 gap-1 overflow-auto text-sm md:grid-cols-3">
              {data.voices.map((v: any) => {
                const k = key(v);
                const on = picked.includes(k);
                return (
                  <label key={k} className="flex items-center gap-2">
                    <input type="checkbox" checked={on} disabled={!on && picked.length >= 4} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== k) : [...p, k]))} />
                    {v.voice.replace(/^pl-PL-/, '')} <span className="text-slate-500">{v.gender ?? ''} · {v.price ? `$${v.price.usdPerMillion}/1M` : '?'}{v.current ? ' · сейчас звучит' : ''}</span>
                  </label>
                );
              })}
            </div>
          </details>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} /> Слепой режим</label>
            {blind && <button className="underline" onClick={() => setReveal((r) => !r)}>{reveal ? 'Скрыть названия' : 'Показать, кто есть кто'}</button>}
            {blind && reveal && <span className="text-slate-500">{voices.map((v, i) => `${BLIND[i]} = ${v.voice.replace(/^pl-PL-/, '')}`).join(', ')}</span>}
            <span className="text-slate-500">Сегодня админка: {data.spend.today.admin.chars.toLocaleString('ru')} символов</span>
          </div>
          {msg && <div className="text-sm">{msg}</div>}
          <details open>
            <summary className="cursor-pointer font-semibold">Фразы теста ({data.phrases.length})</summary>
            {data.phrases.map((p: any) => row(p.text, `${p.required ? '★ ' : ''}${p.focus}`, p.rates))}
          </details>
          {data.risks.map((g: any) => (
            <details key={g.id}>
              <summary className="cursor-pointer font-semibold">Из контента: {g.label} ({g.count}, показано {g.items.length})</summary>
              <div className="text-xs text-slate-500">Слушать: {g.listen}</div>
              {g.items.map((t: string) => row(t, ''))}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

const AUDIENCE_FILTERS: [string, string][] = [
  ['all', 'Все'],
  ['bot_only', 'Только бот'],
  ['app', 'Открыли приложение'],
  ['bot', 'Писали боту'],
  ['blocked', 'Заблокировали бота'],
];
const AUDIENCE_PERIODS: [number, string][] = [[0, 'за всё время'], [1, 'за сутки'], [7, 'за 7 дней'], [30, 'за 30 дней']];
const COMMANDS: Record<string, string> = { start: '/start', text: 'сообщение', button: 'кнопка', payment: 'оплата' };

/** Откуда пришёл человек — по первому параметру /start. */
function source(p: string | null) {
  if (!p) return '—';
  if (p.startsWith('ref_')) return 'по приглашению';
  if (p === 'quiz') return 'ссылка на /quiz';
  if (p.startsWith('screen_')) return `ссылка на экран «${p.slice(7)}»`;
  return p;
}

type Person = {
  telegramId: string; userId: string | null; firstName: string; lastName: string | null; username: string | null; language: string | null;
  inBot: boolean; appOpened: boolean; blockedAt: number | null; banned: boolean; startParam: string | null; lastCommand: string | null;
  firstAt: number; lastAt: number; lessons: number; xp: number; city: string | null;
};

/** Узкий экран (телефон): списки показываются карточками, а не широкой таблицей. */
function useNarrow() {
  const query = '(max-width: 767px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

const personName = (p: Person) => [p.firstName, p.lastName].filter(Boolean).join(' ') || 'без имени';
const personStatus = (p: Person) =>
  p.blockedAt ? <span className="text-rose-700">заблокировал бота</span> : p.banned ? <span className="text-rose-700">заблокирован админом</span> : p.inBot ? '✓ в боте' : '—';
const personApp = (p: Person) =>
  p.appOpened ? (
    <>
      ✓ открыл{p.userId && <> · <Link className="text-sky-700 underline" to={`/users/${p.userId}`}>профиль</Link></>}
      <div className="text-xs text-slate-500">уроков: {p.lessons} · {p.xp} XP{p.city ? ` · ${p.city}` : ''}</div>
    </>
  ) : (
    <span className="text-slate-500">не открывал</span>
  );
const personContact = (p: Person) => (
  <>
    {p.username ? <a className="text-sky-700 underline" href={`https://t.me/${p.username}`} target="_blank" rel="noreferrer">@{p.username}</a> : 'без @username'}
    {' · '}<span className="font-mono">{p.telegramId}</span>
  </>
);
const cameAt = (p: Person) => new Date(p.firstAt).toLocaleString('ru', { dateStyle: 'short', timeStyle: 'short' });
const lastSeen = (p: Person) => `${ago(p.lastAt)}${p.lastCommand ? ` · ${COMMANDS[p.lastCommand] ?? `/${p.lastCommand}`}` : ''}`;

/** Аудитория бота: все, кто писал боту или открывал приложение, — счётчики, фильтры, поиск, «показать ещё». */
function Audience() {
  const narrow = useNarrow();
  const [filter, setFilter] = useState('all');
  const [days, setDays] = useState(0);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ summary: Record<string, number>; total: number; items: Person[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (skip: number) => {
      setBusy(true);
      try {
        const r = await api(`/audience?filter=${filter}&days=${days}&search=${encodeURIComponent(q)}&skip=${skip}`);
        setData((prev) => ({ ...r, items: skip && prev ? [...prev.items, ...r.items] : r.items }));
        setError('');
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [filter, days, q],
  );
  useEffect(() => void load(0), [load]);
  const s = data?.summary;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-black">Аудитория бота</h1>
        <p className="text-sm text-slate-500">
          Все, кто писал боту или открывал приложение. Сообщения боту учитываются с выкладки этой версии; раньше сохранялись только пользователи приложения и
          игроки /quiz — они здесь тоже есть.
        </p>
      </div>
      {s && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-audience-summary>
          <Stat label="Всего людей" value={s.total} sub={`активны за 7 дней: ${s.active7}`} />
          <Stat label="Новые" value={`${s.new1} / ${s.new7} / ${s.new30}`} sub="за сутки / 7 дней / 30 дней" />
          <Stat label="Открыли приложение" value={s.app} sub={s.total ? `${Math.round((s.app / s.total) * 100)}% от всех` : undefined} />
          <Stat label="Только бот" value={s.botOnly} sub={`заблокировали бота: ${s.blocked}`} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {AUDIENCE_FILTERS.map(([id, label]) => (
          <button key={id} className={filter === id ? 'btn-p' : 'btn-s'} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <select className="inp md:w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Период">
          {AUDIENCE_PERIODS.map(([d, label]) => (
            <option key={d} value={d}>
              Пришли {label}
            </option>
          ))}
        </select>
        <form onSubmit={(e) => { e.preventDefault(); setQ(search.trim()); }} className="flex min-w-0 gap-2 md:max-w-md md:flex-1">
          <input className="inp" placeholder="Имя, @username или Telegram ID" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn-p">Найти</button>
        </form>
      </div>
      {error && <p className="text-rose-600">{error}</p>}
      {narrow ? (
        <div className="space-y-2">
          {data?.items.map((p) => (
            <div key={p.telegramId} className="panel space-y-1 p-3 text-sm" data-audience-row={p.telegramId}>
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold">{personName(p)}</div>
                <div className="shrink-0 text-xs">{personStatus(p)}</div>
              </div>
              <div className="text-xs text-slate-500">{personContact(p)}</div>
              <div className="text-xs text-slate-500">Пришёл {cameAt(p)} · {lastSeen(p)}</div>
              {p.startParam && <div className="text-xs">Откуда: {source(p.startParam)}</div>}
              <div className="flex items-start justify-between gap-2">
                <div>{personApp(p)}</div>
                <div className="text-xs text-slate-500">{p.language?.toUpperCase() ?? ''}</div>
              </div>
            </div>
          ))}
          {data && !data.items.length && <p className="text-slate-500">Никого не нашлось</p>}
        </div>
      ) : (
        <div className="panel overflow-x-auto">
          <table className="w-full">
            <thead className="border-b bg-slate-50">
              <tr>
                {['Человек', 'Пришёл', 'Активность', 'Откуда', 'Приложение', 'Язык', 'Статус'].map((h) => (
                  <th key={h} className="th">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.items.map((p) => (
                <tr key={p.telegramId} className="border-b align-top" data-audience-row={p.telegramId}>
                  <td className="td">
                    <div className="font-semibold">{personName(p)}</div>
                    <div className="text-xs text-slate-500">{personContact(p)}</div>
                  </td>
                  <td className="td whitespace-nowrap">{cameAt(p)}</td>
                  <td className="td whitespace-nowrap">
                    {ago(p.lastAt)}
                    {p.lastCommand && <div className="text-xs text-slate-500">{COMMANDS[p.lastCommand] ?? `/${p.lastCommand}`}</div>}
                  </td>
                  <td className="td">{source(p.startParam)}</td>
                  <td className="td">{personApp(p)}</td>
                  <td className="td">{p.language?.toUpperCase() ?? '—'}</td>
                  <td className="td whitespace-nowrap">{personStatus(p)}</td>
                </tr>
              ))}
              {data && !data.items.length && (
                <tr>
                  <td className="td text-slate-500" colSpan={7}>Никого не нашлось</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center gap-3">
        <span className="text-sm text-slate-500">Показано {data?.items.length ?? 0} из {data?.total ?? 0}</span>
        {data && data.items.length < data.total && (
          <button className="btn-s" disabled={busy} onClick={() => void load(data.items.length)}>
            {busy ? 'Загрузка…' : 'Показать ещё'}
          </button>
        )}
        {busy && !data && <span className="text-sm">Загрузка…</span>}
      </div>
    </div>
  );
}

const USER_FILTERS: [string, string][] = [
  ['all', 'Все'],
  ['new', 'Новые за сутки'],
  ['active', 'Заходили за сутки'],
  ['premium', 'Premium'],
  ['guests', 'Вне Telegram'],
  ['banned', 'Заблокированные'],
];

function Users() {
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') ?? 'all';
  const q = params.get('q') ?? '';
  const [search, setSearch] = useState(q);
  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (skip: number) => {
      setBusy(true);
      try {
        const r = await api(`/users?filter=${filter}&search=${encodeURIComponent(q)}&skip=${skip}`);
        setItems((prev) => (skip ? [...prev, ...r.items] : r.items));
        setTotal(r.total);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [filter, q],
  );
  useEffect(() => void load(0), [load]);
  const set = (patch: Record<string, string>) => setParams({ filter, q, ...patch }, { replace: true });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Пользователи приложения"
        subtitle={<>Те, у кого есть аккаунт в Mini App или в приложении вне Telegram. Всех, кто писал боту, — в разделе <Link className="link" to="/audience">«Аудитория бота»</Link>.</>}
      />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Отбор">
        {USER_FILTERS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={filter === k} className={cx('chip', filter === k && 'chip-on')} onClick={() => set({ filter: k })}>
            {label}
          </button>
        ))}
      </div>
      {/* Группы вовлечённости (страница «Вовлечённость»): кто играет каждый день, кто пропал, кто так и не начал. */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Вовлечённость">
        <span className="eyebrow mr-1">Вовлечённость:</span>
        {SEG_ORDER.map((k) => (
          <button key={k} type="button" aria-pressed={filter === k} title={SEG_META[k].hint} className={cx('chip', filter === k && 'chip-on')} onClick={() => set({ filter: k })} data-user-segment={k}>
            <span className="h-2 w-2 rounded-full" style={{ background: SEG_META[k].color }} aria-hidden /> {SEG_META[k].label}
          </button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); set({ q: search.trim() }); }} className="flex max-w-xl gap-2">
        <input className="inp" placeholder="Имя, @username или Telegram ID" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn-p">Найти</button>
      </form>
      {error && <p className="text-coral">{error}</p>}
      <Card bodyClass="overflow-x-auto p-0" title={`Найдено: ${total}`} subtitle={items.length < total ? `показано ${items.length}` : undefined}>
        <table className="w-full">
          <thead className="border-b border-line">
            <tr>
              {['Пользователь', 'Вовлечённость', 'Telegram ID', 'Уровень', 'XP', 'Польский', 'Premium', 'Создан', 'Был', ''].map((h) => (
                <th key={h} className="th">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((u: any) => (
              <tr key={u.id} className="border-b border-line last:border-0">
                <td className="td">
                  <span className="font-semibold text-night">{u.firstName || '—'}</span> {u.username && <span className="text-slate-500">@{u.username}</span>}{' '}
                  {u.isBanned && <span className="badge badge-red">заблокирован</span>} {u.telegramId < 0 && <span className="badge badge-sky">вне Telegram</span>}
                </td>
                <td className="td"><ScoreBadge e={u.engagement} /></td>
                <td className="td font-mono text-xs">{u.telegramId}</td>
                <td className="td">{u.progress?.playerLevel}</td>
                <td className="td">{u.progress?.xpTotal}</td>
                <td className="td">{u.progress?.languageLevel}</td>
                <td className="td">{u.subscriptions.length ? <span className="badge badge-gold">👑 Premium</span> : '—'}</td>
                <td className="td whitespace-nowrap">{new Date(u.createdAt).toLocaleDateString('ru')}</td>
                <td className="td whitespace-nowrap text-slate-500">{ago(new Date(u.lastSeenAt).getTime())}</td>
                <td className="td"><Link className="link" to={`/users/${u.id}`}>подробнее</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!items.length && !busy && <p className="p-4 text-sm text-slate-500">Никого не нашлось</p>}
      </Card>
      {items.length < total && (
        <button className="btn-s" disabled={busy} onClick={() => load(items.length)}>
          {busy ? 'Загрузка…' : `Показать ещё (${total - items.length})`}
        </button>
      )}
    </div>
  );
}

const LANG_RU: Record<string, string> = { uk: 'украинский', ru: 'русский', en: 'английский' };
const CITY_SOURCE: Record<string, string> = { journey: 'по пути', placement: 'входной тест' };

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-semibold text-night">{children}</dd>
    </div>
  );
}

/** Написать игроку от имени бота: обычное сообщение в его чат с ботом (поддержка, ответ на вопрос). */
function MessagePlayer({ id, name, blocked }: { id: string; name: string; blocked: boolean }) {
  const { run } = useFeedback();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Card title="Написать игроку" subtitle="сообщение придёт от бота в чат с игроком; игрок может ответить только через /paysupport" data-message-player>
      {blocked && <p className="mb-3 text-sm text-[#ff9aa8]">Игрок заблокировал бота — сообщение не дойдёт.</p>}
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          if (await run(() => api(`/users/${id}/message`, { body: { text } }), `Сообщение отправлено: ${name}`)) setText('');
          setBusy(false);
        }}
      >
        <label className="sr-only" htmlFor="msg-player">
          Текст сообщения
        </label>
        <textarea id="msg-player" className="inp min-h-[80px]" maxLength={3500} value={text} placeholder="Например: «Premium уже включён, перезапустите приложение»" onChange={(e) => setText(e.target.value)} />
        <div className="flex items-center justify-between gap-2">
          <button className="btn-p" disabled={busy || !text.trim()}>
            {busy ? 'Отправка…' : 'Отправить'}
          </button>
          <span className="text-xs text-slate-500">{text.length} / 3500</span>
        </div>
      </form>
    </Card>
  );
}

/** Вовлечённость игрока: оценка, группа, разделы за 14 дней и полоса активности за 5 недель (насыщенность — XP за день). */
function EngagementBlock({ e, activity }: { e: any; activity: { day: string; xp: number; lessons: number; seconds: number }[] }) {
  if (!e) return null;
  const byDay = new Map(activity.map((a) => [a.day, a]));
  const today = new Date();
  const days = Array.from({ length: 35 }, (_, i) => {
    const d = new Date(today.getTime() - (34 - i) * 86_400_000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  });
  const maxXp = Math.max(1, ...activity.map((a) => a.xp));
  const minutes = Math.round(activity.reduce((s, a) => s + a.seconds, 0) / 60);
  return (
    <Card title="Вовлечённость" subtitle={`${SEG_META[e.segment as keyof typeof SEG_META].hint}. Оценка: дни за 14 (до 60) + серия (до 20) + разнообразие разделов (до 20).`} data-user-engagement>
      <div className="flex flex-wrap items-center gap-5">
        <ScoreBadge e={e} />
        <div className="text-sm text-slate-600">
          Активных дней: <b className="text-night">{e.activeDays7}</b> из 7 · <b className="text-night">{e.activeDays14}</b> из 14 · за 5 недель {activity.length} дн., {minutes} мин
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['lessons', 'missions', 'daily_quiz', 'league'].map((k) => (
            <span key={k} className={cx('badge', e.features.includes(k) ? 'badge-green' : 'badge-gray')}>
              {e.features.includes(k) ? '✓' : '·'} {FEATURE_LABEL[k]}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-4 grid max-w-[280px] grid-cols-7 gap-1.5" role="list" aria-label="Активность за 5 недель">
        {days.map((d) => {
          const a = byDay.get(d);
          return (
            <span
              key={d}
              role="listitem"
              className="heat-cell"
              title={`${d.slice(8, 10)}.${d.slice(5, 7)}: ${a ? `${a.xp} XP, уроков ${a.lessons}, ${Math.round(a.seconds / 60)} мин` : 'не занимался'}`}
              aria-label={`${d.slice(8, 10)}.${d.slice(5, 7)}: ${a ? `${a.xp} XP` : 'не занимался'}`}
              style={{ background: a ? `rgb(47 211 154 / ${0.25 + (0.75 * a.xp) / maxXp})` : 'rgb(255 255 255 / 0.05)', boxShadow: a && a.xp === maxXp ? '0 0 10px rgb(47 211 154 / 0.8)' : undefined }}
            />
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-slate-500">5 недель: слева направо, сверху вниз — последняя клетка сегодня; ярче — больше XP за день.</p>
    </Card>
  );
}
const FEATURE_LABEL: Record<string, string> = { lessons: 'уроки', missions: 'миссии', daily_quiz: 'вопрос дня', league: 'лига' };

function UserDetail({ admin }: { admin: Admin }) {
  const { id } = useParams();
  const { data: u, error, reload } = useLoad<any>(() => api(`/users/${id}`), [id]);
  const [days, setDays] = useState(30);
  const { run, ask, confirm } = useFeedback();
  if (error) return <p className="text-coral">{error}</p>;
  if (!u) return <p>Загрузка…</p>;
  const act = async (path: string, body: any, ok: string) => {
    if (await run(() => api(path, { body }), ok)) reload();
  };
  const live = (u.subscriptions as any[]).find((s) => ['ACTIVE', 'CANCELLED'].includes(s.status) && new Date(s.expiresAt).getTime() > Date.now());
  const current = (u.cities as any[]).find((c) => c.cityId === u.progress?.currentCityId);
  // Входной тест (2026-11-16) определяет уровень A0…B2; уровень заданий A2+ — трудные версии уроков.
  const placementResult = u.profile?.placementLevel ? `уровень ${u.profile.placementLevel}` : null;
  const studyLevel = (u.progress?.studyLevel as string | null | undefined) ?? null;
  const name = `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Без имени';
  return (
    <div className="space-y-4">
      <div className="panel flex flex-wrap items-center gap-4 p-5" data-user-head>
        {u.photoUrl ? (
          <img src={u.photoUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" />
        ) : (
          <span className="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-sky to-brand text-2xl font-black text-white">{name[0]?.toUpperCase()}</span>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-black tracking-tight text-night">
            {name} {u.username && <span className="text-lg font-semibold text-slate-500">@{u.username}</span>}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="badge badge-gray font-mono">ID {u.telegramId}</span>
            {live && <span className="badge badge-gold">👑 Premium до {new Date(live.expiresAt).toLocaleDateString('ru')}</span>}
            {u.isBanned && <span className="badge badge-red">заблокирован{u.banReason ? `: ${u.banReason}` : ''}</span>}
            {u.telegramId < 0 && <span className="badge badge-sky">вне Telegram</span>}
            {u.bot?.blockedAt && <span className="badge badge-red">заблокировал бота</span>}
            {u.settings && <span className={cx('badge', u.settings.notificationsEnabled ? 'badge-green' : 'badge-gray')}>{u.settings.notificationsEnabled ? `напоминания в ${u.settings.reminderHour}:00` : 'напоминания выключены'}</span>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Уровень" value={u.progress?.playerLevel} />
        <Stat label="XP" value={u.progress?.xpTotal} />
        <Stat label="Польский" value={u.progress?.languageLevel} />
        <Stat label="Серия" value={`${u.progress?.streakCurrent} (рекорд ${u.progress?.streakBest})`} />
        <Stat label="Złotki" value={u.wallet?.balance} />
      </div>

      <EngagementBlock e={u.engagement} activity={u.activity ?? []} />

      <Card title="Профиль" data-user-facts>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
          <Fact label="Зарегистрирован">{new Date(u.createdAt).toLocaleString('ru')}</Fact>
          <Fact label="Последний вход">{ago(new Date(u.lastSeenAt).getTime())}</Fact>
          <Fact label="Знакомство">{u.onboardedAt ? `пройдено ${new Date(u.onboardedAt).toLocaleDateString('ru')}` : 'не пройдено'}</Fact>
          <Fact label="Откуда пришёл">
            {u.traffic ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <ChannelChip k={u.traffic.channel as ChannelKey} />
                {u.traffic.link ? <span className="text-xs text-slate-500">ссылка «{u.traffic.link.title}»</span> : u.traffic.param && u.traffic.channel !== 'invite' ? <code className="text-xs">{u.traffic.param}</code> : null}
              </span>
            ) : sourceLabel(u.source ?? 'none')}
          </Fact>
          <Fact label="Заявленный уровень">{u.profile?.selfLevel ?? '—'}</Fact>
          <Fact label="Входной тест">{placementResult ?? 'не проходил'}</Fact>
          <Fact label="Уровень заданий">{studyLevel ? `${studyLevel} (трудные версии уроков)` : 'обычные версии'}</Fact>
          <Fact label="Текущий город">{current?.city?.namePl ?? '—'}</Fact>
          <Fact label="Пройдено уроков">{u.progress?.lessonsCompleted ?? 0} · слов {u.progress?.wordsLearned ?? 0}</Fact>
          <Fact label="Язык интерфейса">{LANG_RU[u.settings?.uiLanguage] ?? u.settings?.uiLanguage ?? '—'}</Fact>
          <Fact label="Часовой пояс">{u.settings?.timezone ?? '—'}</Fact>
          <Fact label="Цель в день">{u.settings?.dailyGoalMinutes ? `${u.settings.dailyGoalMinutes} мин` : '—'}</Fact>
          <Fact label="Последний день занятий">{u.progress?.lastActiveDay ?? '—'}</Fact>
        </dl>
      </Card>

      <Card title="Вопросы дня" subtitle="последние 14 дней: дошёл ли вопрос, ответил ли, верно ли" data-user-daily>
        {u.dailyQuiz?.length ? (
          <ul className="divide-y divide-line text-sm">
            {(u.dailyQuiz as { day: string; prompt: string; status: string; answeredAt: number | null; correct: boolean | null }[]).map((d) => (
              <li key={d.day} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                <span className="w-14 shrink-0 tabular-nums text-slate-500">{d.day.slice(8, 10)}.{d.day.slice(5, 7)}</span>
                <span className="min-w-0 flex-1">{d.prompt}</span>
                <span className="text-xs">
                  {d.status !== 'SENT' ? (
                    <span className="text-[#ff9aa8]">не дошёл</span>
                  ) : !d.answeredAt ? (
                    <span className="text-slate-500">без ответа</span>
                  ) : d.correct ? (
                    <span className="font-semibold text-[#5eeab0]">✓ верно</span>
                  ) : (
                    <span className="font-semibold text-[#ff9aa8]">✗ неверно</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Вопросов дня ещё не было.</p>
        )}
      </Card>

      <Card title="Действия">
        <div className="flex flex-wrap items-center gap-3">
          <button
            className={u.isBanned ? 'btn-s' : 'btn-d'}
            onClick={async () => {
              if (u.isBanned) return void act(`/users/${id}/ban`, { banned: false }, 'Игрок разблокирован');
              // «Отмена» в окне — блокировки нет (раньше пустая причина всё равно блокировала).
              const reason = await ask({
                title: `Заблокировать «${name}»?`,
                body: 'Игрок не сможет пользоваться приложением, пока его не разблокируют.',
                label: 'Причина (видна только в админке)',
                optional: true,
                confirm: 'Заблокировать',
                danger: true,
              });
              if (reason === null) return;
              void act(`/users/${id}/ban`, { banned: true, reason: reason || undefined }, 'Игрок заблокирован');
            }}
          >
            {u.isBanned ? 'Разблокировать' : 'Заблокировать'}
          </button>
          {admin.role === 'SUPERADMIN' && (
            <>
              <span className="mx-1 hidden h-6 w-px bg-line sm:block" />
              <input className="inp w-24" type="number" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Дней Premium" />
              <button className="btn-p" disabled={!(days >= 1)} onClick={() => act(`/users/${id}/premium`, { days }, `Premium выдан на ${days} дн.`)}>Выдать Premium на {days || 0} дн.</button>
              <button
                className="btn-s"
                disabled={!live}
                onClick={async () => {
                  const ok = await confirm({
                    title: `Отменить Premium у «${name}»?`,
                    body: (
                      <>
                        <p>Доступ пропадёт сразу.</p>
                        <p>Подписка Stars в самом Telegram этим не отменяется — если она была, списания продолжатся. Вернуть звёзды за платёж можно ниже, в журнале платежей.</p>
                      </>
                    ),
                    confirm: 'Отменить Premium',
                    danger: true,
                  });
                  if (ok) void act(`/users/${id}/premium`, { revoke: true }, 'Premium отменён');
                }}
              >
                Отменить Premium
              </button>
            </>
          )}
        </div>
      </Card>

      {u.telegramId > 0 && <MessagePlayer id={id!} name={name} blocked={!!u.bot?.blockedAt} />}

      <div className="grid gap-4 xl:grid-cols-2">
        <Table title="Города" rows={(u.cities as any[]).map((c) => ({ ...c, sourceRu: CITY_SOURCE[c.source] ?? c.source }))} cols={[['city.namePl', 'Город'], ['sourceRu', 'Как открыт'], ['unlockedAt', 'Открыт'], ['bossPassedAt', 'Экзамен']]} />
        <Table title="Подписки" rows={u.subscriptions} cols={[['planCode', 'План'], ['status', 'Статус'], ['expiresAt', 'До']]} />
        <Table title="Сессии обучения" rows={u.sessions} cols={[['mode', 'Режим'], ['lesson.slug', 'Урок'], ['correct', '✓'], ['total', 'Σ'], ['xpAwarded', 'XP'], ['startedAt', 'Начало']]} />
        <Table title="Начисления XP" rows={u.xpEvents} cols={[['reason', 'Причина'], ['amount', 'XP'], ['createdAt', 'Когда']]} />
        <Table title="Кошелёк" rows={u.transactions} cols={[['reason', 'Причина'], ['amount', 'Сумма'], ['createdAt', 'Когда']]} />
      </div>
      {u.payments?.length > 0 && <PaymentLog user={id} superadmin={admin.role === 'SUPERADMIN'} onRefund={reload} />}
    </div>
  );
}

function Table({ title, rows, cols }: { title: string; rows: any[]; cols: [string, string][] }) {
  const fmt = (v: any) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v).toLocaleString('ru') : show(v));
  return (
    // Прокручиваемая таблица доступна с клавиатуры (WCAG 2.1.1: scrollable-region-focusable).
    <div className="panel overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
      <h2 className="flex items-center justify-between border-b px-4 py-3 text-[15px] font-bold text-night">
        {title} <span className="text-xs font-semibold text-slate-500">{rows?.length ?? 0}</span>
      </h2>
      <table className="w-full">
        <thead>
          <tr>{cols.map(([, l]) => <th key={l} className="th">{l}</th>)}</tr>
        </thead>
        <tbody>
          {rows?.length ? rows.map((r, i) => (
            <tr key={i} className="border-t">{cols.map(([k]) => <td key={k} className="td">{fmt(get(r, k))}</td>)}</tr>
          )) : <tr><td className="td text-slate-500" colSpan={cols.length}>пусто</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

type NavItem = [to: string, label: string, icon: string];

type Attention = { support: number; reports: number; errors: number; exerciseReports: number };

/** Меню по разделам; что видно — зависит от роли (как и раньше: сервер всё равно проверяет права сам). */
function navGroups(role: Admin['role']): [string, NavItem[]][] {
  const content = RESOURCES.filter((x) => x.name !== 'plans' && x.name !== 'campaigns').map((d): NavItem => [`/r/${d.name}`, d.title, '•']);
  const groups: [string, NavItem[]][] = [['Главное', [['/', 'Обзор', '📊'], ...(role !== 'EDITOR' ? ([['/traffic', 'Источники', '🧭'], ['/errors', 'Ошибки', '⚠️'], ['/speed', 'Скорость', '⚡']] as NavItem[]) : [])]]];
  if (role !== 'EDITOR') {
    groups.push(['Игроки', [['/engagement', 'Вовлечённость', '📈'], ['/league', 'Лига', '🏆'], ['/users', 'Пользователи', '👥'], ['/audience', 'Аудитория бота', '🤝'], ['/support', 'Поддержка', '💬'], ['/reports', 'Жалобы', '🚩']]]);
    groups.push(['Деньги', [['/payments', 'Платежи', '⭐'], ...(role === 'SUPERADMIN' ? ([['/r/plans', 'Тарифы', '👑']] as NavItem[]) : [])]]);
  }
  if (role !== 'SUPPORT') groups.push(['Контент', [['/readiness', 'Готовность', '✅'], ['/exercise-reports', 'Ошибки в заданиях', '🛠'], ...content, ...(role === 'SUPERADMIN' ? ([['/rewards', 'Награды', '🎁']] as NavItem[]) : []), ['/audio', 'Аудиобиблиотека', '🎧']]]);
  if (role === 'SUPERADMIN') {
    groups.push(['Бот', [['/daily-quiz', 'Вопрос дня', '🧠'], ['/channel', 'Канал', '📢'], ['/engage', 'Карточки бота', '💌'], ['/campaigns', 'Рассылки', '📣'], ['/bot', 'Бот', '🤖']]]);
    groups.push(['Система', [['/audit', 'Журнал действий', '📜'], ['/admins', 'Администраторы', '🔐']]]);
  } else if (role === 'SUPPORT') {
    groups.push(['Бот', [['/daily-quiz', 'Вопрос дня', '🧠'], ['/channel', 'Канал', '📢'], ['/engage', 'Карточки бота', '💌']]]);
  }
  return groups;
}

/** Число на пункте меню: сколько ждёт внимания (ошибки за сутки, открытые обращения, жалобы). */
const NAV_COUNT: Record<string, [keyof Attention, string]> = {
  '/errors': ['errors', 'ошибок за сутки'],
  '/support': ['support', 'открытых обращений'],
  '/reports': ['reports', 'игроков с жалобами'],
  '/exercise-reports': ['exerciseReports', 'заданий с жалобами'],
};

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span className="relative grid h-10 w-10 place-items-center rounded-xl text-sm font-black text-white" style={{ background: 'linear-gradient(135deg, #5b5ff7, #22d3ee)', boxShadow: '0 0 22px -4px rgb(34 211 238 / 0.85), 0 0 0 1px rgb(255 255 255 / 0.15) inset' }}>
        PG
      </span>
      <span className="leading-tight">
        <span className="block text-[15px] font-black tracking-tight">
          <span className="text-[#ff8a9a]">POLSKI</span> <span className="text-[#ffd27a]">GO</span>
        </span>
        <span className="block text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[#8fd3ff]">центр управления</span>
      </span>
    </div>
  );
}

export function App() {
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [checked, setChecked] = useState(!hasToken());
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (hasToken()) api<Admin>('/me').then(setAdmin).catch(() => setToken(null)).finally(() => setChecked(true));
  }, []);
  const groups = useMemo(() => (admin ? navGroups(admin.role) : []), [admin]);
  // Что ждёт внимания — числами прямо на пунктах меню (ошибки за сутки, открытые обращения, жалобы), чтобы видеть с любой страницы.
  // Обновляется раз в 5 минут, пока вкладка открыта (админка может весь день висеть открытой). Редактору эти разделы не нужны.
  const [attention, setAttention] = useState<Attention | null>(null);
  const loadAttention = useCallback(() => {
    if (document.visibilityState === 'hidden') return;
    api<Attention>('/attention')
      .then(setAttention)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!admin || admin.role === 'EDITOR') return;
    loadAttention();
    const t = setInterval(loadAttention, 5 * 60_000);
    document.addEventListener('visibilitychange', loadAttention);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', loadAttention);
    };
  }, [admin, loadAttention]);

  if (!checked) return null;
  if (!admin) return <Login onLogin={setAdmin} />;
  return (
    <div className="min-h-screen md:flex">
      <a href="#main" className="sr-only z-50 rounded-xl bg-surface px-4 py-2 font-semibold text-night shadow focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Перейти к содержимому
      </a>
      {/* На телефоне меню прячется за кнопкой, на широком экране — тёмная колонка слева. */}
      <header className="admin-sidebar sticky top-0 z-20 flex items-center justify-between px-4 py-2.5 text-white shadow-md md:hidden">
        <Brand />
        <button className="rounded-xl border border-white/20 px-3 py-1.5 text-sm font-semibold text-white" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          {menu ? '✕ Закрыть' : '☰ Меню'}
        </button>
      </header>
      <aside className={cx(menu ? 'block' : 'hidden', 'admin-sidebar shrink-0 text-white md:sticky md:top-0 md:block md:h-screen md:w-60 md:overflow-y-auto')}>
        <div className="hidden px-5 pb-4 pt-5 md:block">
          <Brand />
        </div>
        <nav className="space-y-3 px-3 py-3 md:py-0">
          {groups.map(([title, items]) => (
            <div key={title}>
              <div className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#8291b8]">{title}</div>
              <div className="space-y-0.5">
                {items.map(([to, label, icon]) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === '/'}
                    onClick={() => setMenu(false)}
                    className={({ isActive }) =>
                      cx('nav-item flex items-center gap-2.5 rounded-xl px-3 py-[6px] text-[13.5px] transition', isActive ? 'is-active font-semibold text-white' : 'text-[#b5c1df] hover:bg-white/5 hover:text-white')
                    }
                  >
                    <span className="w-5 text-center text-[13px] opacity-80" aria-hidden>{icon}</span>
                    {label}
                    {NAV_COUNT[to] && attention && attention[NAV_COUNT[to][0]] > 0 && (
                      <span
                        className={cx('ml-auto rounded-full px-1.5 py-px text-[11px] font-bold', to === '/errors' ? 'bg-coral text-white' : 'bg-gold text-ink')}
                        data-nav-count={NAV_COUNT[to][0]}
                        {...(to === '/errors' ? { 'data-nav-errors': '' } : {})}
                      >
                        {attention[NAV_COUNT[to][0]]}
                        <span className="sr-only"> {NAV_COUNT[to][1]}</span>
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="m-3 rounded-xl border border-line p-3 text-xs text-[#b5c1df]" style={{ background: 'rgb(255 255 255 / 0.03)' }}>
          <div className="truncate font-semibold text-white">{admin.email}</div>
          <div>{ROLE_RU[admin.role] ?? admin.role}</div>
          <button className="mt-2 font-semibold text-[#ff7a88] hover:underline" onClick={() => { setToken(null); location.reload(); }}>
            Выйти
          </button>
        </div>
      </aside>
      <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-5 outline-none md:px-8 md:py-7">
        <div className="mx-auto max-w-[1280px]">
          <Routes>
            <Route path="/" element={<Dashboard analytics={admin.role !== 'EDITOR'} />} />
            <Route path="/errors" element={<Errors />} />
            <Route path="/speed" element={<Speed />} />
            <Route path="/readiness" element={<Readiness />} />
            <Route path="/traffic" element={<Traffic superadmin={admin.role === 'SUPERADMIN'} />} />
            {RESOURCES.filter((d) => d.name !== 'campaigns').map((d) => (
              <Route key={d.name} path={`/r/${d.name}`} element={<ResourceList key={d.name} def={d} />} />
            ))}
            {RESOURCES.map((d) => (
              <Route key={`${d.name}-e`} path={`/r/${d.name}/:id`} element={<ResourceEdit key={d.name} def={d} />} />
            ))}
            <Route path="/audience" element={<Audience />} />
            <Route path="/engagement" element={<Engagement />} />
            <Route path="/league" element={<League />} />
            <Route path="/users" element={<Users />} />
            <Route path="/users/:id" element={<UserDetail admin={admin} />} />
            <Route path="/payments" element={<Money superadmin={admin.role === 'SUPERADMIN'} />} />
            <Route path="/support" element={<Support superadmin={admin.role === 'SUPERADMIN'} onChange={loadAttention} />} />
            <Route path="/reports" element={<Reports onChange={loadAttention} />} />
            <Route path="/exercise-reports" element={<ExerciseReports onChange={loadAttention} />} />
            <Route path="/rewards" element={<Rewards />} />
            <Route path="/bot" element={<Bot />} />
            <Route path="/campaigns" element={<Campaigns />} />
            <Route path="/daily-quiz" element={<DailyQuiz superadmin={admin.role === 'SUPERADMIN'} />} />
            <Route path="/channel" element={<Channel superadmin={admin.role === 'SUPERADMIN'} />} />
            <Route path="/engage" element={<EngageCards superadmin={admin.role === 'SUPERADMIN'} />} />
            <Route path="/r/campaigns" element={<Navigate to="/campaigns" replace />} />
            <Route path="/audio" element={<AudioLibrary admin={admin} />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/admins" element={<Admins me={admin.id} />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}
