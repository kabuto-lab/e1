/** Пакеты прямой оплаты размещения анкеты (без рублёвого баланса). Все суммы — в копейках. */
export const PLACEMENT_PACKAGES = [
  { days: 3, priceKopecks: 22_500 },   // 225 ₽ (75 ₽/день)
  { days: 7, priceKopecks: 45_000 },   // 450 ₽ (~64 ₽/день)
  { days: 30, priceKopecks: 165_000 }, // 1 650 ₽ (55 ₽/день)
] as const;

export type PlacementPackageDays = (typeof PLACEMENT_PACKAGES)[number]['days'];

export function findPlacementPackage(days: number) {
  return PLACEMENT_PACKAGES.find((p) => p.days === days);
}

/** Базовая дневная цена в пакете 3 дня (75 ₽/день) — для отображения в календаре. */
export const PLACEMENT_DAY_PRICE_KOPECKS = 7_500;

/**
 * Банк часов: модель покупает пакет 24 часа за 500 ₽ и распределяет часы по датам.
 * 1 час показа = 1 час банка (для Премиум ×2 = 2 часа банка).
 */
export const HOUR_PACKAGE_HOURS = 24;
export const HOUR_PACKAGE_PRICE_KOPECKS = 50_000; // 500 ₽ за 24 часа (~20,83 ₽/час)
/** Условная рублёвая стоимость 1 часа банка — используется для зачёта при покупке суток поверх часов. */
export const HOUR_UNIT_VALUE_KOPECKS = Math.round(HOUR_PACKAGE_PRICE_KOPECKS / HOUR_PACKAGE_HOURS);

/** Премиум: ставка от 15 000 ₽ в ЧАС (rate_hourly) → бейдж Премиум и ×2 только для legacy day/hour. */
export const PREMIUM_MIN_HOURLY_RATE_KOPECKS = 1_500_000;
export const PREMIUM_PLACEMENT_MULTIPLIER = 2;

/** Горизонт выбора дней размещения: сегодня + 29 дней вперёд (30 календарных дней). */
export const MAX_DAYS_PER_PURCHASE = 30;
export const MAX_HOURS_PER_PURCHASE = 72;

/** Москва, Санкт-Петербург и Сочи — все в UTC+3 круглый год. */
export const MSK_OFFSET_MS = 3 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
