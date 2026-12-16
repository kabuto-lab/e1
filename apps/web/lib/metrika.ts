/**
 * Яндекс.Метрика — счётчик и отправка целей (конверсионных событий).
 * Счётчик подключается только в production (см. app/layout.tsx) — вне прода
 * цели уходят только если счётчик уже загружен на странице.
 */
export const YANDEX_METRIKA_ID = 111497387;

type Ym = ((...args: unknown[]) => void) & { a?: unknown[][]; l?: number };

function sendGoal(goal: string, params?: Record<string, unknown>): boolean {
  if (typeof window === 'undefined') return false;
  const browser = window as unknown as { ym?: Ym };
  if (typeof browser.ym !== 'function' && process.env.NODE_ENV === 'production') {
    // Same queue as the official loader: hydration may finish before next/script.
    const queue: Ym = (...args) => { (queue.a ||= []).push(args); };
    queue.l = Date.now();
    browser.ym = queue;
  }
  if (typeof browser.ym !== 'function') return false;
  try {
    browser.ym(YANDEX_METRIKA_ID, 'reachGoal', goal, params);
    return true;
  } catch { return false; } // Analytics must never turn a successful action into an error.
}

export function ymGoal(goal: string, params?: Record<string, unknown>): void {
  sendGoal(goal, params);
  if (goal === 'register' && params?.role === 'client') sendGoal('client_register_success', params);
  if (goal === 'register' && params?.role === 'model') sendGoal('model_register_success', params);
}
