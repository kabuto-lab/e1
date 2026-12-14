import { BadRequestException } from '@nestjs/common';
import { DAY_MS, HOUR_MS, MAX_DAYS_PER_PURCHASE, MAX_HOURS_PER_PURCHASE, MIN_DAY_REMAINING_MS, MSK_OFFSET_MS } from './placement.constants';

export interface PlacementSlotInterval {
  startsAt: Date;
  endsAt: Date;
}

/** Календарная дата в Москве (`YYYY-MM-DD`) для произвольного момента времени. */
export function mskDateString(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** Сутки в Москве: [YYYY-MM-DD 00:00 MSK, следующий день 00:00 MSK). */
export function daySlotFromMskDate(date: string): PlacementSlotInterval {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new BadRequestException(`Некорректная дата «${date}» — ожидается YYYY-MM-DD`);
  }
  const [year, month, day] = date.split('-').map(Number);
  const utcMidnight = Date.UTC(year, month - 1, day);
  const check = new Date(utcMidnight);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new BadRequestException(`Несуществующая календарная дата «${date}»`);
  }
  const startsAt = new Date(utcMidnight - MSK_OFFSET_MS);
  return { startsAt, endsAt: new Date(startsAt.getTime() + DAY_MS) };
}

/** Часовой слот: округление вниз до начала часа UTC, длительность 1 час. */
export function hourSlotFromIso(value: string): PlacementSlotInterval {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new BadRequestException(`Некорректное время «${value}»`);
  }
  const startsAt = new Date(Math.floor(ms / HOUR_MS) * HOUR_MS);
  return { startsAt, endsAt: new Date(startsAt.getTime() + HOUR_MS) };
}

/** Отбрасывает уже прошедшие слоты, убирает дубли и сортирует по началу. */
export function normalizeFutureSlots(slots: PlacementSlotInterval[], now: Date): PlacementSlotInterval[] {
  const byStart = new Map<number, PlacementSlotInterval>();
  for (const slot of slots) {
    if (slot.endsAt.getTime() <= now.getTime()) continue;
    byStart.set(slot.startsAt.getTime(), slot);
  }
  return [...byStart.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

export function buildDaySlots(dates: string[], now: Date): PlacementSlotInterval[] {
  if (dates.length > MAX_DAYS_PER_PURCHASE) {
    throw new BadRequestException(`За один раз можно выбрать не больше ${MAX_DAYS_PER_PURCHASE} суток`);
  }
  const slots = normalizeFutureSlots(dates.map(daySlotFromMskDate), now);
  if (slots.some((slot) => slot.endsAt.getTime() - now.getTime() < MIN_DAY_REMAINING_MS)) {
    throw new BadRequestException('До конца суток осталось меньше 4 часов — выберите показ по часам или следующие сутки');
  }
  return slots;
}

export function buildHourSlots(instants: string[], now: Date): PlacementSlotInterval[] {
  if (instants.length > MAX_HOURS_PER_PURCHASE) {
    throw new BadRequestException(`За один раз можно выбрать не больше ${MAX_HOURS_PER_PURCHASE} часов`);
  }
  return normalizeFutureSlots(instants.map(hourSlotFromIso), now);
}
