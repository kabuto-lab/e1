/** Тарифы размещения анкеты (E2). Все суммы — в копейках. */
export const PLACEMENT_DAY_PRICE_KOPECKS = 30_000; // 300 ₽ / календарные сутки

/**
 * Банк часов: модель покупает пакет 24 часа за 500 ₽ и распределяет часы по датам.
 * 1 час показа = 1 час банка (для Премиум ×2 = 2 часа банка).
 */
export const HOUR_PACKAGE_HOURS = 24;
export const HOUR_PACKAGE_PRICE_KOPECKS = 50_000; // 500 ₽ за 24 часа (~20,83 ₽/час)
/** Условная рублёвая стоимость 1 часа банка — используется для зачёта при покупке суток поверх часов. */
export const HOUR_UNIT_VALUE_KOPECKS = Math.round(HOUR_PACKAGE_PRICE_KOPECKS / HOUR_PACKAGE_HOURS);

/** Премиум: ставка от 15 000 ₽ в ЧАС (rate_hourly) → размещение ×2 дороже. */
export const PREMIUM_MIN_HOURLY_RATE_KOPECKS = 1_500_000;
export const PREMIUM_PLACEMENT_MULTIPLIER = 2;

/** Ограничения одной покупки, чтобы не купить случайно слишком много. */
export const MAX_DAYS_PER_PURCHASE = 31;
export const MAX_HOURS_PER_PURCHASE = 72;

/** Москва, Санкт-Петербург и Сочи — все в UTC+3 круглый год. */
export const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** Если до конца суток осталось меньше 4 часов — сутки целиком не продаём, только почасовой показ. */
export const MIN_DAY_REMAINING_MS = 4 * HOUR_MS;
