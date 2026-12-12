'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Crown,
  Loader2,
  Megaphone,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {
  api,
  type BoostDurationHours,
  type BoostOverview,
  type BoostTier,
} from '@/lib/api-client';

const DURATIONS: BoostDurationHours[] = [3, 6, 12];

const TIER_META: Record<BoostTier, { title: string; subtitle: string; points: string[]; icon: typeof Megaphone }> = {
  catalog: {
    title: 'Частные массажистки',
    subtitle: 'Приоритет в выдаче каталога',
    points: ['Анкета выше обычных в сортировке по рейтингу', 'Золотой бейдж «Топ» на карточке'],
    icon: Megaphone,
  },
  home: {
    title: 'Главная + частные',
    subtitle: 'Каталог + блок на главной странице',
    points: ['Всё из тарифа «Частные массажистки»', 'Показ в блоке «Продвигаемые анкеты» на главной'],
    icon: Crown,
  },
};

function formatRubles(kopecks: number): string {
  return Math.round(kopecks / 100).toLocaleString('ru-RU');
}

function formatMsk(value: string): string {
  return new Date(value).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ModelBoostsPage() {
  const [overview, setOverview] = useState<BoostOverview | null>(null);
  const [tier, setTier] = useState<BoostTier>('catalog');
  const [hours, setHours] = useState<BoostDurationHours>(3);
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getMyBoosts();
      setOverview(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить продвижение');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const priceKopecks = overview?.priceGrid[tier]?.[hours] ?? 0;
  const balanceKopecks = overview?.balanceKopecks ?? 0;
  const placementActive = Boolean(overview?.placementActive);
  const enoughBalance = balanceKopecks >= priceKopecks;
  const canBuy = placementActive && enoughBalance && priceKopecks > 0 && !buying;

  const handleBuy = async () => {
    if (!canBuy) return;
    setError(null);
    setNotice(null);
    setBuying(true);
    try {
      const result = await api.purchaseBoost({ tier, hours });
      setOverview(result.overview);
      const until = formatMsk(result.boost.endsAt);
      setNotice(
        result.clampedToPlacement
          ? `Продвижение оплачено до ${until} МСК — обрезано по концу оплаченного размещения.`
          : `Продвижение «${TIER_META[tier].title}» на ${hours} ч активно до ${until} МСК.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось оплатить продвижение');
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
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Продвижение анкеты</h1>
        <p className="mt-1 font-body text-sm text-white/35">
          Поднимите анкету в выдаче или выведите её в блок на главной на 3, 6 или 12 часов.
        </p>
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

      {/* Гейт размещения: без активного показа буст не продаётся */}
      <section className={`rounded-2xl border p-4 sm:p-5 ${placementActive ? 'border-emerald-400/25 bg-emerald-400/[0.05]' : 'border-amber-300/20 bg-amber-300/[0.03]'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${placementActive ? 'bg-emerald-400/15 text-emerald-300' : 'bg-amber-300/10 text-amber-200'}`}>
              <CalendarClock className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-base font-semibold text-white">
                {placementActive ? 'Размещение активно' : 'Нет активного размещения'}
              </p>
              <p className="mt-0.5 font-body text-xs text-white/45">
                {placementActive && overview?.placementEndsAt
                  ? `Оплаченный показ до ${formatMsk(overview.placementEndsAt)} МСК — буст не будет работать дольше этого времени`
                  : 'Сначала оплатите размещение анкеты — продвижение доступно только при активном показе'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/model/wallet"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 font-body text-xs font-medium text-white/80 transition-colors hover:border-[#d4af37]/40 hover:text-[#d4af37]"
            >
              <Wallet className="h-3.5 w-3.5" />
              Баланс: {formatRubles(balanceKopecks)} ₽
            </Link>
            <Link
              href="/model/placement"
              className="inline-flex items-center rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 px-3 py-2 font-body text-xs font-medium text-[#d4af37] transition-colors hover:bg-[#d4af37]/15"
            >
              {placementActive ? 'Продлить показ' : 'Оплатить размещение'}
            </Link>
          </div>
        </div>
      </section>

      {/* Выбор тарифа */}
      <div className="grid gap-3 sm:grid-cols-2">
        {(Object.keys(TIER_META) as BoostTier[]).map((key) => {
          const meta = TIER_META[key];
          const Icon = meta.icon;
          const active = tier === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTier(key)}
              aria-pressed={active}
              className={`rounded-2xl border p-4 text-left transition-all sm:p-5 ${
                active
                  ? 'border-[#d4af37] bg-[#d4af37]/[0.07] shadow-[0_0_0_1px_#d4af37]'
                  : 'border-white/[0.08] bg-[#141414] hover:border-white/20'
              }`}
            >
              <div className="flex items-center gap-3">
                <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${active ? 'bg-[#d4af37]/20 text-[#d4af37]' : 'bg-white/[0.05] text-white/50'}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-base font-semibold text-white">{meta.title}</p>
                  <p className="font-body text-xs text-white/45">{meta.subtitle}</p>
                </div>
              </div>
              <ul className="mt-3 space-y-1.5">
                {meta.points.map((point) => (
                  <li key={point} className="flex items-start gap-2 font-body text-xs text-white/60">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d4af37]" />
                    {point}
                  </li>
                ))}
              </ul>
            </button>
          );
        })}
      </div>

      {/* Длительность и оплата */}
      <section className="rounded-2xl border border-[#d4af37]/20 bg-gradient-to-br from-[#1c1910] to-[#141414] p-4 sm:p-5">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-white/60">Длительность пакета</h2>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {DURATIONS.map((h) => {
            const active = hours === h;
            const p = overview?.priceGrid[tier]?.[h] ?? 0;
            return (
              <button
                key={h}
                type="button"
                onClick={() => setHours(h)}
                aria-pressed={active}
                className={`flex flex-col items-center rounded-xl border px-3 py-3 transition-all ${
                  active
                    ? 'border-[#d4af37] bg-[#d4af37]/10 text-[#d4af37] shadow-[0_0_0_1px_#d4af37]'
                    : 'border-white/[0.08] bg-white/[0.02] text-white/75 hover:border-white/25'
                }`}
              >
                <span className="font-display text-base font-bold">{h} ч</span>
                <span className="mt-0.5 font-body text-xs tabular-nums opacity-80">{formatRubles(p)} ₽</span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
          <div>
            <p className="font-body text-xs uppercase tracking-wide text-white/40">К оплате</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-white">
              {formatRubles(priceKopecks)} <span className="text-[#d4af37]">₽</span>
            </p>
            <p className="mt-1 font-body text-xs text-white/40">
              {TIER_META[tier].title} · {hours} ч
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleBuy()}
            disabled={!canBuy}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b8941f] px-6 py-3 font-body text-sm font-semibold text-black transition-all hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-50"
          >
            {buying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Оплатить с баланса
          </button>
        </div>
        {placementActive && !enoughBalance ? (
          <p className="mt-3 font-body text-xs text-amber-200/80">
            Недостаточно средств: на балансе {formatRubles(balanceKopecks)} ₽.{' '}
            <Link href="/model/wallet" className="font-semibold text-[#d4af37] underline underline-offset-4">
              Пополнить баланс
            </Link>
          </p>
        ) : null}
      </section>

      {/* Активные бусты */}
      {overview && overview.activeBoosts.length > 0 ? (
        <section className="rounded-2xl border border-white/[0.06] bg-[#141414]/80 p-4 sm:p-5">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-white/60">Активные бусты</h2>
          <ul className="mt-3 divide-y divide-white/[0.06]">
            {overview.activeBoosts.map((boost) => (
              <li key={boost.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="font-body text-sm font-medium text-white">{TIER_META[boost.tier].title}</p>
                  <p className="font-body text-xs text-white/40">Пакет на {boost.durationHours} ч · {formatRubles(boost.priceKopecks)} ₽</p>
                </div>
                <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 font-body text-xs text-emerald-200">
                  до {formatMsk(boost.endsAt)} МСК
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
