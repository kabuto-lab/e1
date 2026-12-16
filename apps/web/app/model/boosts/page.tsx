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
import { formatMoneyRu } from '@/lib/format-date';
import { TariffSpoiler } from '@/components/model/TariffSpoiler';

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
    points: ['Всё из тарифа «Частные массажистки»', 'Показ в блоке «Топ анкеты» на главной'],
    icon: Crown,
  },
};

function formatRubles(kopecks: number): string {
  return formatMoneyRu(kopecks / 100);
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
  const remainingPlacementHours = overview?.placementEndsAt
    ? Math.max(0, Math.floor((new Date(overview.placementEndsAt).getTime() - Date.now()) / 3_600_000))
    : 0;
  const exceedsPlacement = placementActive && hours > remainingPlacementHours;
  const enoughBalance = balanceKopecks >= priceKopecks;
  const activeSameTier = overview?.activeBoosts.find((b) => b.tier === tier);
  const activeHome = overview?.activeBoosts.find((b) => b.tier === 'home');
  const blockedReason = activeSameTier
    ? `Тариф уже активен до ${formatMsk(activeSameTier.endsAt)} МСК — дождитесь окончания текущего пакета.`
    : tier === 'catalog' && activeHome
      ? 'Приоритет в каталоге уже входит в активный тариф «Главная + частные».'
      : null;
  const canBuy = placementActive && !exceedsPlacement && !blockedReason && enoughBalance && priceKopecks > 0 && !buying;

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
      <div className="flex min-h-[50vh] items-center justify-center mc-text-muted">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold mc-text">Продвижение анкеты</h1>
        <p className="mt-1 font-body text-sm mc-text-faint">
          Поднимите анкету в выдаче или выведите её в блок на главной на 3, 6 или 12 часов.
        </p>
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

      {/* Гейт размещения: без активного показа буст не продаётся */}
      <section className={`rounded-2xl border p-4 sm:p-5 ${placementActive ? 'border-emerald-400/25 bg-emerald-400/[0.05]' : 'border-amber-300/20 bg-amber-300/[0.03]'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${placementActive ? 'bg-emerald-400/15 mc-ok' : 'bg-amber-300/10 mc-warn'}`}>
              <CalendarClock className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-base font-semibold mc-text">
                {placementActive ? 'Размещение активно' : 'Нет активного размещения'}
              </p>
              <p className="mt-0.5 font-body text-xs mc-text-muted">
                {overview?.permanentPlacement
                  ? 'Размещение без ограничения срока (от администрации) — длительность буста не ограничена'
                  : placementActive && overview?.placementEndsAt
                    ? `Оплаченный показ до ${formatMsk(overview.placementEndsAt)} МСК — буст не будет работать дольше этого времени`
                    : 'Сначала оплатите размещение анкеты — продвижение доступно только при активном показе'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/model/wallet"
              className="inline-flex items-center gap-1.5 rounded-lg border mc-border px-3 py-2 font-body text-xs font-medium mc-text-2 transition-colors mc-hover-gold mc-hover-gold-text"
            >
              <Wallet className="h-3.5 w-3.5" />
              Баланс: {formatRubles(balanceKopecks)} ₽
            </Link>
            <Link
              href="/model/placement"
              className="inline-flex items-center rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 px-3 py-2 font-body text-xs font-medium mc-gold transition-colors hover:bg-[#d4af37]/15"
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
                  : 'mc-border mc-surface hover:mc-border-strong'
              }`}
            >
              <div className="flex items-center gap-3">
                <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${active ? 'bg-[#d4af37]/20 mc-gold' : 'mc-pill mc-text-muted'}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-display text-base font-semibold mc-text">{meta.title}</p>
                  <p className="font-body text-xs mc-text-muted">{meta.subtitle}</p>
                </div>
              </div>
              <ul className="mt-3 space-y-1.5">
                {meta.points.map((point) => (
                  <li key={point} className="flex items-start gap-2 font-body text-xs mc-text-muted">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 mc-gold" />
                    {point}
                  </li>
                ))}
              </ul>
            </button>
          );
        })}
      </div>

      <TariffSpoiler title="Тарифы продвижения и как работают бусты">
        <p>
          <span className="font-semibold mc-text-2">«Частные массажистки»</span> — 3 ч за 300 ₽, 6 ч за 440 ₽, 12 ч за 770 ₽.
          Анкета поднимается выше обычных в дефолтной выдаче каталога и получает бейдж «Топ».
        </p>
        <p>
          <span className="font-semibold mc-text-2">«Главная + частные»</span> — 3 ч за 600 ₽, 6 ч за 880 ₽, 12 ч за 1 300 ₽.
          Включает всё из тарифа «Частные» плюс показ в блоке «Топ анкеты» на главной странице вашего города.
        </p>
        <p>
          <span className="font-semibold mc-text-2">Очередь в «Топ анкеты»:</span> показываются все продвигаемые анкеты города (до 24).
          Порядок честный — кто раньше оплатил буст, тот и выше.
        </p>
        <p>
          <span className="font-semibold mc-text-2">Привязка к размещению:</span> буст работает только при активном показе и не длится дольше оплаченного окна.
          Пока один и тот же тариф активен, повторно его купить нельзя — деньги не списываются дважды.
        </p>
      </TariffSpoiler>

      {/* Длительность и оплата */}
      <section className="rounded-2xl border border-[#d4af37]/20 mc-hero p-4 sm:p-5">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">Длительность пакета</h2>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {DURATIONS.map((h) => {
            const active = hours === h;
            const p = overview?.priceGrid[tier]?.[h] ?? 0;
            const tooLong = placementActive && h > remainingPlacementHours;
            return (
              <button
                key={h}
                type="button"
                onClick={() => setHours(h)}
                disabled={tooLong}
                aria-pressed={active}
                title={tooLong ? 'Сначала продлите размещение на весь срок пакета' : undefined}
                className={`flex flex-col items-center rounded-xl border px-3 py-3 transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? 'border-[#d4af37] bg-[#d4af37]/10 mc-gold shadow-[0_0_0_1px_#d4af37]'
                    : 'mc-border mc-pill mc-text-2 hover:mc-border-strong'
                }`}
              >
                <span className="font-display text-base font-bold">{h} ч</span>
                <span className="mt-0.5 font-body text-xs tabular-nums opacity-80">{formatRubles(p)} ₽</span>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t mc-border pt-4">
          <div>
            <p className="font-body text-xs uppercase tracking-wide mc-text-muted">К оплате</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums mc-text">
              {formatRubles(priceKopecks)} <span className="mc-gold">₽</span>
            </p>
            <p className="mt-1 font-body text-xs mc-text-muted">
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
        {blockedReason ? (
          <p className="mt-3 font-body text-xs mc-warn">{blockedReason}</p>
        ) : null}
        {exceedsPlacement ? (
          <p className="mt-3 font-body text-xs mc-warn">
            Пакет на {hours} ч длиннее оплаченного показа (осталось ~{remainingPlacementHours} ч).{' '}
            <Link href="/model/placement" className="font-semibold mc-gold underline underline-offset-4">
              Продлите размещение
            </Link>{' '}
            или выберите пакет покороче.
          </p>
        ) : null}
        {placementActive && !enoughBalance ? (
          <p className="mt-3 font-body text-xs mc-warn">
            Недостаточно средств: на балансе {formatRubles(balanceKopecks)} ₽.{' '}
            <Link href="/model/wallet" className="font-semibold mc-gold underline underline-offset-4">
              Пополнить баланс
            </Link>
          </p>
        ) : null}
      </section>

      {/* Активные бусты */}
      {overview && overview.activeBoosts.length > 0 ? (
        <section className="rounded-2xl mc-card p-4 sm:p-5">
          <h2 className="font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">Активные бусты</h2>
          <ul className="mt-3 divide-y mc-divide">
            {overview.activeBoosts.map((boost) => (
              <li key={boost.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="font-body text-sm font-medium mc-text">{TIER_META[boost.tier].title}</p>
                  <p className="font-body text-xs mc-text-muted">Пакет на {boost.durationHours} ч · {formatRubles(boost.priceKopecks)} ₽</p>
                </div>
                <span className="rounded-full border mc-ok-badge px-2.5 py-1 font-body text-xs mc-ok">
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
