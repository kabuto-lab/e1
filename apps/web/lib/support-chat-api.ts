export type SupportDeliveryStatus = 'pending' | 'sent' | 'failed' | 'unknown' | 'none';
export interface SupportMessage {
  id: string;
  clientMessageId: string | null;
  sender: 'visitor' | 'operator';
  text: string;
  createdAt: string;
  deliveryStatus: SupportDeliveryStatus;
}
export interface SupportStatus { available: boolean; operatorConnected?: boolean }
export interface SupportConversation extends SupportStatus { messages: SupportMessage[]; visitorName?: string | null }
export interface SupportSendResult extends SupportStatus { message: SupportMessage }
export interface SupportSendAttempt { clientMessageId: string; text: string }

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const DELIVERY = new Set(['pending', 'sent', 'failed', 'unknown', 'none']);

export class SupportChatError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) { super(message); this.name = 'SupportChatError'; this.status = status; }
}

export const SUPPORT_OPEN_EVENT = 'mymuse:open-support';

/** Открыть плавающий виджет чата поддержки с любой страницы (шапка, сайдбар, /contacts). */
export function openSupportChat(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SUPPORT_OPEN_EVENT));
}

function protocolError(): never { throw new SupportChatError('Чат временно недоступен. Попробуйте ещё раз чуть позже.'); }
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return protocolError();
  return value as Record<string, unknown>;
}
function status(value: Record<string, unknown>): SupportStatus {
  if (typeof value.available !== 'boolean') return protocolError();
  if (value.operatorConnected !== undefined && typeof value.operatorConnected !== 'boolean') return protocolError();
  return { available: value.available,
    ...(value.operatorConnected === undefined ? {} : { operatorConnected: value.operatorConnected }) };
}
function message(value: unknown): SupportMessage {
  const item = record(value);
  if (typeof item.id !== 'string' || !UUID.test(item.id)
    || (item.clientMessageId !== null && (typeof item.clientMessageId !== 'string' || !UUID.test(item.clientMessageId)))
    || !['visitor', 'operator'].includes(String(item.sender))
    || typeof item.text !== 'string' || !item.text.trim() || item.text.length > 2000
    || typeof item.createdAt !== 'string' || !Number.isFinite(Date.parse(item.createdAt))
    || !DELIVERY.has(String(item.deliveryStatus))) return protocolError();
  return { id: item.id, clientMessageId: item.clientMessageId as string | null,
    sender: item.sender as SupportMessage['sender'], text: item.text, createdAt: item.createdAt,
    deliveryStatus: item.deliveryStatus as SupportDeliveryStatus };
}

export function supportAttempt(text: string, previous: SupportSendAttempt | null, id: () => string): SupportSendAttempt {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 2000) throw new SupportChatError('Напишите сообщение длиной до 2000 символов.', 400);
  if (previous) {
    if (previous.text !== trimmed) throw new SupportChatError('Сначала проверьте отправку предыдущего сообщения.', 409);
    return previous;
  }
  const clientMessageId = id();
  if (!UUID.test(clientMessageId)) return protocolError();
  return { clientMessageId, text: trimmed };
}

export function isPublicSupportRoute(pathname: string): boolean {
  // В кабинете модели плавающего виджета нет — поддержка ведёт в диалог с администрацией («Сообщения»).
  // В дашборде сотрудники отвечают сами (/dashboard/support).
  return !/^\/(?:dashboard|admin|model|support\/operator|qa)(?:\/|$)/.test(pathname) && pathname !== '/admin-login';
}

export function supportVisitorName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) throw new SupportChatError('Укажите имя длиной до 80 символов.', 400);
  return name;
}

/** A close/reopen waits for the same cookie bootstrap instead of racing Set-Cookie. */
export function serializeSupportSession(open: () => Promise<SupportConversation>) {
  let pending: Promise<SupportConversation> | null = null;
  return () => {
    if (!pending) {
      const request = Promise.resolve().then(open);
      pending = request.finally(() => { pending = null; });
    }
    return pending;
  };
}

export function createSupportChatClient(fetcher: typeof fetch = fetch) {
  async function request(path: 'status' | 'session' | 'messages', options: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {}) {
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) controller.abort();
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 20_000);
    try {
    let response: Response;
    try {
      response = await fetcher('/api/support-chat/' + path, { method: options.method ?? 'GET',
        credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: options.method === 'POST' ? { Accept: 'application/json', 'Content-Type': 'application/json' } : { Accept: 'application/json' },
        body: options.method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError' && !timedOut) throw error;
      throw new SupportChatError('Не удалось связаться с чатом. Проверьте соединение и попробуйте ещё раз.');
    }
    if (!response.ok) {
      const messages: Record<number, string> = {
        400: 'Проверьте сообщение. Можно отправить до 2000 символов.',
        401: 'Сессия чата закончилась. Подключитесь заново.',
        403: 'Не удалось подтвердить запрос. Обновите страницу и попробуйте ещё раз.',
        409: 'Не удалось подтвердить отправку. Сначала проверьте сообщения в чате.',
        429: 'Слишком много запросов. Подождите немного и попробуйте ещё раз.',
        503: 'Оператор пока недоступен в чате. Попробуйте позже.',
      };
      throw new SupportChatError(messages[response.status] ?? 'Чат временно недоступен. Попробуйте ещё раз чуть позже.', response.status);
    }
    const raw = await response.text();
    if (raw.length > 500_000) return protocolError();
    try { return record(JSON.parse(raw)); } catch (error) {
      if (error instanceof SupportChatError) throw error;
      return protocolError();
    }
    } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }
  }
  function conversation(value: Record<string, unknown>): SupportConversation {
    if (!Array.isArray(value.messages) || value.messages.length > 100) return protocolError();
    if (value.visitorName !== undefined && value.visitorName !== null && (typeof value.visitorName !== 'string' || value.visitorName.length > 80)) return protocolError();
    return { ...status(value), messages: value.messages.map(message),
      ...(value.visitorName === undefined ? {} : { visitorName: value.visitorName as string | null }) };
  }
  return {
    async status(signal?: AbortSignal): Promise<SupportStatus> { return status(await request('status', { signal })); },
    async session(signal?: AbortSignal): Promise<SupportConversation> { return conversation(await request('session', { method: 'POST', signal })); },
    async setName(name: string, signal?: AbortSignal): Promise<SupportConversation> {
      return conversation(await request('session', { method: 'POST', body: { name: supportVisitorName(name) }, signal }));
    },
    async messages(signal?: AbortSignal): Promise<SupportConversation> { return conversation(await request('messages', { signal })); },
    async send(attempt: SupportSendAttempt, signal?: AbortSignal): Promise<SupportSendResult> {
      if (!UUID.test(attempt.clientMessageId) || !attempt.text.trim() || attempt.text.length > 2000) throw new SupportChatError('Проверьте сообщение перед отправкой.', 400);
      const value = await request('messages', { method: 'POST', body: attempt, signal });
      return { ...status(value), message: message(value.message) };
    },
  };
}
