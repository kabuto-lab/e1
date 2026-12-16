/**
 * Единое форматирование дат, времени и сумм для SSR и клиента.
 *
 * Next.js пререндерит Client Components на сервере (обычно UTC) и затем
 * гидратирует их в браузере пользователя. Если при рендере вызвать
 * `date.toLocaleString('ru-RU')` без явного `timeZone`, сервер и браузер
 * получат разные строки (и разные даты около полуночи) → React hydration mismatch.
 * Явный `timeZone: 'Europe/Moscow'` делает разметку детерминированной везде.
 */
export const PLATFORM_TIME_ZONE = 'Europe/Moscow';

export type DateInput = string | number | Date | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatWithTimeZone(
  value: DateInput,
  options: Omit<Intl.DateTimeFormatOptions, 'timeZone'>,
  fallback = '',
): string {
  const d = toDate(value);
  if (!d) return fallback;
  return new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: PLATFORM_TIME_ZONE }).format(d);
}

/** «14.12.2026, 17:30» (или по переданным options) в МСК. */
export function formatDateTimeRu(value: DateInput, options?: Omit<Intl.DateTimeFormatOptions, 'timeZone'>): string {
  return formatWithTimeZone(
    value,
    options ?? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' },
  );
}

/** «14 декабря 2026 г.» (или по переданным options) в МСК. */
export function formatDateRu(
  value: DateInput,
  options: Omit<Intl.DateTimeFormatOptions, 'timeZone'> = { day: 'numeric', month: 'long', year: 'numeric' },
): string {
  return formatWithTimeZone(value, options);
}

/** «17:30» (или по переданным options) в МСК. */
export function formatTimeRu(
  value: DateInput,
  options: Omit<Intl.DateTimeFormatOptions, 'timeZone'> = { hour: '2-digit', minute: '2-digit' },
): string {
  return formatWithTimeZone(value, options);
}

/** Дата в формате `YYYY-MM-DD` по Москве (для `<input type="date">`). */
export function mskDateInputValue(value: DateInput = new Date()): string {
  const d = toDate(value) ?? new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: PLATFORM_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Форматирование сумм в рублях — всегда с локалью ru-RU (неразрывный пробел тысяч). */
export function formatMoneyRu(amount: number | string | null | undefined): string {
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (n === null || n === undefined || Number.isNaN(n)) return '0';
  return new Intl.NumberFormat('ru-RU').format(Math.round(n));
}

/** Форматирование копеек (integer × 100) в рубли с локалью ru-RU. */
export function formatKopecksRu(kopecks: number | string | null | undefined): string {
  const n = typeof kopecks === 'string' ? Number(kopecks) : kopecks;
  if (n === null || n === undefined || Number.isNaN(n)) return '0';
  return formatMoneyRu(n / 100);
}

/** Год по Москве (для копирайта в футере). */
export function mskCurrentYear(): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: PLATFORM_TIME_ZONE, year: 'numeric' }).format(new Date()));
}
