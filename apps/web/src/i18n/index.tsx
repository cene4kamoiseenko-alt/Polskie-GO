import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isUiLang, tr as trShared, uiLangFor, type I18n, type UiLang } from '@polski-go/shared';
import { uk, type Dict } from './uk';

/**
 * Словники завантажуються ліниво: у стартовому бандлі лише українська (запасна мова),
 * потрібна мова підвантажується паралельно з авторизацією (див. preloadLang у main.tsx).
 */
const DICTS: Partial<Record<UiLang, Dict>> = { uk };
const LOADERS: Record<UiLang, () => Promise<Dict>> = {
  uk: async () => uk,
  ru: () => import('./ru').then((m) => m.ru),
  en: () => import('./en').then((m) => m.en),
};
const pending: Partial<Record<UiLang, Promise<void>>> = {};

export function preloadLang(lang: UiLang): Promise<void> {
  if (DICTS[lang]) return Promise.resolve();
  return (pending[lang] ??= LOADERS[lang]()
    .then((d) => {
      DICTS[lang] = d;
    })
    .catch(() => {
      delete pending[lang];
    }));
}
export const LOCALES: Record<UiLang, string> = { uk: 'uk-UA', ru: 'ru-RU', en: 'en-GB' };

export type TKey = keyof Dict;
type Ctx = {
  lang: UiLang;
  /** Словарь выбранного языка уже загружен (до этого t() отдаёт запасной украинский): разовые тексты — тосты — ждут его. */
  ready: boolean;
  t: (k: TKey, vars?: Record<string, string | number>) => string; tr: (v: I18n | string | null | undefined) => string; date: (d: string | Date) => string };

const I18nCtx = createContext<Ctx | null>(null);

export function I18nProvider({ lang, children }: { lang: UiLang; children: ReactNode }) {
  const [loaded, setLoaded] = useState(0);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  // Словник, яким відрендерено цей кадр (undefined — показано запасну українську).
  const rendered = DICTS[lang];
  useEffect(() => {
    // Словник міг довантажитись між рендером і цим ефектом (кешований чанк) — тоді просто перемальовуємо,
    // інакше інтерфейс назавжди лишався б запасною мовою.
    if (DICTS[lang]) {
      if (!rendered) setLoaded((n) => n + 1);
      return;
    }
    // Невдалий динамічний імпорт браузер запам'ятовує до перезавантаження, тож повтор тут нічого не дасть:
    // лишається запасна мова, а недовантажені екрани обробляє ScreenBoundary («Перезавантажити»).
    let alive = true;
    void preloadLang(lang).then(() => {
      if (alive && DICTS[lang]) setLoaded((n) => n + 1);
    });
    return () => {
      alive = false;
    };
  }, [lang, rendered]);
  const value = useMemo<Ctx>(() => {
    void loaded;
    const dict = DICTS[lang] ?? uk;
    return {
      lang,
      ready: !!DICTS[lang],
      t: (k, vars) => {
        let s = dict[k] ?? uk[k] ?? k;
        if (vars) for (const [name, val] of Object.entries(vars)) s = s.replaceAll(`{${name}}`, String(val));
        return s;
      },
      tr: (v) => trShared(v ?? '', lang),
      date: (d) => new Date(d).toLocaleDateString(LOCALES[lang], { day: 'numeric', month: 'long', year: 'numeric' }),
    };
  }, [lang, loaded]);
  return <I18nCtx.Provider value={value}>{children}</I18nCtx.Provider>;
}

export function useT() {
  const c = useContext(I18nCtx);
  if (!c) throw new Error('I18nProvider missing');
  return c;
}

/**
 * Мова з минулого запуску (1.0, етап 1.2): словник вибраної в налаштуваннях мови вантажиться одразу, а не після профілю
 * (раніше гравець з англійським Telegram і російським інтерфейсом спершу чекав англійський словник, потім російський).
 */
const LANG_KEY = 'pg_lang';
export function rememberLang(lang: UiLang) {
  try {
    if (localStorage.getItem(LANG_KEY) !== lang) localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* сховище недоступне */
  }
}
export function lastLang(): UiLang | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return isUiLang(v ?? undefined) ? (v as UiLang) : null;
  } catch {
    return null;
  }
}

/** Мова за замовчуванням до завантаження профілю — з Telegram або браузера (правило uiLangFor). */
export function guessLang(code?: string): UiLang {
  return uiLangFor(code ?? navigator.language);
}

/**
 * Мова з профілю, якщо вона серед мов інтерфейсу (у старих профілях могла лишитися польська). Поки профілю немає (заставка,
 * немає зв'язку) — мова минулого запуску, той самий словник, що вже вантажить main.tsx; інакше — здогадка.
 */
export function profileLang(saved: string | undefined, code?: string): UiLang {
  return isUiLang(saved) ? saved : lastLang() ?? guessLang(code);
}
