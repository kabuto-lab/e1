'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Crown,
  Loader2,
  Wallet,
} from 'lucide-react';
import { api, type PlacementKind, type PlacementOverview } from '@/lib/api-client';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function formatRubles(kopecks: number): string {
  return Math.round(kopecks / 100).toLocaleString('ru-RU');
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function mskDateStr(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

function mskDayLabel(ms: number): { weekday: string; dayMonth: string } {
  const d = new Date(ms);
  return {
    weekday: d.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', weekday: 'short' }),
    dayMonth: d.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'short' }),
  };
}

export default function ModelPlacementPage() {
  const [overview, setOverview] = useState<PlacementOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [kind, setKind] = useState<PlacementKind>('day');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hourDate, setHourDate] = useState(() => mskDateStr(Date.now()));
  const [buying, setBuying] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api.getMyPlacement();
      setOverview(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить размещение');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const todayMs = Date.parse(`${mskDateStr(Date.now())}T00:00:00+03:00`);

  const dayOptions = useMemo(
    () => Array.from({ length: 31 }, (_, i) => {
      const ms = todayMs + i * DAY_MS;
      return { value: mskDateStr(ms), ...mskDayLabel(ms) };
    }),
    [todayMs],
  );

  const hourOptions = useMemo(() => {
    const dayStart = Date.parse(`${hourDate}T00:00:00+03:00`);
    const now = Date.now();
    return Array.from({ length: 24 }, (_, h) => {
      const start = dayStart + h * HOUR_MS;
      return {
        value: new Date(start).toISOString(),
        label: `${String(h).padStart(2, '0')}:00`,
        past: start + HOUR_MS <= now,
      };
    });
  }, [hourDate]);

  const paidStarts = useMemo(
    () => new Set((overview?.upcomingSlots ?? []).map((s) => new Date(s.startsAt).getTime())),
    [overview],
  );

  const unitPrice = overview
    ? (kind === 'day' ? overview.dayPriceKopecks : overview.hourPriceKopecks)
    : 0;

  const newSelection = useMemo(() => {
    if (kind === 'day') {
      return [...selected].filter((d) => !paidStarts.has(Date.parse(`${d}T00:00:00+03:00`)));
    }
    return [...selected].filter((iso) => !paidStarts.has(Date.parse(iso)));
  }, [kind, selected, paidStarts]);

  const totalKopecks = newSelection.length * unitPrice;
  const balanceKopecks = overview?.balanceKopecks ?? 0;
  const enoughBalance = balanceKopecks >= totalKopecks;

  const toggle = (value: string) => {
    setNotice(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  };

  const selectDayRange = (count: number) => {
    setNotice(null);
    setSelected(new Set(dayOptions.slice(0, count).map((d) => d.value)));
  };

  const switchKind = (next: PlacementKind) => {
    setKind(next);
    setSelected(new Set());
    setNotice(null);
  };

  const handleBuy = async () => {
    if (!newSelection.length || !enoughBalance || buying) return;
    setError(null);
    setNotice(null);
    setBuying(true);
    try {
      const updated = await api.purchasePlacement(
        kind === 'day' ? { kind, dates: newSelection } : { kind, hours: newSelection },
      );
      setOverview(updated);
      setSelected(new Set());
      setNotice(`Оплачено ${newSelection.length} ${kind === 'day' ? 'сут.' : 'час.'} на ${formatRubles(totalKopecks)} ₽. Анкета появится в каталоге в выбранное время.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось оплатить размещение');
    } finally {
      setBuying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-white/40">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Размещение анкеты</h1>
          <p className="mt-1 font-body text-sm text-white/35">
            Анкета видна в каталоге только в оплаченные дни или часы (время московское).
          </p>
        </div>
        {overview?.isPremium ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d4af37]/30 bg-[#d4af37]/10 px-3 py-1 font-body text-xs font-semibold text-[#d4af37]">
            <Crown className="h-3.5 w-3.5" />
            Премиум ×2
          </span>
        ) : null}
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="flex-1 font-body text-sm text-red-300">{error}</p>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/5 px-4 py-3">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          <p className="flex-1 font-body text-sm text-emerald-200">{notice}</p>
        </div>
      ) : null}

      {/* Текущий статус показа */}
      <section className={`rounded-2xl border p-4 sm:p-5 ${overview?.isActiveNow ? 'border-emerald-400/25 bg-emerald-400/[0.05]' : 'border-amber-300/20 bg-amber-300/[0.03]'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${overview?.isActiveNow ? 'bg-emerald-400/15 text-emerald-300' : 'bg-amber-300/10 text-amber-200'}`}>
              <CalendarClock className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-base font-semibold text-white">
                {overview?.isActiveNow ? 'Анкета в каталоге' : 'Анкета скрыта из каталога'}
              </p>
              <p className="mt-0.5 font-body text-xs text-white/45">
                {overview?.isActiveNow
                  ? `Текущий слот до ${formatDateTime(overview.activeSlotEndsAt!)} МСК`
                  : 'Оплатите дни или часы, чтобы анкета появилась в выдаче'}
              </p>
            </div>
          </div>
          <Link
            href="/model/wallet"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 font-body text-xs font-medium text-white/80 transition-colors hover:border-[#d4af37]/40 hover:text-[#d4af37]"
          >
            <Wallet className="h-3.5 w-3.5" />
            Баланс: {formatRubles(balanceKopecks)} ₽
          </Link>
        </div>
        {overview?.paidThroughAt ? (
          <p className="mt-3 border-t border-white/[0.06] pt-3 font-body text-xs text-white/40">
            Всего оплачено до <span className="font-medium text-white/70">{formatDateTime(overview.paidThroughAt)} МСК</span>
          </p>
        ) : null}
      </section>

      {/* Переключатель режима */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/[0.06] bg-[#141414] p-1.5">
        {(['day', 'hour'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => switchKind(mode)}
            className={`rounded-lg px-3 py-2.5 font-body text-sm font-medium transition-colors ${
              kind === mode ? 'bg-[#d4af37] text-black' : 'text-white/55 hover:text-white'
            }`}
          >
            {mode === 'day' ? `По дням · ${formatRubles(overview?.dayPriceKopecks ?? 30000)} ₽/сут.` : `По часам · ${formatRubles(overview?.hourPriceKopecks ?? 2000)} ₽/час`}
          </button>
        ))}
      </div>

      {kind === 'day' ? (
        <section className="rounded-2xl border border-white/[0.06] bg-[#141414]/80 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-white/60">Выберите дни</h2>
            <div className="flex flex-wrap gap-1.5">
              {[{ n: 1, label: 'Сегодня' }, { n: 2, label: '+ Завтра' }, { n: 7, label: '7 дней' }, { n: 30, label: '30 дней' }].map((p) => (
                <button
                  key={p.n}
                  type="button"
                  onClick={() => selectDayRange(p.n)}
                  className="rounded-lg border border-white/10 px-2.5 py-1 font-body text-[11px] text-white/65 hover:border-[#d4af37]/40 hover:text-[#d4af37]"
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="rounded-lg px-2 py-1 font-body text-[11px] text-white/35 hover:text-white/70"
              >
                Сбросить
              </button>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
            {dayOptions.map((day) => {
              const alreadyPaid = paidStarts.has(Date.parse(`${day.value}T00:00:00+03:00`));
              const active = selected.has(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  disabled={alreadyPaid}
                  onClick={() => toggle(day.value)}
                  className={`flex flex-col items-center rounded-xl border px-2 py-2.5 transition-all disabled:cursor-default disabled:opacity-45 ${
                    active
                      ? 'border-[#d4af37] bg-[#d4af37]/10 text-[#d4af37] shadow-[0_0_0_1px_#d4af37]'
                      : alreadyPaid
                        ? 'border-emerald-400/25 bg-emerald-400/[0.06] text-emerald-200'
                        : 'border-white/[0.08] bg-white/[0.02] text-white/75 hover:border-white/25'
                  }`}
                >
                  <span className="font-body text-[10px] uppercase opacity-60">{day.weekday}</span>
                  <span className="mt-0.5 font-body text-sm font-medium">{day.dayMonth}</span>
                  <span className="mt-0.5 font-body text-[10px] opacity-70">
                    {alreadyPaid ? 'Оплачен' : `${formatRubles(unitPrice)} ₽`}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 font-body text-[11px] text-white/30">
            Сутки — с 00:00 до 00:00 по Москве. Неполные сутки (если купить днём) стоят как полные. Уже оплаченные дни отмечены зелёным.
          </p>
        </section>
      ) : (
        <section className="rounded-2xl border border-white/[0.06] bg-[#141414]/80 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-white/60">Выберите часы (МСК)</h2>
            <input
              type="date"
              value={hourDate}
              min={mskDateStr(Date.now())}
              onChange={(e) => setHourDate(e.target.value || mskDateStr(Date.now()))}
              className="rounded-lg border border-white/10 bg-[#0e0e0e] px-3 py-1.5 font-body text-xs text-white outline-none focus:border-[#d4af37]/50"
            />
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            {hourOptions.map((hour) => {
              const alreadyPaid = paidStarts.has(Date.parse(hour.value));
              const active = selected.has(hour.value);
              return (
                <button
                  key={hour.value}
                  type="button"
                  disabled={hour.past || alreadyPaid}
                  onClick={() => toggle(hour.value)}
                  className={`rounded-lg border px-2 py-2 font-body text-xs font-medium tabular-nums transition-all disabled:cursor-default disabled:opacity-35 ${
                    active
                      ? 'border-[#d4af37] bg-[#d4af37]/10 text-[#d4af37] shadow-[0_0_0_1px_#d4af37]'
                      : alreadyPaid
                        ? 'border-emerald-400/25 bg-emerald-400/[0.06] text-emerald-200'
                        : 'border-white/[0.08] bg-white/[0.02] text-white/75 hover:border-white/25'
                  }`}
                >
                  {alreadyPaid ? '✓ ' : ''}{hour.label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Итог и оплата */}
      <section className="rounded-2xl border border-[#d4af37]/20 bg-gradient-to-br from-[#1c1910] to-[#141414] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-body text-xs uppercase tracking-wide text-white/40">К оплате</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-white">
              {formatRubles(totalKopecks)} <span className="text-[#d4af37]">₽</span>
            </p>
            <p className="mt-1 font-body text-xs text-white/40">
              {newSelection.length} {kind === 'day' ? 'сут.' : 'час.'} × {formatRubles(unitPrice)} ₽
              {overview?.isPremium ? ' (Премиум ×2)' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleBuy()}
            disabled={!newSelection.length || !enoughBalance || buying}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b8941f] px-6 py-3 font-body text-sm font-semibold text-black transition-all hover:shadow-lg disabled:opacity-50"
          >
            {buying ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Оплатить с баланса
          </button>
        </div>
        {!enoughBalance ? (
          <p className="mt-3 font-body text-xs text-amber-200/80">
            Недостаточно средств: на балансе {formatRubles(balanceKopecks)} ₽.{' '}
            <Link href="/model/wallet" className="font-semibold text-[#d4af37] underline underline-offset-4">
              Пополнить баланс
            </Link>
          </p>
        ) : null}
      </section>
    </div>
  );
}
