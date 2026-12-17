'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Crown,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { api, type PlacementOverview } from '@/lib/api-client';
import { formatMoneyRu } from '@/lib/format-date';
import { PlacementCalendar } from '@/components/model/PlacementCalendar';
import { TariffSpoiler } from '@/components/model/TariffSpoiler';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const HORIZON_DAYS = 30;

interface PaidSlot {
  start: number;
  end: number;
}

function isSlotCovered(paidSlots: PaidSlot[], start: number, end: number): boolean {
  return paidSlots.some((s) => s.start <= start && s.end >= end);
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

function pickFreeDays(paidSlots: PaidSlot[], count: number, todayMs: number): string[] {
  const pickable: string[] = [];
  for (let i = 0; i < HORIZON_DAYS && pickable.length < count; i++) {
    const start = todayMs + i * DAY_MS;
    if (!isSlotCovered(paidSlots, start, start + DAY_MS)) {
      pickable.push(mskDateStr(start));
    }
  }
  return pickable;
}

export default function ModelPlacementPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-[50vh] items-center justify-center mc-text-muted">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    }>
      <ModelPlacementContent />
    </Suspense>
  );
}

function ModelPlacementContent() {
  const searchParams = useSearchParams();
  const paymentStatus = searchParams.get('payment');
  const returnedOrderId = searchParams.get('order');

  const [overview, setOverview] = useState<PlacementOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [packageDays, setPackageDays] = useState<3 | 7 | 30>(3);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [rescheduleSlotId, setRescheduleSlotId] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);

  // Остаток старого банка часов (если остался после перехода на пакеты)
  const [hourMode, setHourMode] = useState(false);
  const [selectedHours, setSelectedHours] = useState<Set<string>>(new Set());
  const [hourDate, setHourDate] = useState(() => mskDateStr(Date.now()));
  const [spendingHours, setSpendingHours] = useState(false);

  const paidSlots = useMemo<PaidSlot[]>(
    () => (overview?.upcomingSlots ?? []).map((s) => ({
      start: new Date(s.startsAt).getTime(),
      end: new Date(s.endsAt).getTime(),
    })),
    [overview],
  );

  const nowMs = Date.now();
  const todayMs = Date.parse(`${mskDateStr(nowMs)}T00:00:00+03:00`);

  const packages = overview?.packages ?? [
    { days: 3 as const, priceKopecks: 22_500 },
    { days: 7 as const, priceKopecks: 45_000 },
    { days: 30 as const, priceKopecks: 165_000 },
  ];
  const activePackage = packages.find((p) => p.days === packageDays) ?? packages[0];
  const profileReady = Boolean(overview && overview.verificationStatus === 'verified' && overview.isPublished);

  const load = useCallback(async () => {
    try {
      const data = await api.getMyPlacement();
      setOverview(data);
      setError(null);
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить размещение');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Автовыбор ровно N свободных дней при смене пакета или после оплаты
  useEffect(() => {
    if (!overview) return;
    setSelected((prev) => {
      const valid = [...prev].filter((d) => {
        const start = Date.parse(`${d}T00:00:00+03:00`);
        return start >= todayMs && start < todayMs + HORIZON_DAYS * DAY_MS && !isSlotCovered(paidSlots, start, start + DAY_MS);
      });
      if (valid.length === packageDays) return new Set(valid);
      return new Set(pickFreeDays(paidSlots, packageDays, todayMs));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packageDays, paidSlots, overview?.profileId]);

  // Возврат с платёжной формы T-Bank: проверяем статус заказа и опрашиваем при pending
  const pollCountRef = useRef(0);
  useEffect(() => {
    if (!returnedOrderId || !overview) return;
    const order = overview.recentPackageOrders.find((o) => o.id === returnedOrderId);
    if (order?.status === 'succeeded') {
      setNotice(`Оплата прошла — ${order.packageDays} дн. размещения открыты в календаре.`);
      return;
    }
    if (order?.status === 'refund_pending') {
      setNotice('Оплата получена, часть дней уже занята — поддержка вернёт стоимость занятых дней на карту.');
      return;
    }
    if (paymentStatus === 'fail' || order?.status === 'failed') {
      setError('Оплата не прошла или была отменена. Выберите пакет и попробуйте ещё раз.');
      return;
    }
    if (pollCountRef.current >= 6) return;
    const timer = setTimeout(async () => {
      pollCountRef.current += 1;
      const updated = await load();
      const settled = updated?.recentPackageOrders.find((o) => o.id === returnedOrderId);
      if (settled && settled.status !== 'pending') {
        setNotice(
          settled.status === 'succeeded'
            ? `Оплата прошла — ${settled.packageDays} дн. размещения открыты.`
            : 'Оплата получена, часть дней уже занята — поддержка вернёт стоимость занятых дней.',
        );
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [returnedOrderId, paymentStatus, overview, load]);

  const selectPackage = (days: 3 | 7 | 30) => {
    setPackageDays(days);
    setNotice(null);
    setError(null);
    setSelected(new Set(pickFreeDays(paidSlots, days, todayMs)));
  };

  const toggleDay = (dateStr: string) => {
    if (rescheduleSlotId) {
      void handleReschedule(dateStr);
      return;
    }
    setNotice(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(dateStr)) {
        next.delete(dateStr);
      } else if (next.size < packageDays) {
        next.add(dateStr);
      }
      return next;
    });
  };

  const futureDaySlots = useMemo(
    () => (overview?.upcomingSlots ?? []).filter((s) => s.kind === 'day' && new Date(s.startsAt).getTime() > Date.now()),
    [overview],
  );

  const handleReschedule = async (dateStr: string) => {
    if (!rescheduleSlotId || rescheduling) return;
    setRescheduling(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.reschedulePlacementSlot(rescheduleSlotId, dateStr);
      setOverview(updated);
      setRescheduleSlotId(null);
      setNotice(`Дата перенесена на ${new Date(`${dateStr}T12:00:00+03:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось перенести дату');
    } finally {
      setRescheduling(false);
    }
  };

  const sortedDates = useMemo(() => [...selected].sort(), [selected]);
  const canCheckout = profileReady && !overview?.permanentPlacement && sortedDates.length === packageDays;

  const handleCheckout = async () => {
    if (!canCheckout || paying) return;
    setError(null);
    setNotice(null);
    setPaying(true);
    try {
      const res = await api.checkoutPlacementPackage(packageDays, sortedDates);
      if (res.paymentUrl) {
        window.location.href = res.paymentUrl;
        return;
      }
      if (res.simulationAvailable) {
        setPendingOrderId(res.orderId);
        setNotice(`Заявка на ${packageDays} дн. за ${formatRubles(res.amountKopecks)} ₽ создана. Подтвердите оплату (dev-режим без Т-Банка).`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось создать платёж');
    } finally {
      setPaying(false);
    }
  };

  const handleSimulate = async () => {
    if (!pendingOrderId || simulating) return;
    setSimulating(true);
    setError(null);
    try {
      const updated = await api.simulatePlacementPackageOrder(pendingOrderId);
      setOverview(updated);
      setPendingOrderId(null);
      setNotice(`Оплата ${packageDays} дн. подтверждена — дни открыты в календаре.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось подтвердить оплату');
    } finally {
      setSimulating(false);
    }
  };

  const freshHours = useMemo(
    () => [...selectedHours].filter((iso) => !isSlotCovered(paidSlots, Date.parse(iso), Date.parse(iso) + HOUR_MS)),
    [selectedHours, paidSlots],
  );
  const hourBalance = overview?.hourBalance ?? 0;

  const handleSpendHours = async () => {
    if (!freshHours.length || freshHours.length > hourBalance || spendingHours) return;
    setSpendingHours(true);
    setError(null);
    try {
      const updated = await api.purchasePlacement({ kind: 'hour', hours: freshHours });
      setOverview(updated);
      setSelectedHours(new Set());
      setHourMode(false);
      setNotice(`Списано ${freshHours.length} ч из банка часов.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось списать часы');
    } finally {
      setSpendingHours(false);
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
            Выберите пакет и дни показа (00:00–24:00 по Москве). Оплата напрямую через Т-Банк, без пополнения баланса.
          </p>
        </div>
        {overview?.isPremium ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d4af37]/30 bg-[#d4af37]/10 px-3 py-1 font-body text-xs font-semibold mc-gold">
            <Crown className="h-3.5 w-3.5" />
            Премиум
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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border mc-ok-badge px-4 py-3">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 mc-ok" />
            <p className="font-body text-sm mc-ok">{notice}</p>
          </div>
          {pendingOrderId ? (
            <button
              type="button"
              data-qa-simulate-placement-order
              onClick={() => void handleSimulate()}
              disabled={simulating}
              className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-3 py-1.5 font-body text-xs font-semibold text-black disabled:opacity-50"
            >
              {simulating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Эмулировать оплату (dev)
            </button>
          ) : null}
        </div>
      ) : null}

      {overview && !profileReady ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border mc-warn-badge px-4 py-3 font-body text-sm mc-warn">
          <span>
            {overview.verificationStatus !== 'verified'
              ? 'Оплатить размещение можно после верификации анкеты.'
              : 'Перед оплатой размещения опубликуйте анкету в разделе «Профиль», чтобы она появилась в каталоге.'}
          </span>
          <Link
            href={overview.verificationStatus !== 'verified' ? '/model/profile?step=verification' : '/model/profile'}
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
                {overview?.isActiveNow ? 'В смене — контакты открыты' : 'Не в смене — анкета в обычной выдаче'}
              </p>
              <p className="mt-0.5 font-body text-xs mc-text-muted">
                {overview?.permanentPlacement
                  ? 'Бессрочное размещение от администрации — оплачивать пакеты не нужно'
                  : overview?.isActiveNow && overview.activeSlotEndsAt
                    ? `Анкета вверху каталога, контакты открыты до ${formatDateTime(overview.activeSlotEndsAt)} МСК`
                    : 'В оплаченный день анкета поднимется вверх каталога и откроет контакты'}
              </p>
            </div>
          </div>
        </div>
        {overview?.paidThroughAt ? (
          <p className="mt-3 border-t mc-border pt-3 font-body text-xs mc-text-muted">
            Оплачено до <span className="font-medium mc-text-2">{formatDateTime(overview.paidThroughAt)} МСК</span>
          </p>
        ) : null}
      </section>

      {/* Пакеты прямой оплаты */}
      <section>
        <h2 className="mb-2.5 font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">
          1. Выберите пакет дней
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {packages.map((pkg) => {
            const active = packageDays === pkg.days;
            const perDay = Math.round(pkg.priceKopecks / pkg.days);
            return (
              <button
                key={pkg.days}
                type="button"
                data-qa-package-option={pkg.days}
                aria-pressed={active}
                onClick={() => selectPackage(pkg.days)}
                className={`relative rounded-2xl border p-4 text-left transition-all ${
                  active
                    ? 'border-[#d4af37] bg-[#d4af37]/[0.08] shadow-[0_0_0_1px_#d4af37]'
                    : 'mc-card mc-border mc-hover-gold'
                }`}
              >
                {pkg.days === 30 ? (
                  <span className="absolute right-3 top-3 rounded-full bg-[#d4af37]/15 px-2 py-0.5 font-body text-[10px] font-semibold mc-gold">
                    Выгоднее всего
                  </span>
                ) : null}
                <p className="font-display text-lg font-bold mc-text">{pkg.days} {pkg.days === 3 ? 'дня' : 'дней'}</p>
                <p className="mt-1 font-display text-2xl font-bold tabular-nums mc-gold">{formatRubles(pkg.priceKopecks)} ₽</p>
                <p className="mt-1 font-body text-xs mc-text-muted">{formatRubles(perDay)} ₽ за день показа</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Календарь дней */}
      <section className="rounded-2xl mc-card p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">
            2. Дни показа — выбрано {sortedDates.length} из {packageDays}
          </h2>
          <button
            type="button"
            onClick={() => setSelected(new Set(pickFreeDays(paidSlots, packageDays, todayMs)))}
            className="rounded-lg border mc-border px-2.5 py-1 font-body text-[11px] mc-text-muted mc-hover-gold mc-hover-gold-text"
          >
            Автовыбор {packageDays} свободных дней
          </button>
        </div>
        <PlacementCalendar
          mode="day"
          selected={selected}
          onToggle={toggleDay}
          hourDate={hourDate}
          onSelectHourDate={setHourDate}
          paidSlots={paidSlots}
          dayPriceKopecks={overview?.dayPriceKopecks ?? 7500}
          formatPrice={formatRubles}
        />
        <p className="mt-3 font-body text-xs mc-text-faint">
          Доступны сегодня (даже вечером) и любые свободные дни на {HORIZON_DAYS} дней вперёд. Уже оплаченные дни отмечены ✓ и не требуют повторной оплаты.
        </p>
      </section>

      <TariffSpoiler title="Правила размещения и возвратов">
        <p>
          <span className="font-semibold mc-text-2">Оплата напрямую:</span> пакет 3 дня — 225 ₽, 7 дней — 450 ₽, 30 дней — 1 650 ₽.
          Деньги списываются картой или через СБП на платёжной форме Т-Банка; рублёвый баланс для этого пополнять не нужно.
        </p>
        <p>
          <span className="font-semibold mc-text-2">Как открываются дни:</span> после подтверждения оплаты Т-Банком выбранные дни отмечаются галочкой ✓
          и анкета показывается в каталоге с 00:00 до 24:00 по Москве.
        </p>
        <p>
          <span className="font-semibold mc-text-2">Премиум:</span> бейдж сохраняется при ставке от 15 000 ₽/час, но наценки на размещение нет — цена пакетов единая для всех анкет.
        </p>
        <p>
          <span className="font-semibold mc-text-2">Если день уже занят:</span> при оформлении занятые дни заблокированы. Если день успели оплатить параллельно,
          остальные дни откроются сразу, а стоимость занятых дней будет возвращена на карту через поддержку.
        </p>
      </TariffSpoiler>

      {/* Перенос будущих оплаченных дней */}
      {futureDaySlots.length > 0 ? (
        <section className="rounded-2xl border mc-border mc-card p-4 sm:p-5" data-qa-future-slots>
          <h2 className="font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">
            Перенос оплаченных дат
          </h2>
          <p className="mt-1 font-body text-xs mc-text-muted">
            Если планы изменились, будущую дату можно бесплатно перенести на другой свободный день до её начала (00:00 МСК).
          </p>
          {rescheduleSlotId ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d4af37]/30 bg-[#d4af37]/[0.07] px-3 py-2.5">
              <p className="font-body text-xs mc-gold">
                {rescheduling ? 'Переносим…' : 'Выберите новую свободную дату в календаре выше'}
              </p>
              <button
                type="button"
                onClick={() => setRescheduleSlotId(null)}
                disabled={rescheduling}
                className="font-body text-xs font-semibold mc-text-2 underline underline-offset-4"
              >
                Отмена
              </button>
            </div>
          ) : null}
          <ul className="mt-3 divide-y mc-border">
            {futureDaySlots.map((slot) => (
              <li key={slot.id} className="flex items-center justify-between gap-3 py-2">
                <span className="font-body text-sm mc-text">
                  {new Date(slot.startsAt).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })}
                </span>
                <button
                  type="button"
                  data-qa-reschedule-slot={slot.id}
                  onClick={() => {
                    setRescheduleSlotId(slot.id);
                    setNotice(null);
                    setError(null);
                  }}
                  disabled={rescheduling}
                  className="rounded-lg border mc-border px-2.5 py-1 font-body text-xs mc-text-2 mc-hover-gold mc-hover-gold-text disabled:opacity-50"
                >
                  Перенести
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Остаток банка часов (только если часы уже есть) */}
      {hourBalance > 0 || hourMode ? (
        <section data-qa-hour-bank className="rounded-2xl border mc-border mc-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#d4af37]/10 mc-gold">
                <Clock3 className="h-4 w-4" />
              </span>
              <div>
                <p className="font-display text-sm font-semibold mc-text">
                  Остаток банка часов: <span data-qa-hour-balance={hourBalance} className="tabular-nums">{hourBalance} ч</span>
                </p>
                <p className="font-body text-xs mc-text-muted">Ранее купленные часы можно дорасходовать на отдельные часы показа.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setHourMode((v) => !v)}
              className="rounded-lg border mc-border px-3 py-1.5 font-body text-xs mc-text-2 mc-hover-gold mc-hover-gold-text"
            >
              {hourMode ? 'Скрыть' : 'Расходовать часы'}
            </button>
          </div>
          {hourMode ? (
            <div className="mt-4 border-t mc-border pt-4">
              <PlacementCalendar
                mode="hour"
                selected={selectedHours}
                onToggle={(iso) => setSelectedHours((prev) => {
                  const next = new Set(prev);
                  if (next.has(iso)) next.delete(iso); else next.add(iso);
                  return next;
                })}
                hourDate={hourDate}
                onSelectHourDate={setHourDate}
                paidSlots={paidSlots}
                dayPriceKopecks={overview?.dayPriceKopecks ?? 7500}
                formatPrice={formatRubles}
              />
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="font-body text-xs mc-text-muted">Выбрано {freshHours.length} ч · 1 ч показа = 1 ч банка</p>
                <button
                  type="button"
                  onClick={() => void handleSpendHours()}
                  disabled={!profileReady || !freshHours.length || freshHours.length > hourBalance || spendingHours}
                  className="rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b8941f] px-4 py-2 font-body text-xs font-semibold text-black disabled:opacity-50"
                >
                  Списать часы из банка
                </button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Итог и оплата */}
      {!overview?.permanentPlacement ? (
        <section className="rounded-2xl border border-[#d4af37]/20 mc-hero p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-body text-xs uppercase tracking-wide mc-text-muted">К оплате напрямую</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums mc-text">
                {formatRubles(activePackage.priceKopecks)} <span className="mc-gold">₽</span>
              </p>
              <p className="mt-1 font-body text-xs mc-text-muted">
                Пакет {packageDays} {packageDays === 3 ? 'дня' : 'дней'} · выбрано {sortedDates.length} из {packageDays} дн.
              </p>
            </div>
            <button
              type="button"
              data-qa-pay-package
              onClick={() => void handleCheckout()}
              disabled={!canCheckout || paying}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b8941f] px-6 py-3 font-body text-sm font-semibold text-black transition-all hover:shadow-lg disabled:opacity-50"
            >
              {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : <ExternalLink className="h-4 w-4" />}
              Оплатить {packageDays} {packageDays === 3 ? 'дня' : 'дней'} за {formatRubles(activePackage.priceKopecks)} ₽
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
