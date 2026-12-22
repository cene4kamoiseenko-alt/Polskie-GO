/**
 * Первый запуск вне Telegram (Android-приложение, веб): аккаунт ещё не создан. Два пути — начать как гость (аккаунт на этом устройстве) или войти по коду
 * из Telegram (прогресс и покупки общие). Сервер — /api/auth/guest и /api/auth/link (services/standalone-auth.ts).
 * Вид — та же сцена, что у заставки и первого шага знакомства (components/Splash.tsx): логотип владельца, Старый город, Бобек; внизу — карточка и кнопки.
 */
import { useState } from 'react';
import { useT } from '../i18n';
import { useStandaloneCopy } from '../lib/standaloneCopy';
import { ApiError, signInAsGuest, signInWithCode } from '../lib/api';
import { haptic } from '../lib/telegram';
import { SplashScene } from '../components/Splash';

export default function Welcome({ onDone }: { onDone: () => void }) {
  const { lang } = useT();
  const t = useStandaloneCopy();
  const [mode, setMode] = useState<'start' | 'code'>('start');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      haptic.success();
      onDone();
    } catch (e) {
      const badCode = e instanceof ApiError && (e.code === 'invalid_code' || e.status === 400);
      const status = e instanceof ApiError ? e.status : 0;
      setError(badCode ? t('welcome_code_bad') : status === 429 ? t('welcome_slow') : status === 503 ? t('welcome_busy') : status === 404 ? t('welcome_off') : t('welcome_net'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SplashScene lift>
      {/* Карточка всегда белая (сцена не зависит от темы), поэтому цвета текста в ней фиксированные. */}
      <main className="welcome-sheet absolute inset-x-0 bottom-0 z-30 mx-auto max-w-md space-y-2 overflow-y-auto px-5 text-center" data-welcome>
        <div className="welcome-card rounded-3xl border-2 border-sky/60 bg-white text-[#14284b] shadow-lg">
          <h1 className="welcome-title font-black leading-tight">{t('welcome_title')}</h1>
          {mode === 'start' ? (
            <p className="welcome-text mt-1 text-balance font-bold leading-snug text-[#3d5168]">{t('welcome_text')}</p>
          ) : (
            <form
              id="welcome-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (code.trim().length >= 6) void run(() => signInWithCode(code.trim()));
              }}
            >
              <p className="welcome-text mt-1 text-balance font-bold leading-snug text-[#3d5168]">{t('welcome_code_hint')}</p>
              <label className="mt-2 block text-left text-sm font-black" htmlFor="welcome-code">{t('welcome_code_label')}</label>
              <input
                id="welcome-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                autoCapitalize="characters"
                autoCorrect="off"
                autoComplete="one-time-code"
                spellCheck={false}
                inputMode="text"
                maxLength={12}
                placeholder="ABCD-EFGH"
                className="mt-1 w-full rounded-2xl border-2 border-[#c3d2e6] bg-[#f4f8fd] px-3 py-2.5 text-center text-lg font-black tracking-widest text-[#14284b] outline-none placeholder:text-[#5f7390] focus:border-sky"
                data-welcome-code
              />
            </form>
          )}
          {error && <p role="alert" className="mt-2 text-sm font-black text-[#c02036]" data-welcome-error>{error}</p>}
        </div>

        {mode === 'start' ? (
          <>
            <button className="btn btn-red w-full text-lg" disabled={busy} onClick={() => run(() => signInAsGuest(lang))} data-welcome-guest>
              {t('welcome_guest')}
            </button>
            <button className="btn btn-ghost w-full bg-white text-ink" disabled={busy} onClick={() => { setError(null); setMode('code'); }} data-welcome-have-code>
              {t('welcome_have_code')}
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-red w-full text-lg" type="submit" form="welcome-form" disabled={busy || code.trim().length < 6} data-welcome-submit>
              {t('welcome_code_go')}
            </button>
            <button type="button" className="btn btn-ghost w-full bg-white text-ink" disabled={busy} onClick={() => { setError(null); setMode('start'); }}>
              {t('welcome_back')}
            </button>
          </>
        )}

        <p className="pt-0.5 text-xs font-bold leading-snug text-[#dce6f2]">
          {t('welcome_privacy_note')}{' '}
          <a className="underline" href={`/terms?lang=${lang}`} target="_blank" rel="noopener" data-welcome-terms>{t('welcome_terms')}</a>
          {' · '}
          <a className="underline" href={`/privacy?lang=${lang}`} target="_blank" rel="noopener">{t('welcome_privacy')}</a>
        </p>
      </main>
    </SplashScene>
  );
}
