'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { apiUrl } from '@/lib/api-url';
import { authFetch } from '@/lib/api-client';
import { Users, MessageSquare, ArrowRight } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';

export default function EmployeeHomePage() {
  return (
    <ProtectedRoute requiredRoles={['employee']} redirectOnRoleMismatch="/dashboard">
      <EmployeeHomeContent />
    </ProtectedRoute>
  );
}

function EmployeeHomeContent() {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [profile, setProfile] = useState<{ fullName: string | null; login: string | null } | null>(null);
  const [modelsCount, setModelsCount] = useState<number>(0);

  useEffect(() => {
    const load = () => {
      authFetch(apiUrl('/auth/me'))
        .then((r) => r.json())
        .then(setProfile)
        .catch(() => null);

      authFetch(apiUrl('/models/my'))
        .then((r) => {
          const total = r.headers.get('X-Total-Count');
          if (total != null) return setModelsCount(parseInt(total, 10));
          return r.json().then((data: unknown[]) => setModelsCount(Array.isArray(data) ? data.length : 0));
        })
        .catch(() => null);
    };

    load();
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const displayName = profile?.fullName ?? profile?.login ?? 'Сотрудник';
  const initials = displayName.split(' ').slice(0, 2).map((w: string) => w[0]).join('').toUpperCase() || '?';

  return (
    <div className="space-y-6">
      {/* ── Hero ── */}
      <div className={`relative overflow-hidden rounded-2xl border p-6 ${L ? 'border-[rgba(28,22,14,0.1)] bg-white' : 'border-white/[0.06] bg-[#141414]'}`}>
        <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#d4af37]/[0.05] blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 left-1/2 h-px w-3/4 -translate-x-1/2 bg-gradient-to-r from-transparent via-[#d4af37]/10 to-transparent" />

        <div className="relative flex flex-wrap items-start gap-5">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#d4af37]/25 to-[#d4af37]/[0.08] ring-1 ring-[#d4af37]/20">
            <span className="font-display text-xl font-bold text-[#d4af37]">{initials}</span>
          </div>

          <div className="min-w-0 flex-1">
            <h1 className={t.h2}>{displayName}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-2.5 py-1 font-body text-xs font-medium ${L ? 'border-[rgba(28,22,14,0.12)] bg-[#f6f2eb] text-[#44403c]' : 'border-white/[0.08] bg-white/[0.03] text-white/65'}`}>
                Сотрудник
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Stats ── */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={`flex flex-col gap-3 rounded-2xl border px-5 py-4 ${L ? 'border-[rgba(28,22,14,0.1)] bg-white' : 'border-white/[0.06] bg-[#141414]'}`}>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#d4af37]/10">
              <Users className="h-3.5 w-3.5 text-[#d4af37]" />
            </div>
            <span className={`font-body text-xs ${t.muted}`}>Моделей команды</span>
          </div>
          <p className={`font-display text-3xl font-bold ${L ? 'text-[#1b1712]' : 'text-white'}`}>{modelsCount}</p>
        </div>
      </div>

      {/* ── Quick actions ── */}
      <div className={`rounded-2xl border p-5 ${L ? 'border-[rgba(28,22,14,0.1)] bg-white' : 'border-white/[0.06] bg-[#141414]'}`}>
        <h2 className={`mb-4 font-display text-[10px] font-bold uppercase tracking-widest ${t.muted}`}>Действия</h2>
        <div className="space-y-2">
          <Link
            href="/dashboard/models"
            className={`group flex items-center justify-between rounded-xl border px-4 py-3 transition-colors hover:border-[#d4af37]/40 hover:bg-[#d4af37]/[0.04] ${L ? 'border-[rgba(28,22,14,0.1)]' : 'border-white/[0.06]'}`}
          >
            <div className="flex items-center gap-3">
              <div className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors group-hover:border-[#d4af37]/30 group-hover:bg-[#d4af37]/10 ${L ? 'border-[rgba(28,22,14,0.1)] bg-[#faf8f4]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
                <Users className={`h-3.5 w-3.5 group-hover:text-[#d4af37] ${L ? 'text-[#57534e]' : 'text-white/60'}`} />
              </div>
              <span className={`font-body text-sm group-hover:text-[#d4af37] ${L ? 'text-[#292524]' : 'text-white/60 group-hover:text-white/90'}`}>Модели</span>
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-[#a8a29e] transition-colors group-hover:text-[#d4af37]" />
          </Link>

          <Link
            href="/dashboard/dialogs"
            className={`group flex items-center justify-between rounded-xl border px-4 py-3 transition-colors hover:border-[#d4af37]/40 hover:bg-[#d4af37]/[0.04] ${L ? 'border-[rgba(28,22,14,0.1)]' : 'border-white/[0.06]'}`}
          >
            <div className="flex items-center gap-3">
              <div className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors group-hover:border-[#d4af37]/30 group-hover:bg-[#d4af37]/10 ${L ? 'border-[rgba(28,22,14,0.1)] bg-[#faf8f4]' : 'border-white/[0.06] bg-white/[0.02]'}`}>
                <MessageSquare className={`h-3.5 w-3.5 group-hover:text-[#d4af37] ${L ? 'text-[#57534e]' : 'text-white/60'}`} />
              </div>
              <span className={`font-body text-sm group-hover:text-[#d4af37] ${L ? 'text-[#292524]' : 'text-white/60 group-hover:text-white/90'}`}>Диалоги</span>
            </div>
            <ArrowRight className="h-3.5 w-3.5 text-[#a8a29e] transition-colors group-hover:text-[#d4af37]" />
          </Link>
        </div>
      </div>
    </div>
  );
}
