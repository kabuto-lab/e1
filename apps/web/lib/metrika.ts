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
  if (typeof browser.ym !== 'function' && (process.env.NODE_ENV === 'production' || window.self !== window.top)) {
    // Same queue as the official loader: hydration may finish before next/script.
    // В dev-режиме очередь включаем только внутри iframe QA-раннера (/qa), чтобы проверять цели E2E.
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

/**
 * Клик клиента по личному мессенджеру в анкете модели.
 * Автоцели Метрики «мессенджер: telegram» / «мессенджер: whatsapp» ловят сам переход
 * по t.me / wa.me, а это событие даёт явный срез по анкете без персональных данных.
 */
export function ymModelContactClick(modelId: string, channel: 'telegram' | 'whatsapp' | 'max' | 'phone'): void {
  sendGoal(`messenger_${channel}`, { model_id: modelId, channel });
}

/**
 * Одобрение верификации анкеты администратором/модератором в очереди модерации.
 * Вызывается из сессии админа после успешного ответа API на смену статуса.
 */
export function ymModelVerificationSuccess(profileId: string): void {
  sendGoal('model_verification_success', { profile_id: profileId });
}

/**
 * Подтверждённая оплата пакета размещения из кабинета модели.
 * Вызывается при возврате с формы Т-Банка, когда заказ перешёл в succeeded.
 * Дедупликация по orderId в sessionStorage — опрос статуса и перезагрузка страницы
 * не должны засчитывать одну оплату дважды.
 */
export function ymPlacementPackagePaid(orderId: string, packageDays?: number): void {
  const dedupKey = `ym:placement_package_paid:${orderId}`;
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(dedupKey) === '1') return;
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(dedupKey, '1');
  } catch {
    // Приватный режим / заблокированное хранилище — всё равно отправляем событие.
  }
  sendGoal('placement_package_payment_success', {
    order_id: orderId,
    ...(typeof packageDays === 'number' ? { package_days: packageDays } : {}),
  });
}
