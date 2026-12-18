import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { objects, visibleObject, type RoomObject } from '../lib/room/objects';
import { store } from '../lib/storage';
import { Icon } from './Icon';
import { Sheet } from './ui';

function loadWords(key: string) {
  try {
    const saved: unknown = JSON.parse(store.get(key) ?? '[]');
    if (Array.isArray(saved)) return objects.filter((item) => saved.includes(item.pl)).map((item) => item.pl);
  } catch {
    // The local notebook can be recreated by touching the objects again.
  }
  return [];
}

export function RoomWords({
  user,
  winter,
  word,
  items,
}: {
  items: readonly string[];
  user: string;
  winter: boolean;
  word?: RoomObject;
}) {
  const { t, lang } = useT();
  const key = 'pg:room-words:v1:' + user;
  const [found, setFound] = useState(() => loadWords(key));
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [answer, setAnswer] = useState<RoomObject>();
  useEffect(() => {
    if (!word || found.includes(word.pl)) return;
    const updated = [...found, word.pl];
    store.set(key, JSON.stringify(updated));
    setFound(updated);
  }, [word, found, key]);

  const available = objects.filter((o) => visibleObject(o, winter, items));
  const count = available.filter((o) => found.includes(o.pl)).length;
  const complete = count === available.length;
  const title = t('house_words');
  return (
    <>
      <button
        className="room-notebook"
        data-room-words
        onClick={() => {
          setOpen(true);
          setHidden(false);
          setAnswer(undefined);
        }}
        type="button"
      >
        <Icon name="book" size={20} />
        <span className="min-w-0 flex-1 text-left">{title}</span>
        <span className="tabular-nums" data-room-found={count}>
          {count} / {available.length}
        </span>
        <Icon name={complete ? 'check' : 'chevron-right'} size={18} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} label={title}>
        <div className="px-4 pb-6">
          <h3 className="text-xl font-black">
            {title} · {count} / {available.length}
          </h3>
          <p className="muted mt-2 text-sm font-bold">{t(complete ? 'house_words_done' : 'house_words_hint')}</p>
          {count > 0 && (
            <button
              type="button"
              className="btn btn-ghost my-3 min-h-[44px] w-full"
              aria-pressed={hidden}
              onClick={() => {
                setHidden(!hidden);
                setAnswer(undefined);
              }}
            >
              {t(hidden ? 'house_words_show' : 'house_words_hide')}
            </button>
          )}
          <ul className="mt-2 grid gap-2">
            {available.map((item) => {
              const known = found.includes(item.pl);
              const reveal = !hidden || answer === item;
              return (
                <li key={item.pl} className="rounded-2xl" style={{ background: 'var(--bg-elev)' }}>
                  <button
                    type="button"
                    className="flex min-h-[48px] w-full items-center gap-2 px-3 py-2 text-sm font-bold"
                    disabled={!hidden || !known}
                    onClick={() => setAnswer(reveal ? undefined : item)}
                  >
                    <Icon name={known ? 'check' : 'pin'} size={17} className={known ? 'text-emerald-500' : 'muted'} />
                    <span className="min-w-0 flex-1 text-left" lang={known ? 'pl' : lang}>
                      {known ? item.pl : item[lang]}
                    </span>
                    <span className="muted max-w-[52%] text-right">
                      {known ? (reveal ? item[lang] : '?') : t('house_words_find')}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </Sheet>
    </>
  );
}
