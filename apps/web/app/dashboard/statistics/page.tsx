'use client';

/**
 * Статистика менеджера: агрегат по всем привязанным моделям + разбивка по каждой анкете.
 * Данные — GET /models/me/manager-stats (см. ModelStatsService.getStatsForManager на бэкенде).
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, Eye, Heart, MessageCircle, Users, ArrowUpRight } from 'lucide-react';
import { api } from '@/lib/api-client';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { StatCard } from '@/components/StatCard';
import { ManagerStats, ManagerModelStat } from '@/types/model';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import type { DashboardTone } from '@/lib/dashboard-tone';

const CHANNEL_LABEL: Record<'click' | 'telegram' | 'platform', string> = {
  click: 'Открыли форму связи',
  telegram: 'Telegram',
  platform: 'Сообщение на платформе',
};

function SectionCard({ title, icon, children, L }: { title: string; icon: React.ReactNode; children: React.ReactNode; L: boolean }) {
  return (
    <section className={`space-y-4 rounded-2xl border p-4 sm:p-6 ${L ? 'border-[rgba(28,22,14,0.1)] bg-white' : 'border-white/[0.06] bg-[#141414]'}`}>
      <div className="flex items-center gap-2">
        <span className={L ? 'text-[#94700f]' : 'text-[#d4af37]/80'}>{icon}</span>
        <h2 className={`font-display text-xs font-bold uppercase tracking-widest ${L ? 'text-[#44403c]' : 'text-white/60'}`}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

function ContactBars({ byChannel, L }: { byChannel: ManagerStats['totals']['contacts']['byChannel']; L: boolean }) {
  const max = Math.max(1, byChannel.click, byChannel.telegram, byChannel.platform);
  const rows: Array<keyof typeof CHANNEL_LABEL> = ['click', 'telegram', 'platform'];

  return (
    <div className="space-y-2.5">
      {rows.map((key) => {
        const value = byChannel[key];
        const pct = Math.round((value / max) * 100);
        return (
          <div key={key} className="flex items-center gap-2 sm:gap-3">
            <span className={`w-20 shrink-0 truncate font-body text-xs sm:w-[168px] ${L ? 'text-[#57534e]' : 'text-white/50'}`} title={CHANNEL_LABEL[key]}>
              {CHANNEL_LABEL[key]}
            </span>
            <div className={`h-2 flex-1 overflow-hidden rounded-full ${L ? 'bg-[rgba(28,22,14,0.08)]' : 'bg-white/[0.05]'}`}>
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#d4af37]/40 to-[#d4af37]"
                style={{ width: `${value > 0 ? Math.max(pct, 4) : 0}%` }}
              />
            </div>
            <span className={`w-8 shrink-0 text-right font-body text-xs font-semibold ${L ? 'text-[#1b1712]' : 'text-white/80'}`}>{value}</span>
          </div>
        );
      })}
    </div>
  );
}

function MiniStat({ label, value, accent, L }: { label: string; value: number; accent?: boolean; L: boolean }) {
  return (
    <div className={`rounded-xl border px-3 py-2.5 ${L ? 'border-[rgba(28,22,14,0.09)] bg-[#faf8f4]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
      <p className={`font-body text-[10px] uppercase tracking-wide ${L ? 'text-[#57534e]' : 'text-white/60'}`}>{label}</p>
      <p className={`mt-0.5 font-display text-lg font-bold ${accent ? (L ? 'text-[#94700f]' : 'text-[#d4af37]') : (L ? 'text-[#1b1712]' : 'text-white')}`}>{value}</p>
    </div>
  );
}

function ModelStatCard({ model, L }: { model: ManagerModelStat; L: boolean }) {
  return (
    <div className={`overflow-hidden rounded-2xl border transition-colors hover:border-[#d4af37]/40 ${L ? 'border-[rgba(28,22,14,0.1)] bg-white' : 'border-white/[0.06] bg-[#141414]'}`}>
      <Link
        href={`/dashboard/models/${model.id}/edit`}
        className={`flex items-center gap-3 border-b px-5 py-3.5 transition-colors hover:bg-[#d4af37]/[0.04] ${L ? 'border-[rgba(28,22,14,0.08)]' : 'border-white/[0.06]'}`}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/[0.06] bg-white/[0.02]">
          {model.mainPhotoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={model.mainPhotoUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <Users className="h-4 w-4 text-white/20" />
          )}
        </div>
        <p className={`min-w-0 flex-1 truncate font-display text-base font-semibold ${L ? 'text-[#1b1712]' : 'text-white/90'}`}>{model.displayName}</p>
        <ArrowUpRight className="h-4 w-4 shrink-0 text-[#a8a29e]" />
      </Link>

      <div className="p-4">
        <div className="grid grid-cols-3 gap-2.5">
          <MiniStat label="Просмотры (30д)" value={model.views.last30Days} accent L={L} />
          <MiniStat label="В избранном" value={model.favorites.current} L={L} />
          <MiniStat label="Обращения (30д)" value={model.contacts.total30Days} L={L} />
        </div>
      </div>
    </div>
  );
}

function ManagerStatisticsContent() {
  const { isWpAdmin: L } = useDashboardTheme();
  const t: DashboardTone = dashboardTone(L);
  const [stats, setStats] = useState<ManagerStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await api.getManagerStats();
      setStats(s);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить статистику');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className={t.h1}>Статистика</h1>
        <p className={`mt-1 font-body text-sm ${t.muted}`}>
          Просмотры, избранное и обращения по всем вашим анкетам.
        </p>
      </div>

      {loading && (
        <div className="flex items-center gap-2 font-body text-sm text-white/60">
          <Loader2 className="h-4 w-4 animate-spin" />
          Загрузка…
        </div>
      )}

      {!loading && error && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 font-body text-sm text-red-300">
          {error}
        </div>
      )}

      {!loading && !error && stats && stats.modelsCount === 0 && (
        <div className={`rounded-xl border px-4 py-6 text-center font-body text-sm ${L ? 'border-[rgba(28,22,14,0.1)] bg-white text-[#57534e]' : 'border-white/[0.06] bg-[#141414] text-white/60'}`}>
          К вам ещё не привязано ни одной анкеты — статистика появится после добавления моделей.
        </div>
      )}

      {!loading && !error && stats && stats.modelsCount > 0 && (
        <div className="space-y-8">
          <div className="space-y-4">
            <h2 className={`font-display text-xs font-bold uppercase tracking-widest ${t.muted}`}>
              Портфель — все анкеты вместе
            </h2>

            <div className="space-y-4">
              <SectionCard title="Просмотры" icon={<Eye className="h-4 w-4" />} L={L}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <StatCard label="Всего" value={String(stats.totals.views.total)} suffix="" light={L} />
                  <StatCard label="За 7 дней" value={String(stats.totals.views.last7Days)} suffix="" light={L} />
                  <StatCard label="За 30 дней" value={String(stats.totals.views.last30Days)} suffix="" accent light={L} />
                </div>
              </SectionCard>

              <SectionCard title="Избранное" icon={<Heart className="h-4 w-4" />} L={L}>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <StatCard label="Сейчас" value={String(stats.totals.favorites.current)} suffix="" accent light={L} />
                  <StatCard label="+7 дней" value={String(stats.totals.favorites.added7Days)} suffix="" light={L} />
                  <StatCard label="+30 дней" value={String(stats.totals.favorites.added30Days)} suffix="" light={L} />
                </div>
              </SectionCard>

              <SectionCard title="Обращения" icon={<MessageCircle className="h-4 w-4" />} L={L}>
                <div className="grid grid-cols-2 gap-3">
                  <StatCard label="За 7 дней" value={String(stats.totals.contacts.total7Days)} suffix="" light={L} />
                  <StatCard label="За 30 дней" value={String(stats.totals.contacts.total30Days)} suffix="" accent light={L} />
                </div>
                <ContactBars byChannel={stats.totals.contacts.byChannel} L={L} />
              </SectionCard>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className={`flex items-center gap-2 font-display text-xs font-bold uppercase tracking-widest ${t.muted}`}>
              <Users className="h-3.5 w-3.5 text-[#d4af37]/80" />
              По анкетам ({stats.modelsCount})
            </h2>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {stats.models.map((model) => (
                <ModelStatCard key={model.id} model={model} L={L} />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ManagerStatisticsPage() {
  return (
    <ProtectedRoute requiredRoles={['manager']} redirectOnRoleMismatch="/dashboard">
      <ManagerStatisticsContent />
    </ProtectedRoute>
  );
}
