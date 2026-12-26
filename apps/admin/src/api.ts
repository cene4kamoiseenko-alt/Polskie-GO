const KEY = 'pg_admin_token';

function getToken() {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function setToken(t: string | null) {
  try {
    if (t) sessionStorage.setItem(KEY, t);
    else sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
export const hasToken = () => !!getToken();

/** Коды ошибок сервера → понятный текст. Неизвестный код показывается как есть. */
const ERRORS: Record<string, string> = {
  invalid_credentials: 'Неверный email или пароль',
  unauthorized: 'Нужно войти заново',
  forbidden: 'Недостаточно прав для этого действия',
  not_found: 'Не найдено',
  validation_error: 'Проверьте заполнение полей',
  duplicate: 'Такая запись уже есть',
  internal_error: 'Ошибка сервера, попробуйте ещё раз',
  rate_limited: 'Слишком много запросов, подождите минуту',
  quota_exceeded: 'Дневной лимит исчерпан',
  payment_not_found: 'Платёж не найден (или он с ошибкой — за такие звёзды уже возвращены автоматически)',
  support_not_found: 'Обращение не найдено или ещё без текста',
  empty_reply: 'Напишите текст ответа',
  tts_not_configured: 'Озвучка не настроена: нет ключа провайдера',
  provider_not_configured: 'У этого провайдера нет ключа',
  bot_not_configured: 'Бот не настроен: нет TELEGRAM_BOT_TOKEN',
  days_required: 'Укажите число дней',
  file_too_large: 'Файл слишком большой',
  unsupported_type: 'Такой тип файла не поддерживается',
  already_sent: 'Уже отправлено',
  day_locked: 'Этот день уже не изменить: он прошёл или рассылка сегодня уже идёт',
  wrong_level: 'Вопрос другого уровня — выберите вопрос того же уровня',
  question_disabled: 'Этот вопрос выключен — сначала включите его во вкладке «Вопросы»',
  unknown_question: 'Такого вопроса нет в базе',
  bad_image: 'Такой картинки нет — выберите одну из 16 сцен',
  no_plan_day: 'На этот день плана нет',
  link_code_taken: 'Такая метка уже есть — придумайте другую',
  reserved_link_code: 'Эта метка занята приложением (ref_, screen_, lesson_…) — выберите другую',
  bad_link_code: 'Метка: латиница, цифры, _ и -, от 2 до 40 знаков',
  link_not_found: 'Ссылка не найдена',
  audio_job_not_found: 'Задание озвучки не найдено',
  channel_slot_locked: 'Этот пост уже не изменить: его время прошло или он уже вышел, пропущен или не вышел',
  channel_slot_not_found: 'Такого поста в плане нет — обновите страницу',
  channel_bad_move: 'Выберите время в будущем, не дальше двух недель',
  channel_item_taken: 'Этот пост уже стоит в плане на другой день или уже вышел',
  channel_bad_times: 'Время должно идти по порядку: предпросмотр раньше первого теста, тест → пост → тест',
  channel_stock_empty: 'Запас пуст: заменить нечем — напишите свой пост',
  channel_bad_image: 'Такой картинки нет — выберите одну из сцен',
  channel_bad_content: 'Пост не собрать: заполните все поля',
};
const message = (body: any, status: string) => {
  if (body?.issues) return body.issues.map((i: any) => `${i.path?.join('.')}: ${i.message}`).join('; ');
  const code = body?.error as string | undefined;
  return (code && ERRORS[code]) ?? (body?.message && body.message !== code ? body.message : code) ?? status;
};

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/admin${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: { ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}), ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => null);
  if (res.status === 401 && path !== '/login') {
    setToken(null);
    location.reload();
  }
  if (!res.ok) throw new Error(message(body, res.statusText));
  return body as T;
}

export async function upload(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/admin/upload', { method: 'POST', headers: { authorization: `Bearer ${getToken()}` }, body: fd });
  const body = await res.json();
  if (!res.ok) throw new Error(message(body, res.statusText));
  return body.url;
}

/** POST, ответ — файл (образец озвучки). Ошибка — как в api(): сообщение сервера. */
export async function apiBlob(path: string, body: unknown): Promise<Blob> {
  const res = await fetch(`/api/admin${path}`, {
    method: 'POST',
    headers: { ...(getToken() ? { authorization: `Bearer ${getToken()}` } : {}), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(message(await res.json().catch(() => null), res.statusText));
  }
  return res.blob();
}
