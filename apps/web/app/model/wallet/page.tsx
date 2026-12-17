'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownLeft,
  CheckCircle2,
  Clock3,
  Gift,
  Loader2,
  Megaphone,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { api, type ModelWallet, type WalletTransactionItem } from '@/lib/api-client';
import { formatDateTimeRu, formatMoneyRu } from '@/lib/format-date';
import { walletPaymentStatus } from '@/lib/wallet-payment-status';

function formatRubles(kopecks: number): string {
  return formatMoneyRu(kopecks / 100);
}

function formatDate(value: string): string {
  return formatDateTimeRu(value, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const TX_ICON: Record<WalletTransactionItem['type'], typeof Gift> = {
  topup: ArrowDownLeft,
  bonus: Gift,
  placement_charge: Clock3,
  hour_package_purchase: Clock3,
  hour_allocation: Clock3,
  boost_charge: Megaphone,
  adjustment: Sparkles,
};

export default function ModelWalletPage() {
  const [wallet, setWallet] = useState<ModelWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const [paying, setPaying] = useState(false);
  const [simulatingId, setSimulatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeKind, setNoticeKind] = useState<'info' | 'success'>('info');

  const load = useCallback(async () => {
    try {
      const data = await api.getMyWallet();
      setWallet(data);
      setSelected((prev) => prev ?? data.bonusGrid[0]?.amountKopecks ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить баланс');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    const payment = params.get('payment');
    if (payment === 'success') {
      setNotice('Проверяем оплату. Баланс обновится после подтверждения банка.');
      const topupId = params.get('topup');
      let stopped = false;
      let resolved = false;
      const timer = window.setInterval(async () => {
        try {
          const data = await api.getMyWallet();
          if (stopped) return;
          setWallet(data);
          const status = walletPaymentStatus(topupId, data.recentTopups);
          if (status !== 'waiting') {
            resolved = true;
            window.clearInterval(timer);
            setNoticeKind(status === 'confirmed' ? 'success' : 'info');
            setNotice(status === 'confirmed'
              ? 'Баланс пополнен. Зачисление подтверждено банком.'
              : status === 'refund_review'
                ? 'Возврат проверяется. Поддержка поможет уточнить статус.'
                : status === 'refunded'
                  ? 'Пополнение возвращено.'
                  : 'Оплата не подтверждена. Проверьте историю пополнений.');
          }
        } catch { /* повторим на следующем тике */ }
      }, 4000);
      const stopTimer = window.setTimeout(() => {
        window.clearInterval(timer);
        if (!stopped && !resolved) setNotice('Банк ещё не подтвердил зачисление. Обновите страницу позже или напишите в поддержку.');
      }, 60_000);
      return () => {
        stopped = true;
        window.clearInterval(timer);
        window.clearTimeout(stopTimer);
      };
    } else if (payment === 'fail') {
      setNotice('Оплата не подтверждена. Проверьте историю пополнений перед повторной оплатой.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const handleTopup = async () => {
    if (!selected || paying || wallet?.refundReviewPending) return;
    setError(null);
    setNotice(null);
    setNoticeKind('info');
    setPaying(true);
    try {
      const result = await api.createWalletTopup(selected);
      if (result.paymentUrl) {
        window.location.href = result.paymentUrl;
        return;
      }
      if (result.simulationAvailable) {
        setNotice('T-Bank не настроен в dev-режиме — заявка создана, можно эмулировать оплату.');
        await load();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось создать платёж');
    } finally {
      setPaying(false);
    }
  };

  const handleSimulate = async (topupId: string) => {
    setError(null);
    setSimulatingId(topupId);
    try {
      const updated = await api.simulateWalletTopup(topupId);
      setWallet(updated);
      setNoticeKind('success');
      setNotice('Оплата эмулирована: сумма и бонус зачислены на баланс.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось эмулировать оплату');
    } finally {
      setSimulatingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center mc-text-muted">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  const pendingTopups = wallet?.recentTopups.filter((t) => t.status === 'pending') ?? [];
  const selectedPreset = wallet?.bonusGrid.find((p) => p.amountKopecks === selected);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold mc-text">Баланс</h1>
          <p className="mt-1 font-body text-sm mc-text-faint">
            С баланса оплачивается продвижение анкет (бусты). Размещение оплачивается отдельными пакетами напрямую через Т-Банк.
          </p>
        </div>
        <Link
          href="/model/placement"
          className="rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 px-3 py-2 font-body text-xs font-semibold mc-gold transition-colors hover:bg-[#d4af37]/20"
        >
          Оплатить размещение →
        </Link>
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          <p className="flex-1 font-body text-sm mc-err">{error}</p>
        </div>
      ) : null}

      {notice ? (
        <div role="status" className={`flex items-start gap-2 rounded-xl border px-4 py-3 ${noticeKind === 'success' ? 'mc-ok-badge' : 'mc-border'}`}>
          {noticeKind === 'success'
            ? <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 mc-ok" />
            : <Clock3 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 mc-gold" />}
          <p className={`flex-1 font-body text-sm ${noticeKind === 'success' ? 'mc-ok' : 'mc-text'}`}>{notice}</p>
        </div>
      ) : null}

      {wallet?.refundReviewPending ? (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-3">
          <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 mc-warn" />
          <p className="font-body text-sm mc-text">
            Проверяем частичный возврат. Пополнение и списания с баланса временно приостановлены.{' '}
            <Link href="/model/messages" className="mc-gold underline underline-offset-4">Написать в поддержку</Link>
          </p>
        </div>
      ) : null}

      {/* Текущий остаток */}
      <section className="rounded-2xl border border-[#d4af37]/20 mc-hero p-5 sm:p-6">
        <div className="flex items-center gap-2 font-body text-xs uppercase tracking-wide mc-text-muted">
          <Wallet className="h-4 w-4 mc-gold" />
          Текущий баланс
        </div>
        <p data-qa-wallet-balance={wallet?.balanceKopecks ?? 0} className="mt-2 font-display text-4xl font-bold tabular-nums mc-text">
          {formatRubles(wallet?.balanceKopecks ?? 0)} <span className="mc-gold">₽</span>
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d4af37]/15 bg-black/5 px-4 py-3 dark:bg-white/[0.03]">
          <div className="flex items-center gap-2.5">
            <Clock3 className="h-4 w-4 mc-gold" />
            <div>
              <p className="font-body text-xs uppercase tracking-wide mc-text-muted">Банк часов</p>
              <p data-qa-wallet-hours={wallet?.hourBalance ?? 0} className="font-display text-xl font-bold tabular-nums mc-text">
                {wallet?.hourBalance ?? 0} <span className="text-sm font-normal mc-text-muted">ч</span>
              </p>
            </div>
          </div>
          <Link href="/model/placement" className="font-body text-xs font-semibold mc-gold underline underline-offset-4">
            Распределить часы →
          </Link>
        </div>
        {wallet && wallet.balanceKopecks < 30000 ? (
          <p className="mt-2 font-body text-xs mc-warn">
            Для покупки бустов продвижения на балансе должно быть не меньше 300 ₽.
          </p>
        ) : null}
      </section>

      {/* Пополнение */}
      <section className="rounded-2xl mc-card p-4 sm:p-5">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">
          Пополнить баланс
        </h2>
        <p className="mt-1 font-body text-xs mc-text-faint">
          Чем больше сумма пополнения, тем больше бонус от My Muse.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {wallet?.bonusGrid.map((preset) => {
            const active = selected === preset.amountKopecks;
            return (
              <button
                key={preset.amountKopecks}
                type="button"
                onClick={() => setSelected(preset.amountKopecks)}
                className={`flex flex-col items-start rounded-xl border p-3 text-left transition-all ${
                  active
                    ? 'border-[#d4af37] bg-[#d4af37]/10 shadow-[0_0_0_1px_#d4af37]'
                    : 'mc-border mc-pill hover:mc-border-strong'
                }`}
              >
                <span className={`font-display text-lg font-bold tabular-nums ${active ? 'mc-gold' : 'mc-text'}`}>
                  {formatRubles(preset.amountKopecks)} ₽
                </span>
                <span className="mt-0.5 inline-flex items-center gap-1 font-body text-xs font-medium mc-ok">
                  <Gift className="h-3 w-3" />
                  +{formatRubles(preset.bonusKopecks)} ₽ бонус
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void handleTopup()}
          disabled={!selected || paying || wallet?.refundReviewPending}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b8941f] px-4 py-3 font-body text-sm font-semibold text-black transition-all hover:shadow-lg disabled:opacity-50 sm:w-auto sm:px-8"
        >
          {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {selectedPreset
            ? `Пополнить на ${formatRubles(selectedPreset.amountKopecks)} ₽ (+${formatRubles(selectedPreset.bonusKopecks)} ₽)`
            : 'Выберите сумму'}
        </button>
      </section>

      {/* Ожидающие оплаты заявки (dev-эмуляция или повторный переход в банк) */}
      {pendingTopups.length > 0 ? (
        <section className="space-y-2.5 rounded-2xl border border-amber-300/15 bg-amber-300/[0.03] p-4 sm:p-5">
          <h2 className="font-display text-sm font-semibold mc-warn">Ожидают оплаты</h2>
          {pendingTopups.map((topup) => (
            <div
              key={topup.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border mc-border mc-surface p-3"
            >
              <div>
                <p className="font-body text-sm font-medium mc-text">
                  {formatRubles(topup.amountKopecks)} ₽ <span className="mc-ok">+{formatRubles(topup.bonusKopecks)} ₽</span>
                </p>
                <p className="font-body text-[11px] mc-text-faint">{formatDate(topup.createdAt)} · {topup.orderId}</p>
              </div>
              <div className="flex gap-2">
                {topup.paymentUrl ? (
                  <a
                    href={topup.paymentUrl}
                    className="rounded-lg border mc-border px-3 py-2 font-body text-xs font-medium mc-text-2 hover:mc-border-strong"
                  >
                    Оплатить
                  </a>
                ) : null}
                {wallet?.simulationEnabled ? (
                  <button
                    type="button"
                    onClick={() => void handleSimulate(topup.id)}
                    disabled={simulatingId === topup.id}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#d4af37] px-3 py-2 font-body text-xs font-semibold text-black hover:bg-[#c49a2b] disabled:opacity-50"
                  >
                    {simulatingId === topup.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    Эмулировать оплату (dev)
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {/* История операций */}
      <section className="rounded-2xl mc-card p-4 sm:p-5">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wide mc-text-muted">
          История операций
        </h2>
        {!wallet?.transactions.length ? (
          <p className="mt-4 font-body text-sm mc-text-faint">Операций пока нет.</p>
        ) : (
          <ul className="mt-3 divide-y mc-divide">
            {wallet.transactions.map((tx) => {
              const Icon = TX_ICON[tx.type] ?? Sparkles;
              const isHourOnly = tx.type === 'hour_allocation';
              const positive = isHourOnly ? (tx.hourDelta ?? 0) >= 0 : tx.amountKopecks >= 0;
              return (
                <li key={tx.id} className="flex items-center gap-3 py-3">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${positive ? 'bg-emerald-400/10 mc-ok' : 'mc-pill mc-text-muted'}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-body text-sm mc-text-2">{tx.description}</p>
                    <p className="font-body text-[11px] mc-text-faint">
                      {formatDate(tx.createdAt)} · остаток {formatRubles(tx.balanceAfterKopecks)} ₽
                    </p>
                  </div>
                  <span className={`shrink-0 font-body text-sm font-semibold tabular-nums ${positive ? 'mc-ok' : 'mc-text-2'}`}>
                    {tx.hourDelta ? (
                      <>
                        {tx.hourDelta > 0 ? '+' : '−'}{Math.abs(tx.hourDelta)} ч
                        {tx.amountKopecks !== 0 ? <span className="ml-1.5 font-normal mc-text-muted">({tx.amountKopecks > 0 ? '+' : '−'}{formatRubles(Math.abs(tx.amountKopecks))} ₽)</span> : null}
                      </>
                    ) : (
                      <>{tx.amountKopecks >= 0 ? '+' : '−'}{formatRubles(Math.abs(tx.amountKopecks))} ₽</>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
