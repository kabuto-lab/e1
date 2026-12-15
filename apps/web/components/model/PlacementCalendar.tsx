'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PlacementKind } from '@/lib/api-client';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const MIN_DAY_REMAINING_MS = 4 * HOUR_MS;

export interface CalendarPaidSlot {
  start: number;
  end: number;
}

export function mskDateStr(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

function mskParts(ms: number): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day') };
}

function dayStartMs(dateStr: string): number {
  return Date.parse(`${dateStr}T00:00:00+03:00`);
}

interface PlacementCalendarProps {
  mode: PlacementKind;
  selected: Set<string>;
  onToggle: (value: string) => void;
  /** Выбранная дата для почасового режима (YYYY-MM-DD по МСК). */
  hourDate: string;
  onSelectHourDate: (dateStr: string) => void;
  paidSlots: CalendarPaidSlot[];
  dayPriceKopecks: number;
  formatPrice: (kopecks: number) => string;
}

/**
 * Календарь размещения: строки всегда начинаются с понедельника (время МСК).
 * Прошедшие дни и часы неактивны, сегодняшний день слегка подсвечен.
 */
export function PlacementCalendar({
  mode,
  selected,
  onToggle,
  hourDate,
  onSelectHourDate,
  paidSlots,
  dayPriceKopecks,
  formatPrice,
}: PlacementCalendarProps) {
  const nowMs = Date.now();
  const todayStr = mskDateStr(nowMs);
  const todayParts = mskParts(nowMs);
  const [view, setView] = useState(() => ({ year: todayParts.year, month: todayParts.month }));

  const todayMs = dayStartMs(todayStr);
  const tooLateToday = todayMs + DAY_MS > nowMs && todayMs + DAY_MS - nowMs < MIN_DAY_REMAINING_MS;

  const cells = useMemo(() => {
    // 1-е число месяца в 12:00 МСК — чтобы getDay() не зависел от перехода через полночь UTC.
    const firstDayUtc = new Date(Date.UTC(view.year, view.month - 1, 1, 9, 0, 0));
    const leadingEmpty = (firstDayUtc.getUTCDay() + 6) % 7; // Пн = 0 … Вс = 6
    const daysInMonth = new Date(Date.UTC(view.year, view.month, 0)).getUTCDate();
    const list: ({ dateStr: string; dayNum: number; ms: number } | null)[] = [];
    for (let i = 0; i < leadingEmpty; i++) list.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${view.year}-${String(view.month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      list.push({ dateStr, dayNum: d, ms: dayStartMs(dateStr) });
    }
    return list;
  }, [view]);

  const isCurrentMonth = view.year === todayParts.year && view.month === todayParts.month;

  const shiftMonth = (delta: number) => {
    setView((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month - 1 + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
    });
  };

  const selectedDay = hourDate;
  const selectedDayMs = dayStartMs(selectedDay);
  const hourOptions = Array.from({ length: 24 }, (_, h) => {
    const start = selectedDayMs + h * HOUR_MS;
    return {
      value: new Date(start).toISOString(),
      label: `${String(h).padStart(2, '0')}:00`,
      past: start + HOUR_MS <= nowMs,
      covered: paidSlots.some((s) => s.start <= start && s.end >= start + HOUR_MS),
    };
  });

  return (
    <div data-qa-placement-calendar>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          disabled={isCurrentMonth}
          aria-label="Предыдущий месяц"
          className="mc-border mc-pill mc-text-2 mc-hover-gold inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors disabled:opacity-30"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <p className="font-display text-sm font-semibold mc-text">
          {MONTHS_NOM[view.month - 1]} {view.year}
        </p>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          aria-label="Следующий месяц"
          className="mc-border mc-pill mc-text-2 mc-hover-gold inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center font-body text-[10px] font-medium uppercase tracking-wide mc-text-faint">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1">{w}</div>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((cell, idx) => {
          if (!cell) return <div key={`empty-${idx}`} aria-hidden />;
          const { dateStr, dayNum, ms } = cell;
          const isPast = ms + DAY_MS <= nowMs;
          const isToday = dateStr === todayStr;
          const isTooLate = isToday && tooLateToday;
          const dayCovered = paidSlots.some((s) => s.start <= ms && s.end >= ms + DAY_MS);
          const partiallyCovered = !dayCovered && paidSlots.some((s) => s.start < ms + DAY_MS && s.end > ms);
          const isActive = mode === 'day' ? selected.has(dateStr) : hourDate === dateStr && !isPast;
          const disabled = isPast || (mode === 'day' && (dayCovered || isTooLate));

          return (
            <button
              key={dateStr}
              type="button"
              disabled={disabled}
              onClick={() => (mode === 'day' ? onToggle(dateStr) : onSelectHourDate(dateStr))}
              title={
                isPast
                  ? 'Дата уже прошла'
                  : isTooLate && mode === 'day'
                    ? 'До конца суток осталось меньше 4 часов — выберите показ по часам'
                    : dayCovered
                      ? 'Сутки уже оплачены'
                      : partiallyCovered
                        ? 'Часть часов уже оплачена — остаток засчитается'
                        : undefined
              }
              data-qa-calendar-day={dateStr}
              data-today={isToday ? 'true' : undefined}
              className={`relative flex min-h-[52px] flex-col items-center justify-center rounded-lg border px-1 py-1 transition-all disabled:cursor-default disabled:opacity-30 ${
                isActive
                  ? 'border-[#d4af37] bg-[#d4af37]/15 mc-gold shadow-[0_0_0_1px_#d4af37]'
                  : isToday
                    ? 'border-[#d4af37]/50 bg-[#d4af37]/[0.06] mc-text'
                    : dayCovered
                      ? 'border-emerald-400/25 bg-emerald-400/[0.07] mc-ok'
                      : 'mc-border mc-pill mc-text-2 hover:mc-border-strong'
              }`}
            >
              <span className={`font-body text-xs font-semibold tabular-nums ${isToday ? 'mc-gold' : ''}`}>{dayNum}</span>
              <span className="mt-0.5 font-body text-[9px] tabular-nums opacity-75">
                {isPast
                  ? '—'
                  : dayCovered
                    ? '✓'
                    : mode === 'day'
                      ? isTooLate
                        ? 'по часам'
                        : `${formatPrice(dayPriceKopecks)} ₽`
                      : partiallyCovered
                        ? 'частично'
                        : 'часы'}
              </span>
              {isToday ? <span className="absolute right-1 top-1 h-1 w-1 rounded-full bg-[#d4af37]" aria-hidden /> : null}
            </button>
          );
        })}
      </div>

      {mode === 'hour' ? (
        <div className="mc-border mt-4 border-t pt-3">
          <p className="font-body text-xs font-medium mc-text-2">
            Часы на {new Date(selectedDayMs).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long' })} (МСК)
          </p>
          <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-8">
            {hourOptions.map((hour) => {
              const active = selected.has(hour.value);
              return (
                <button
                  key={hour.value}
                  type="button"
                  disabled={hour.past || hour.covered}
                  onClick={() => onToggle(hour.value)}
                  className={`rounded-lg border px-2 py-1.5 font-body text-xs font-medium tabular-nums transition-all disabled:cursor-default disabled:opacity-35 ${
                    active
                      ? 'border-[#d4af37] bg-[#d4af37]/15 mc-gold shadow-[0_0_0_1px_#d4af37]'
                      : hour.covered
                        ? 'border-emerald-400/25 bg-emerald-400/[0.07] mc-ok'
                        : 'mc-border mc-pill mc-text-2 hover:mc-border-strong'
                  }`}
                >
                  {hour.covered ? '✓ ' : ''}{hour.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
