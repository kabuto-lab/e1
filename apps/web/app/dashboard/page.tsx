/**
 * Главная панель администратора: финансовая сводка (балансы, выручка, банк часов),
 * активный показ, очереди модерации и последние операции.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useAuth } from '@/components/AuthProvider';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { api, type AdminOverview } from '@/lib/api-client';
import { formatKopecksRu, formatDateTimeRu } from '@/lib/format-date';
import {
  Wallet,
  TrendingUp,
  Clock3,
  Radio,
  Shield,
  Image as ImageIcon,
  MessageSquare,
  AlertTriangle,
  Plus,
  RefreshCw,
  Loader2,
  ArrowRight,
  ListChecks,
  Crown,
} from 'lucide-react';

const TX_LABELS: Record<string, string> = {
  topup: 'Пополнение баланса',
  hour_package_purchase: 'Пакет 24 часа',
  placement_charge: 'Оплата показа',
  boost_charge: 'Продвижение (буст)',
  adjustment: 'Корректировка',
};

export default function DashboardPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.role === 'manager') router.replace('/dashboard/overview');
    if (user?.role === 'employee') router.replace('/dashboard/employee-home');
    // Модератор статей живёт только в разделе статей.
    if (user?.role === 'articles_moderator') router.replace('/dashboard/articles');
  }, [user, router]);

  const load = useCallback(async (silent = false) => {
    if (user?.role !== 'admin') {
      setLoading(false);
      return;
    }
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      setError(null);
      const overview = await api.getAdminOverview();
      setData(overview);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить сводку');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.role]);

  useEffect(() => {
    void load();
  }, [load]);

  const btn = (primary = false) =>
    `inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${primary ? t.btnPrimary : t.btnSecondary}`;

  return (
    <ProtectedRoute requiredRoles={['admin', 'manager', 'moderator', 'articles_moderator', 'employee']}>
      <div className={`flex min-h-0 flex-1 flex-col gap-5 pb-6 ${t.page}`} data-qa-admin-home>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className={`text-2xl font-bold ${L ? 'font-body font-semibold text-[#1b1712]' : 'font-display text-white'}`}>
              Панель управления
            </h1>
            <p className={`mt-1 text-sm ${t.muted}`}>
              {user?.role === 'admin'
                ? 'Финансы, банк часов, активный показ анкет и очереди модерации.'
                : 'Очереди модерации и быстрые переходы.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user?.role === 'admin' ? (
              <button type="button" onClick={() => void load(true)} disabled={refreshing} className={btn()}>
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Обновить
              </button>
            ) : null}
            <Link href="/dashboard/moderation" className={btn()}>
              <Shield className="h-4 w-4" />
              Модерация
            </Link>
            <Link href="/dashboard/dialogs" className={btn()}>
              <MessageSquare className="h-4 w-4" />
              Диалоги
            </Link>
            <Link href="/dashboard/models/create" className={btn(true)}>
              <Plus className="h-4 w-4" />
              Добавить модель
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`${t.card} rounded-xl p-5`}>
                <div className="h-4 w-28 skeleton rounded" />
                <div className="mt-4 h-8 w-36 skeleton rounded" />
                <div className="mt-3 h-3 w-full skeleton rounded" />
              </div>
            ))}
          </div>
        ) : user?.role === 'moderator' ? (
          <div className={`${t.card} rounded-xl p-5`}>
            <p className={`text-sm ${L ? 'text-[#292524]' : 'text-[#e0dcd5]'}`}>
              Финансовая сводка доступна администратору. Ваша рабочая очередь — в разделе{' '}
              <Link href="/dashboard/moderation" className={t.link}>«Модерация»</Link> и{' '}
              <Link href="/dashboard/dialogs" className={t.link}>«Диалоги»</Link>.
            </p>
          </div>
        ) : error || !data ? (
          <div className={`${t.card} rounded-xl p-5`}>
            <p className={L ? 'text-sm text-[#b32d2e]' : 'text-sm text-red-400'}>{error || 'Нет данных'}</p>
            <button type="button" onClick={() => void load()} className={`${btn()} mt-3`}>Повторить</button>
          </div>
        ) : (
          <>
            {/* KPI-карточки */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className={`${t.card} rounded-xl p-5`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium uppercase tracking-wide ${t.muted}`}>На балансах моделей</span>
                  <Wallet className={`h-4 w-4 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
                </div>
                <div className={`mt-2 text-2xl font-bold tabular-nums ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                  {formatKopecksRu(data.balances.cashTotalKopecks)} ₽
                </div>
                <div className={`mt-2 space-y-0.5 text-xs ${t.muted}`}>
                  <div>Внесено: {formatKopecksRu(data.balances.depositedTotalKopecks)} ₽ · Бонусы: {formatKopecksRu(data.balances.bonusTotalKopecks)} ₽</div>
                  <div>Израсходовано всего: {formatKopecksRu(data.balances.spentTotalKopecks)} ₽</div>
                </div>
              </div>

              <div className={`${t.card} rounded-xl p-5`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium uppercase tracking-wide ${t.muted}`}>Выручка за 30 дней</span>
                  <TrendingUp className={`h-4 w-4 ${L ? 'text-[#059669]' : 'text-emerald-400'}`} />
                </div>
                <div className={`mt-2 text-2xl font-bold tabular-nums ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                  {formatKopecksRu(data.revenue.last30dKopecks)} ₽
                </div>
                <div className={`mt-2 space-y-0.5 text-xs ${t.muted}`}>
                  <div>Сегодня: {formatKopecksRu(data.revenue.todayKopecks)} ₽ · За 7 дней: {formatKopecksRu(data.revenue.last7dKopecks)} ₽</div>
                  <div>
                    Показ {formatKopecksRu(data.revenue.placementKopecks)} · Пакеты {formatKopecksRu(data.revenue.hourPackagesKopecks)} · Бусты {formatKopecksRu(data.revenue.boostsKopecks)} ₽
                  </div>
                </div>
              </div>

              <div className={`${t.card} rounded-xl p-5`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium uppercase tracking-wide ${t.muted}`}>Банк часов</span>
                  <Clock3 className={`h-4 w-4 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
                </div>
                <div className={`mt-2 text-2xl font-bold tabular-nums ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                  {formatKopecksRu(data.balances.hourBankTotal)} <span className={`text-sm font-normal ${t.muted}`}>ч</span>
                </div>
                <div className={`mt-2 space-y-0.5 text-xs ${t.muted}`}>
                  <div>Неизрасходованные часы на всех аккаунтах.</div>
                  <div>1 ч банка = 1 ч показа · прямые пакеты 3/7/30 дней учтены в выручке.</div>
                </div>
              </div>

              <div className={`${t.card} rounded-xl p-5`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-medium uppercase tracking-wide ${t.muted}`}>В эфире сейчас</span>
                  <Radio className={`h-4 w-4 ${L ? 'text-[#059669]' : 'text-emerald-400'}`} />
                </div>
                <div className={`mt-2 text-2xl font-bold tabular-nums ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                  {data.models.liveNow} <span className={`text-sm font-normal ${t.muted}`}>/ {data.models.published} опубл.</span>
                </div>
                <div className={`mt-2 space-y-0.5 text-xs ${t.muted}`}>
                  <div>Оплачено вперёд: {data.models.paidAhead} анкет</div>
                  <div>
                    <Crown className="mr-1 inline h-3 w-3" />
                    Бусты: {data.models.homeBoosts + data.models.catalogBoosts} ({data.models.homeBoosts} на главной)
                  </div>
                </div>
              </div>
            </div>

            {/* Очереди + Последние операции */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="flex flex-col gap-4">
                <Link href="/dashboard/moderation?tab=verification" className={`${t.card} flex items-center justify-between rounded-xl p-4 transition-colors ${L ? 'hover:border-[#94700f]/40' : 'hover:border-[#d4af37]/30'}`}>
                  <div className="flex items-center gap-3">
                    <Shield className={`h-5 w-5 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
                    <div>
                      <div className={`text-sm font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>Верификации на проверке</div>
                      <div className={`text-xs ${t.muted}`}>Селфи с листом и видео с жестом</div>
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${data.models.pendingVerification > 0 ? (L ? 'bg-[#fdf3d7] text-[#94700f]' : 'bg-[#d4af37]/15 text-[#d4af37]') : (L ? 'bg-[#f6f2eb] text-[#57534e]' : 'bg-white/[0.06] text-gray-400')}`}>
                    {data.models.pendingVerification}
                  </span>
                </Link>

                <Link href="/dashboard/moderation?tab=media" className={`${t.card} flex items-center justify-between rounded-xl p-4 transition-colors ${L ? 'hover:border-[#94700f]/40' : 'hover:border-[#d4af37]/30'}`}>
                  <div className="flex items-center gap-3">
                    <ImageIcon className={`h-5 w-5 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
                    <div>
                      <div className={`text-sm font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>Медиа на проверке</div>
                      <div className={`text-xs ${t.muted}`}>Публичные фото и видео портфолио</div>
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${data.pendingMedia > 0 ? (L ? 'bg-[#fdf3d7] text-[#94700f]' : 'bg-[#d4af37]/15 text-[#d4af37]') : (L ? 'bg-[#f6f2eb] text-[#57534e]' : 'bg-white/[0.06] text-gray-400')}`}>
                    {data.pendingMedia}
                  </span>
                </Link>

                <Link href="/dashboard/dialogs" className={`${t.card} flex items-center justify-between rounded-xl p-4 transition-colors ${L ? 'hover:border-[#94700f]/40' : 'hover:border-[#d4af37]/30'}`}>
                  <div className="flex items-center gap-3">
                    <MessageSquare className={`h-5 w-5 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
                    <div>
                      <div className={`text-sm font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>Непрочитанные диалоги</div>
                      <div className={`text-xs ${t.muted}`}>Гости сайта и переписка с моделями</div>
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${data.supportUnreadThreads > 0 ? (L ? 'bg-[#fef2f2] text-[#b32d2e]' : 'bg-red-500/15 text-red-400') : (L ? 'bg-[#f6f2eb] text-[#57534e]' : 'bg-white/[0.06] text-gray-400')}`}>
                    {data.supportUnreadThreads}
                  </span>
                </Link>

                <Link href="/dashboard/models/list?placement=expired" className={`${t.card} flex items-center justify-between rounded-xl p-4 transition-colors ${L ? 'hover:border-[#94700f]/40' : 'hover:border-[#d4af37]/30'}`}>
                  <div className="flex items-center gap-3">
                    <AlertTriangle className={`h-5 w-5 ${L ? 'text-[#b32d2e]' : 'text-amber-400'}`} />
                    <div>
                      <div className={`text-sm font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>Скрыты без оплаты показа</div>
                      <div className={`text-xs ${t.muted}`}>Опубликованы, но окно показа истекло</div>
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${data.models.expiredPublished > 0 ? (L ? 'bg-[#fef2f2] text-[#b32d2e]' : 'bg-red-500/15 text-red-400') : (L ? 'bg-[#f6f2eb] text-[#57534e]' : 'bg-white/[0.06] text-gray-400')}`}>
                    {data.models.expiredPublished}
                  </span>
                </Link>
              </div>

              <div className={`${t.card} overflow-hidden rounded-xl lg:col-span-2`}>
                <div className={`flex items-center justify-between border-b px-5 py-3.5 ${L ? 'border-[#e7e5e4]' : 'border-white/[0.06]'}`}>
                  <h2 className={`text-sm font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>Последние операции</h2>
                  <Link href="/dashboard/users" className={`text-xs ${t.link}`}>Пользователи →</Link>
                </div>
                {data.recentTransactions.length === 0 ? (
                  <div className={`px-5 py-10 text-center text-sm ${t.muted}`}>Операций по балансам пока нет.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className={`border-b ${L ? 'border-[#e7e5e4] bg-[#f6f2eb] text-[#57534e]' : 'border-white/[0.06] bg-black/20 text-[#a8a29e]'}`}>
                          <th className="px-4 py-2.5 font-medium">Время (МСК)</th>
                          <th className="px-4 py-2.5 font-medium">Модель</th>
                          <th className="px-4 py-2.5 font-medium">Операция</th>
                          <th className="px-4 py-2.5 text-right font-medium">Сумма</th>
                          <th className="px-4 py-2.5 text-right font-medium">Остаток</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentTransactions.map((tx) => {
                          const isPositive = tx.amountKopecks > 0;
                          return (
                            <tr key={tx.id} className={`border-b last:border-0 ${L ? 'border-[#f0ede8]' : 'border-white/[0.04]'}`}>
                              <td className={`whitespace-nowrap px-4 py-2.5 tabular-nums ${t.muted}`}>
                                {formatDateTimeRu(tx.createdAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                              </td>
                              <td className="max-w-[180px] truncate px-4 py-2.5">
                                <div className={`font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>{tx.displayName || '—'}</div>
                                {tx.login ? <div className={t.muted}>@{tx.login}</div> : null}
                              </td>
                              <td className={`px-4 py-2.5 ${L ? 'text-[#44403c]' : 'text-gray-300'}`}>
                                {TX_LABELS[tx.type] ?? tx.description}
                                {tx.hourDelta !== 0 ? (
                                  <span className={`ml-1 ${tx.hourDelta > 0 ? (L ? 'text-[#059669]' : 'text-emerald-400') : t.muted}`}>
                                    ({tx.hourDelta > 0 ? '+' : '−'}{Math.abs(tx.hourDelta)} ч)
                                  </span>
                                ) : null}
                              </td>
                              <td className={`whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums ${
                                tx.amountKopecks === 0
                                  ? t.muted
                                  : isPositive
                                    ? (L ? 'text-[#059669]' : 'text-emerald-400')
                                    : (L ? 'text-[#1b1712]' : 'text-white')
                              }`}>
                                {tx.amountKopecks > 0 ? '+' : tx.amountKopecks < 0 ? '−' : ''}{formatKopecksRu(Math.abs(tx.amountKopecks))} ₽
                              </td>
                              <td className={`whitespace-nowrap px-4 py-2.5 text-right tabular-nums ${t.muted}`}>
                                {formatKopecksRu(tx.balanceAfterKopecks)} ₽
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {/* Анкеты, требующие внимания + быстрые ссылки */}
            {data.attention.length > 0 ? (
              <div className={`${t.card} rounded-xl p-5`}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className={`text-sm font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>Анкеты, требующие внимания</h2>
                  <Link href="/dashboard/models/list" className={`text-xs ${t.link}`}>Все модели →</Link>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
                  {data.attention.map((m) => (
                    <Link
                      key={m.id}
                      href={m.reason === 'verification' ? `/dashboard/moderation?tab=verification` : `/dashboard/models/${m.id}/view`}
                      className={`flex items-center gap-3 rounded-lg border p-2.5 transition-colors ${L ? 'border-[#e7e5e4] bg-[#fcfcfc] hover:border-[#94700f]/40' : 'border-white/[0.06] bg-black/20 hover:border-[#d4af37]/30'}`}
                    >
                      <div className={`relative h-12 w-10 shrink-0 overflow-hidden rounded ${L ? 'bg-[#f6f2eb]' : 'bg-[#1a1a1a]'}`}>
                        {m.mainPhotoUrl ? (
                          <Image unoptimized src={m.mainPhotoUrl} alt={m.displayName} fill className="object-cover" sizes="40px" />
                        ) : null}
                      </div>
                      <div className="min-w-0">
                        <div className={`truncate text-xs font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>{m.displayName}</div>
                        <div className={`mt-0.5 text-[11px] ${m.reason === 'expired' ? (L ? 'text-[#b32d2e]' : 'text-red-400') : (L ? 'text-[#94700f]' : 'text-[#d4af37]')}`}>
                          {m.reason === 'expired' ? 'Нет активного показа' : 'Ожидает верификации'}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}

        {user?.role === 'admin' ? (
          <div className={`${t.card} flex flex-wrap items-center gap-2 rounded-xl p-4`}>
            <ListChecks className={`h-4 w-4 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
            <span className={`mr-2 text-xs ${t.muted}`}>Шаблоны программ и допуслуг:</span>
            <Link href="/dashboard/programs" className={btn()}>
              Открыть справочник <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            {refreshing ? <Loader2 className={`ml-auto h-4 w-4 animate-spin ${t.muted}`} /> : null}
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
