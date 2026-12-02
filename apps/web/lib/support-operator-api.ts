import type { SupportMessage, SupportSendAttempt } from './support-chat-api';

export const SUPPORT_OPERATOR_BOT = 'https://t.me/my_muze_bot';
export interface OperatorSession { accessToken: string; expiresAt: string; operator: { displayName: string; username: string } }
export interface SupportThread { id: string; visitorName: string | null; displayName: string; lastMessage: SupportMessage | null; updatedAt: string; unreadCount: number }
export interface ThreadPage { items: SupportThread[]; nextCursor: string | null }
export interface TranscriptPage { thread: SupportThread; messages: SupportMessage[]; nextBefore: string | null }
export class OperatorError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) { super(message); this.name = 'OperatorError'; this.status = status; }
}
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const invalid = (): never => { throw new OperatorError('Не удалось прочитать ответ сервера. Обновите диалоги.'); };
const object = (value: unknown): Record<string, unknown> => !value || typeof value !== 'object' || Array.isArray(value) ? invalid() : value as Record<string, unknown>;
const date = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const cursor = (value: unknown): string | null => value === null ? null : typeof value === 'string' && value.length > 0 && value.length <= 2048 ? value : invalid();
function message(value: unknown): SupportMessage {
  const m = object(value);
  if (typeof m.id !== 'string' || !UUID.test(m.id) || (m.clientMessageId !== null && (typeof m.clientMessageId !== 'string' || !UUID.test(m.clientMessageId)))
    || !['visitor', 'operator'].includes(String(m.sender)) || typeof m.text !== 'string' || !m.text.trim() || m.text.length > 2000
    || !date(m.createdAt) || !['pending', 'sent', 'failed', 'unknown', 'none'].includes(String(m.deliveryStatus))) return invalid();
  return { id: m.id, clientMessageId: m.clientMessageId as string | null, sender: m.sender as SupportMessage['sender'], text: m.text, createdAt: m.createdAt, deliveryStatus: m.deliveryStatus as SupportMessage['deliveryStatus'] };
}
function thread(value: unknown): SupportThread {
  const t = object(value);
  if (typeof t.id !== 'string' || !UUID.test(t.id) || (t.visitorName !== null && (typeof t.visitorName !== 'string' || t.visitorName.length > 80))
    || typeof t.displayName !== 'string' || !t.displayName.trim() || t.displayName.length > 120 || !date(t.updatedAt)
    || !Number.isSafeInteger(t.unreadCount) || Number(t.unreadCount) < 0) return invalid();
  return { id: t.id, visitorName: t.visitorName as string | null, displayName: t.displayName, lastMessage: t.lastMessage === null ? null : message(t.lastMessage), updatedAt: t.updatedAt, unreadCount: Number(t.unreadCount) };
}
/** New pages and polling preserve already loaded history, with stable chronological order. */
export function mergeOperatorMessages(current: SupportMessage[], incoming: SupportMessage[]): SupportMessage[] {
  const values = new Map(current.map(m => [m.id, m]));
  for (const m of incoming) values.set(m.id, m);
  return [...values.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
}
export function mergeOperatorThreads(current: SupportThread[], incoming: SupportThread[]): SupportThread[] {
  const values = new Map(current.map(t => [t.id, t]));
  for (const t of incoming) values.set(t.id, t);
  return [...values.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id.localeCompare(a.id));
}
export function reconcileOperatorAttempt(messages: SupportMessage[], pending: SupportSendAttempt | null): SupportMessage | undefined {
  return pending ? messages.find(m => m.sender === 'operator' && m.clientMessageId === pending.clientMessageId && m.text === pending.text) : undefined;
}

/** No token storage: the caller passes the dedicated, in-memory operator bearer. */
export function createSupportOperatorClient(fetcher: typeof fetch = fetch) {
  async function request(path: string, token: string | null, body?: unknown, signal?: AbortSignal) {
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) controller.abort();
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 20_000);
    try {
      let response: Response;
      try {
        response = await fetcher('/api/support-chat/operator/' + path, { method: body === undefined ? 'GET' : 'POST', credentials: 'omit', mode: 'same-origin', cache: 'no-store', signal: controller.signal,
          headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError' && !timedOut) throw error;
        throw new OperatorError('Нет соединения с сервером. Проверьте интернет и повторите.');
      }
      if (!response.ok) {
        const errors: Record<number, string> = { 400: 'Проверьте данные. Сообщение может содержать до 2000 символов.', 401: 'Сессия оператора закончилась. Откройте приложение заново из бота.', 403: 'Доступ к диалогам не подтверждён. Откройте приложение из привязанного аккаунта оператора.', 404: 'Диалог больше недоступен. Вернитесь к списку.', 409: 'Отправка не подтверждена. Сначала проверьте историю диалога.', 429: 'Слишком много запросов. Подождите немного и повторите.', 503: 'Диалоги временно недоступны. Попробуйте позже.' };
        throw new OperatorError(errors[response.status] ?? 'Не удалось выполнить запрос. Попробуйте ещё раз.', response.status);
      }
      const raw = await response.text();
      if (raw.length > 600_000) return invalid();
      try { return object(JSON.parse(raw)); } catch (error) { if (error instanceof OperatorError) throw error; return invalid(); }
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
  const threadPath = (id: string) => { if (!UUID.test(id)) throw new OperatorError('Диалог не найден.', 404); return 'threads/' + id; };
  return {
    async auth(initData: string, signal?: AbortSignal): Promise<OperatorSession> {
      if (!initData || initData.length > 16384) throw new OperatorError('Откройте приложение из Telegram.', 401);
      const value = await request('auth', null, { initData }, signal); const operator = object(value.operator);
      if (typeof value.accessToken !== 'string' || !value.accessToken || value.accessToken.length > 8192 || !date(value.expiresAt)
        || typeof operator.displayName !== 'string' || operator.displayName.length > 120 || typeof operator.username !== 'string' || operator.username.length > 64) return invalid();
      return { accessToken: value.accessToken, expiresAt: value.expiresAt, operator: { displayName: operator.displayName, username: operator.username } };
    },
    async threads(token: string, options: { q?: string; cursor?: string; signal?: AbortSignal } = {}): Promise<ThreadPage> {
      const params = new URLSearchParams({ limit: '30' });
      if (options.q?.trim()) params.set('q', options.q.trim().slice(0, 80));
      if (options.cursor) params.set('cursor', options.cursor);
      const value = await request('threads?' + params, token, undefined, options.signal);
      if (!Array.isArray(value.items) || value.items.length > 30) return invalid();
      return { items: value.items.map(thread), nextCursor: cursor(value.nextCursor) };
    },
    async messages(token: string, id: string, options: { before?: string; signal?: AbortSignal } = {}): Promise<TranscriptPage> {
      const path = threadPath(id); const params = new URLSearchParams({ limit: '50' });
      if (options.before) { if (!UUID.test(options.before)) return invalid(); params.set('before', options.before); }
      const value = await request(path + '/messages?' + params, token, undefined, options.signal);
      if (!Array.isArray(value.messages) || value.messages.length > 50) return invalid();
      const summary = thread(value.thread);
      if (summary.id !== id) return invalid();
      const next = cursor(value.nextBefore); if (next !== null && !UUID.test(next)) return invalid();
      return { thread: summary, messages: value.messages.map(message), nextBefore: next };
    },
    async send(token: string, id: string, attempt: SupportSendAttempt, signal?: AbortSignal): Promise<SupportMessage> {
      const path = threadPath(id);
      if (!UUID.test(attempt.clientMessageId) || !attempt.text.trim() || attempt.text.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(attempt.text)) throw new OperatorError('Напишите сообщение длиной до 2000 символов.', 400);
      const value = message((await request(path + '/messages', token, attempt, signal)).message);
      if (value.sender !== 'operator' || value.clientMessageId !== attempt.clientMessageId || value.text !== attempt.text) return invalid();
      return value;
    },
    async read(token: string, id: string, messageIds: string[], signal?: AbortSignal): Promise<number> {
      const path = threadPath(id);
      if (!messageIds.length || messageIds.length > 100 || messageIds.some(value => !UUID.test(value))) throw new OperatorError('Не удалось отметить сообщения.', 400);
      const value = await request(path + '/read', token, { messageIds: [...new Set(messageIds)] }, signal);
      if (!Number.isSafeInteger(value.unreadCount) || Number(value.unreadCount) < 0) return invalid();
      return Number(value.unreadCount);
    },
  };
}
