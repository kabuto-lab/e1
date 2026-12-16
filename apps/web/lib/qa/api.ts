/**
 * Браузерные помощники QA-раннера: HTTP к API, ожидание DOM внутри iframe, подсветка элементов.
 */
import { apiUrl } from '@/lib/api-url';
import type { QaApiResponse, QaAuthSession, QaRequestOptions, QaRunnerContext } from './types';

export class QaAssertionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QaAssertionError';
  }
}

export async function qaRequest<T = any>(
  method: string,
  path: string,
  opts: QaRequestOptions = {},
): Promise<QaApiResponse<T>> {
  const headers: Record<string, string> = { Accept: 'application/json', ...(opts.headers ?? {}) };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

  // ThrottlerGuard на API считает лимит по IP: при параллельном прогоне или быстрых кликах
  // возможен 429. Ждём Retry-After (или backoff) и повторяем, кроме явных негативных проверок 429.
  const maxAttempts = opts.expect429 ? 1 : 4;
  let res!: Response;
  let text = '';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    res = await fetch(apiUrl(path), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
    text = await res.text();
    if (res.status !== 429 || attempt === maxAttempts) break;
    const retryAfterSec = Number(res.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
      ? Math.min(retryAfterSec * 1000 + 200, 65_000)
      : attempt * 2000;
    opts.onRetry?.(`HTTP 429 на ${method} ${path} — повтор через ${waitMs} мс (${attempt}/${maxAttempts - 1})`);
    await new Promise((r) => setTimeout(r, waitMs));
  }

  let data: any = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  return { status: res.status, data, headers: res.headers };
}

/** Запрос к чату поддержки — строго через /api (same-origin), чтобы делить HttpOnly-cookie с виджетом. */
export async function qaSupportRequest<T = any>(
  method: string,
  path: string,
  body?: unknown,
): Promise<QaApiResponse<T>> {
  const res = await fetch(`/api/support-chat/${path.replace(/^\/+/, '')}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  return { status: res.status, data, headers: res.headers };
}

export function mskDateString(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function nextHourIso(hoursAhead = 1): string {
  const d = new Date(Date.now() + hoursAhead * 3_600_000);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString();
}

export async function loginAs(request: QaRunnerContext['request'], login: string, password: string): Promise<QaAuthSession> {
  const r = await request('POST', '/auth/login', { body: { identifier: login, password } });
  if (r.status !== 200 || !r.data?.accessToken) {
    throw new QaAssertionError(`Не удалось войти под ${login}: HTTP ${r.status} ${JSON.stringify(r.data)}`);
  }
  return {
    accessToken: r.data.accessToken,
    refreshToken: r.data.refreshToken,
    recoveryCode: r.data.recoveryCode,
    user: r.data.user,
  };
}

export async function waitFor<T>(
  fn: () => T | null | undefined | false,
  { timeoutMs = 10_000, intervalMs = 120, label = 'условие', diag }: { timeoutMs?: number; intervalMs?: number; label?: string; diag?: () => string } = {},
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() - start > timeoutMs) {
      throw new QaAssertionError(`Таймаут ожидания: ${label}${diag ? ` (${diag()})` : ''}`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

export function queryInFrame<T extends Element = Element>(
  doc: Document,
  selector: string,
): T | null {
  return doc.querySelector<T>(selector);
}

export function findButtonByText(doc: ParentNode, text: string, root: ParentNode = doc): HTMLButtonElement | null {
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('button, [role="button"]'));
  return buttons.find((b) => (b.textContent ?? '').replace(/\s+/g, ' ').trim().includes(text)) ?? null;
}

export function findLinkByText(doc: Document, text: string): HTMLAnchorElement | null {
  const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a'));
  return links.find((a) => (a.textContent ?? '').replace(/\s+/g, ' ').trim().includes(text)) ?? null;
}

export function applySessionToWindow(win: Window, session: QaAuthSession | null): void {
  if (session) {
    win.localStorage.setItem('accessToken', session.accessToken);
    win.localStorage.setItem('refreshToken', session.refreshToken);
    // AuthProvider требует и accessToken, и cached user в localStorage — иначе очищает сессию.
    win.localStorage.setItem('user', JSON.stringify({
      id: session.user.id,
      email: '',
      role: session.user.role,
      status: 'active',
    }));
    win.localStorage.setItem('authTimestamp', Date.now().toString());
  } else {
    win.localStorage.removeItem('accessToken');
    win.localStorage.removeItem('refreshToken');
    win.localStorage.removeItem('user');
    win.localStorage.removeItem('authTimestamp');
  }
}

let highlightEl: HTMLElement | null = null;

export function highlightElement(doc: Document, target: Element | null): void {
  highlightEl?.style.removeProperty('outline');
  highlightEl?.style.removeProperty('box-shadow');
  highlightEl = null;
  if (!target || !('style' in target)) return;
  const el = target as HTMLElement;
  el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' as ScrollBehavior });
  el.style.setProperty('outline', '2px solid #d4af37', 'important');
  el.style.setProperty('box-shadow', '0 0 0 4px rgba(212,175,55,0.25)', 'important');
  highlightEl = el;
}

/** Заглушка буфера обмена внутри iframe: записывает скопированный текст и вызывает успешный промис. */
export function installClipboardSpy(win: Window): { getCopied: () => string[]; restore: () => void } {
  const copied: string[] = [];
  const nav = win.navigator as Navigator & { clipboard?: Clipboard };
  const original = nav.clipboard;
  const spy = {
    writeText: async (text: string) => { copied.push(text); },
    readText: async () => copied[copied.length - 1] ?? '',
  };
  try {
    Object.defineProperty(nav, 'clipboard', { configurable: true, value: spy });
  } catch {
    // Если свойство неперезаписываемо — подменяем метод напрямую.
    if (original) (original as any).writeText = spy.writeText;
  }
  return {
    getCopied: () => copied,
    restore: () => {
      try { Object.defineProperty(nav, 'clipboard', { configurable: true, value: original }); } catch { /* noop */ }
    },
  };
}

export const PNG_1PX = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);

export const MP4_STUB = Uint8Array.from(
  '00000018667479706d70343200000000'.match(/.{2}/g) ?? [],
  (byte) => parseInt(byte, 16),
);
