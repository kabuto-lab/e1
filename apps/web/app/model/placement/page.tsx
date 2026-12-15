'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Crown,
  Loader2,
  Wallet,
} from 'lucide-react';
import { api, type PlacementKind, type PlacementOverview } from '@/lib/api-client';
import { formatMoneyRu } from '@/lib/format-date';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** До конца суток осталось меньше 4 часов — сутки не продаём, предлагаем почасовой показ. */
const MIN_DAY_REMAINING_MS = 4 * HOUR_MS;

interface PaidSlot {
  start: number;
  end: number;
  priceKopecks: number;
}

function isSlotCovered(paidSlots: PaidSlot[], start: number, end: number): boolean {
  return paidSlots.some((s) => s.start <= start && s.end >= end);
}

/** Зачёт уже оплаченных часов внутри суток (фактическая стоимость, не больше цены суток). */
function dayCreditKopecks(paidSlots: PaidSlot[], start: number, end: number, dayPriceKopecks: number): number {
  const overlapping = paidSlots
    .filter((s) => s.start < end && s.end > start)
    .map((s) => ({ start: Math.max(start, s.start), end: Math.min(end, s.end), unitPerMs: s.priceKopecks / (s.end - s.start) }))
    .sort((a, b) => a.start - b.start);
  let credit = 0;
  let cursor = start;
  for (const s of overlapping) {
    const from = Math.max(cursor, s.start);
    if (s.end > from) {
      credit += (s.end - from) * s.unitPerMs;
      cursor = s.end;
    }
  }
  return Math.min(dayPriceKopecks, Math.round(credit));
}

function formatRubles(kopecks: number): string {
  return formatMoneyRu(kopecks / 100);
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
  const [buyingPackage, setBuyingPackage] = useState(false);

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

  const nowMs = Date.now();
  const dayOptions = useMemo(
    () => Array.from({ length: 31 }, (_, i) => {
      const ms = todayMs + i * DAY_MS;
      return {
        value: mskDateStr(ms),
        ...mskDayLabel(ms),
        tooLate: ms + DAY_MS > nowMs && ms + DAY_MS - nowMs < MIN_DAY_REMAINING_MS,
      };
    }),
    [todayMs, nowMs],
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

  const paidSlots = useMemo<PaidSlot[]>(
    () => (overview?.upcomingSlots ?? []).map((s) => ({
      start: new Date(s.startsAt).getTime(),
      end: new Date(s.endsAt).getTime(),
      priceKopecks: s.priceKopecks,
    })),
    [overview],
  );

  const dayPrice = overview?.dayPriceKopecks ?? 30_000;
  const hoursPerSlot = overview?.isPremium ? 2 : 1;

  const { newSelection, creditKopecks, totalKopecks, totalHours } = useMemo(() => {
    let credit = 0;
    let total = 0;
    const fresh: string[] = [];
    for (const value of selected) {
      const start = kind === 'day' ? Date.parse(`${value}T00:00:00+03:00`) : Date.parse(value);
      const end = start + (kind === 'day' ? DAY_MS : HOUR_MS);
      if (isSlotCovered(paidSlots, start, end)) continue;
      fresh.push(value);
      if (kind === 'day') {
        const c = dayCreditKopecks(paidSlots, start, end, dayPrice);
        credit += c;
        total += dayPrice - c;
      }
    }
    return {
      newSelection: fresh,
      creditKopecks: credit,
      totalKopecks: total,
      totalHours: kind === 'hour' ? fresh.length * hoursPerSlot : 0,
    };
  }, [kind, selected, paidSlots, dayPrice, hoursPerSlot]);

  const balanceKopecks = overview?.balanceKopecks ?? 0;
  const hourBalance = overview?.hourBalance ?? 0;
  const enoughBalance = balanceKopecks >= totalKopecks;
  const enoughHours = hourBalance >= totalHours;
  const packagePriceKopecks = overview?.hourPackagePriceKopecks ?? 50_000;
  const packageHours = overview?.hourPackageHours ?? 24;
  const canAffordPackage = balanceKopecks >= packagePriceKopecks;
  const profileReady = Boolean(overview && overview.verificationStatus === 'verified' && overview.isPublished);

  const handleBuyPackage = async () => {
    if (!canAffordPackage || buyingPackage) return;
    setError(null);
    setNotice(null);
    setBuyingPackage(true);
    try {
      const updated = await api.purchaseHourPackage();
      setOverview(updated);
      setNotice(`Пакет ${packageHours} часов куплен за ${formatRubles(packagePriceKopecks)} ₽. Теперь выберите часы в календаре — они спишутся из банка.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось купить пакет часов');
    } finally {
      setBuyingPackage(false);
    }
  };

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
    const pickable = dayOptions.filter((d) => {
      const start = Date.parse(`${d.value}T00:00:00+03:00`);
      return !d.tooLate && !isSlotCovered(paidSlots, start, start + DAY_MS);
    });
    setSelected(new Set(pickable.slice(0, count).map((d) => d.value)));
  };

  const switchKind = (next: PlacementKind) => {
    setKind(next);
    setSelected(new Set());
    setNotice(null);
  };

  const handleBuy = async () => {
    if (!newSelection.length || buying) return;
    if (kind === 'day' && !enoughBalance) return;
    if (kind === 'hour' && !enoughHours) return;
    setError(null);
    setNotice(null);
    setBuying(true);
    try {
      const updated = await api.purchasePlacement(
        kind === 'day' ? { kind, dates: newSelection } : { kind, hours: newSelection },
      );
      setOverview(updated);
      setSelected(new Set());
      setNotice(
        kind === 'day'
          ? `Оплачено ${newSelection.length} сут. на ${formatRubles(totalKopecks)} ₽. Анкета появится в каталоге в выбранное время.`
          : `Из банка списано ${totalHours} ч. Анкета появится в каталоге в выбранное время.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось оплатить размещение');
    } finally {
      setBuying(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center mc-text-muted">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold mc-text">Размещение анкеты</h1>
          <p className="mt-1 font-body text-sm mc-text-faint">
            Анкета видна в каталоге только в оплаченные дни или часы (время московское).
          </p>
        </div>
        {overview?.isPremium ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d4af37]/30 bg-[#d4af37]/10 px-3 py-1 font-body text-xs font-semibold mc-gold">
            <Crown className="h-3.5 w-3.5" />
            Премиум ×2
          </span>
        ) : null}
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="flex-1 font-body text-sm mc-err">{error}</p>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-start gap-2 rounded-xl border mc-ok-badge px-4 py-3">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 mc-ok" />
          <p className="flex-1 font-body text-sm mc-ok">{notice}</p>
        </div>
      ) : null}

      {overview && (overview.verificationStatus !== 'verified' || !overview.isPublished) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border mc-warn-badge px-4 py-3 font-body text-sm mc-warn">
          <span>
            {overview.verificationStatus !== 'verified'
              ? 'Платное размещение доступно после верификации анкеты. Пополнить баланс можно уже сейчас.'
              : 'Перед покупкой размещения опубликуйте анкету в разделе «Профиль», чтобы она появилась в каталоге.'}
          </span>
          <Link
            href={overview.verificationStatus !== 'verified' ? '/model#verification' : '/model/profile'}
            className="font-semibold underline underline-offset-4"
          >
            {overview.verificationStatus !== 'verified' ? 'Пройти верификацию →' : 'Открыть профиль →'}
          </Link>
        </div>
      ) : null}

      {/* Текущий статус показа */}
      <section className={`rounded-2xl border p-4 sm:p-5 ${overview?.isActiveNow ? 'border-emerald-400/25 bg-emerald-400/[0.05]' : 'border-amber-300/20 bg-amber-300/[0.03]'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${overview?.isActiveNow ? 'bg-emerald-400/15 mc-ok' : 'bg-amber-300/10 mc-warn'}`}>
              <CalendarClock className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-base font-semibold mc-text">
                {overview?.isActiveNow ? 'Анкета в каталоге' : 'Анкета скрыта из каталога'}
              </p>
              <p className="mt-0.5 font-body text-xs mc-text-muted">
                {overview?.isActiveNow
                  ? `Текущий слот до ${formatDateTime(overview.activeSlotEndsAt!)} МСК`
                  : 'Оплатите дни или часы, чтобы анкета появилась в выдаче'}
              </p>
            </div>
          </div>
          <Link
            href="/model/wallet"
            className="inline-flex items-center gap-1.5 rounded-lg border mc-border px-3 py-2 font-body text-xs font-medium mc-text-2 transition-colors mc-hover-gold mc-hover-gold-text"
          >
            <Wallet className="h-3.5 w-3.5" />
            Баланс: {formatRubles(balanceKopecks)} ₽
          </Link>
        </div>
        {overview?.paidThroughAt ? (
          <p className="mt-3 border-t mc-border pt-3 font-body text-xs mc-text-muted">
            Всего оплачено до <span className="font-medium mc-text-2">{formatDateTime(overview.paidThroughAt)} МСК</span>
          </p>
        ) : null}
      </section>

      {/* Переключатель режима */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border mc-border mc-surface p-1.5">
        {(['day', 'hour'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => switchKind(mode)}
            className={`rounded-lg px-3 py-2.5 font-body text-sm font-medium transition-colors ${
              kind === mode ? 'bg-[#d4af37] text-black' : 'mc-text-muted hover:mc-text'
            }`}
          >
            {mode === 'day' ? `По дням · ${formatRubles(overview?.dayPriceKopecks ?? 30000)} ₽/сут.` : 'По часам · из банка часов'}
          </button>
        ))}
      </div>

      {kind === 'hour' ? (
        <section data-qa-hour-bank className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#d4af37]/20 mc-hero p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4af37]/15 mc-gold">
              <Clock3 className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-base font-semibold mc-text">
                В банке: <span data-qa-hour-balance={hourBalance} className="tabular-nums">{hourBalance} ч</span>
              </p>
              <p className="mt-0.5 font-body text-xs mc-text-muted">
                Пакет {packageHours} ч за {formatRubles(packagePriceKopecks)} ₽ — часы не сгорают, распределяйте их по любым датам.
                {overview?.isPremium ? ' Для Премиум 1 ч показа = 2 ч банка.' : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-col items-stretch gap-1">
            <button
              type="button"
              data-qa-buy-hour-package
              onClick={() => void handleBuyPackage()}
              disabled={!profileReady || !canAffordPackage || buyingPackage}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b8941f] px-4 py-2.5 font-body text-xs font-semibold text-black transition-all hover:shadow-lg disabled:opacity-50"
            >
              {buyingPackage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Купить {packageHours} ч за {formatRubles(packagePriceKopecks)} ₽
            </button>
            {!canAffordPackage ? (
              <p className="text-center font-body text-[11px] mc-warn">
                Не хватает {formatRubles(packagePriceKopecks - balanceKopecks)} ₽ —{' '}
                <Link href="/model/wallet" className="font-semibold underline underline-offset-4">пополнить</Link>
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      {kind === 'day' ? (
        <section className="rounded-2xl mc-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">Выберите дни</h2>
            <div className="flex flex-wrap gap-1.5">
              {[{ n: 1, label: 'Сегодня' }, { n: 2, label: '+ Завтра' }, { n: 7, label: '7 дней' }, { n: 30, label: '30 дней' }].map((p) => (
                <button
                  key={p.n}
                  type="button"
                  onClick={() => selectDayRange(p.n)}
                  className="rounded-lg border mc-border px-2.5 py-1 font-body text-[11px] mc-text-muted mc-hover-gold mc-hover-gold-text"
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="rounded-lg px-2 py-1 font-body text-[11px] mc-text-faint hover:mc-text-2"
              >
                Сбросить
              </button>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7">
            {dayOptions.map((day) => {
              const start = Date.parse(`${day.value}T00:00:00+03:00`);
              const alreadyPaid = isSlotCovered(paidSlots, start, start + DAY_MS);
              const unavailable = alreadyPaid || day.tooLate;
              const active = selected.has(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  disabled={unavailable}
                  title={day.tooLate && !alreadyPaid ? 'До конца суток осталось меньше 4 часов — выберите показ по часам' : undefined}
                  onClick={() => toggle(day.value)}
                  className={`flex flex-col items-center rounded-xl border px-2 py-2.5 transition-all disabled:cursor-default disabled:opacity-45 ${
                    active
                      ? 'border-[#d4af37] bg-[#d4af37]/10 mc-gold shadow-[0_0_0_1px_#d4af37]'
                      : alreadyPaid
                        ? 'border-emerald-400/25 bg-emerald-400/[0.06] mc-ok'
                        : 'mc-border mc-pill mc-text-2 hover:mc-border-strong'
                  }`}
                >
                  <span className="font-body text-[10px] uppercase opacity-60">{day.weekday}</span>
                  <span className="mt-0.5 font-body text-sm font-medium">{day.dayMonth}</span>
                  <span className="mt-0.5 font-body text-[10px] opacity-70">
                    {alreadyPaid ? 'Оплачен' : day.tooLate ? 'По часам' : `${formatRubles(dayPrice)} ₽`}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 font-body text-[11px] mc-text-faint">
            Сутки — с 00:00 до 00:00 по Москве. Если до конца суток осталось меньше 4 часов, доступен только почасовой показ. Уже оплаченные часы внутри суток засчитываются в стоимость.
          </p>
        </section>
      ) : (
        <section className="rounded-2xl mc-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">Выберите часы (МСК)</h2>
            <input
              type="date"
              value={hourDate}
              min={mskDateStr(Date.now())}
              onChange={(e) => setHourDate(e.target.value || mskDateStr(Date.now()))}
              className="rounded-lg border mc-border mc-surface-2 px-3 py-1.5 font-body text-xs mc-text outline-none focus:border-[#d4af37]/50"
            />
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8">
            {hourOptions.map((hour) => {
              const start = Date.parse(hour.value);
              const alreadyPaid = isSlotCovered(paidSlots, start, start + HOUR_MS);
              const active = selected.has(hour.value);
              return (
                <button
                  key={hour.value}
                  type="button"
                  disabled={hour.past || alreadyPaid}
                  onClick={() => toggle(hour.value)}
                  className={`rounded-lg border px-2 py-2 font-body text-xs font-medium tabular-nums transition-all disabled:cursor-default disabled:opacity-35 ${
                    active
                      ? 'border-[#d4af37] bg-[#d4af37]/10 mc-gold shadow-[0_0_0_1px_#d4af37]'
                      : alreadyPaid
                        ? 'border-emerald-400/25 bg-emerald-400/[0.06] mc-ok'
                        : 'mc-border mc-pill mc-text-2 hover:mc-border-strong'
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
      <section className="rounded-2xl border border-[#d4af37]/20 mc-hero p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-body text-xs uppercase tracking-wide mc-text-muted">
              {kind === 'day' ? 'К оплате' : 'К списанию из банка'}
            </p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums mc-text">
              {kind === 'day' ? (
                <>{formatRubles(totalKopecks)} <span className="mc-gold">₽</span></>
              ) : (
                <>{totalHours} <span className="mc-gold">ч</span></>
              )}
            </p>
            <p className="mt-1 font-body text-xs mc-text-muted">
              {kind === 'day' ? (
                <>
                  {newSelection.length} сут. × {formatRubles(dayPrice)} ₽
                  {overview?.isPremium ? ' (Премиум ×2 — ставка от 15 000 ₽/час)' : ''}
                </>
              ) : (
                <>
                  {newSelection.length} ч показа × {hoursPerSlot} ч банка
                  {overview?.isPremium ? ' (Премиум ×2)' : ''}
                  {totalHours > 0 ? ` · останется ${Math.max(0, hourBalance - totalHours)} ч` : ''}
                </>
              )}
            </p>
            {creditKopecks > 0 ? (
              <p className="mt-1 font-body text-xs mc-ok">
                Учтены уже оплаченные часы: −{formatRubles(creditKopecks)} ₽
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => void handleBuy()}
            disabled={!profileReady || !newSelection.length || (kind === 'day' ? !enoughBalance : !enoughHours) || buying}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b8941f] px-6 py-3 font-body text-sm font-semibold text-black transition-all hover:shadow-lg disabled:opacity-50"
          >
            {buying ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {kind === 'day' ? 'Оплатить с баланса' : 'Списать часы из банка'}
          </button>
        </div>
        {kind === 'day' && !enoughBalance ? (
          <p className="mt-3 font-body text-xs mc-warn">
            Недостаточно средств: на балансе {formatRubles(balanceKopecks)} ₽.{' '}
            <Link href="/model/wallet" className="font-semibold mc-gold underline underline-offset-4">
              Пополнить баланс
            </Link>
          </p>
        ) : null}
        {kind === 'hour' && !enoughHours ? (
          <p className="mt-3 font-body text-xs mc-warn">
            В банке {hourBalance} ч, а нужно {totalHours} ч — купите пакет {packageHours} ч за {formatRubles(packagePriceKopecks)} ₽ выше.
          </p>
        ) : null}
      </section>
    </div>
  );
}
