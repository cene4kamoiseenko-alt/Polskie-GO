/**
 * Вход в «Мой год» на главной (docs/RECAP_RU.md): с 15 декабря по 15 января у того, кто уже занимался. Пока календарь не долистан —
 * заметная карточка сразу под уроком (place="top"), потом — тихая строка ниже (place="low"). Картинок не тянет: листок нарисован стилями.
 */
import { useNavigate } from 'react-router-dom';
import { useT } from '../i18n';
import { haptic } from '../lib/telegram';
import { useMe } from '../lib/queries';
import { recapSeen, recapYear } from '../lib/recap';
import { Icon } from './Icon';

export function RecapCard({ place }: { place: 'top' | 'low' }) {
  const { t } = useT();
  const nav = useNavigate();
  const me = useMe().data;
  const year = me ? recapYear(me.settings.timezone) : null;
  if (!me || year === null || !me.progress.xpTotal) return null;
  const seen = recapSeen(year);
  if (seen !== (place === 'low')) return null;
  return (
    <button type="button" className="recap-card" data-recap-card={place} onClick={() => { haptic.tap(); nav('/recap'); }}>
      <span className="recap-leaf" aria-hidden><i lang="pl">grudzień</i><b>31</b></span>
      <span className="min-w-0 flex-1">
        <strong>{t(seen ? 'recap_card_again' : 'recap_card_title', { year })}</strong>
        {!seen && <small>{t('recap_card_text')}</small>}
      </span>
      <Icon name="chevron-right" size={20} className="shrink-0" />
    </button>
  );
}
