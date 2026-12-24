'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Check, X, UserCheck, Phone, Send, Building2, RefreshCw, ChevronDown, ChevronUp, UserPlus, Loader2 } from 'lucide-react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { ModerationQueueBoard, type ModerationTab } from '@/components/ModerationQueueBoard';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { useAuth } from '@/components/AuthProvider';
import { api } from '@/lib/api-client';
import { formatDateRu, formatDateTimeRu } from '@/lib/format-date';

interface ManagerApplication {
  id: string;
  email: string;
  status: string;
  createdAt: string;
  profile: {
    fullName: string;
    companyName: string | null;
    phone: string;
    telegramContact: string | null;
    profileCreatedAt: string;
  } | null;
}

function ManagerApplicationsSection({ L, t }: { L: boolean; t: ReturnType<typeof dashboardTone> }) {
  const [managers, setManagers] = useState<ManagerApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const startedAt = Date.now();
    try {
      const data = await api.getManagerApplications();
      const pendingList = Array.isArray(data)
        ? (data as ManagerApplication[]).filter(m => m.status === 'pending_verification')
        : [];
      setManagers(pendingList);
      // Если заявок нет, блок не занимает место над очередью верификации.
      setCollapsed(pendingList.length === 0);
    } catch {
      setManagers([]);
    } finally {
      const elapsed = Date.now() - startedAt;
      if (elapsed < 400) await new Promise((resolve) => setTimeout(resolve, 400 - elapsed));
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    try { await fn(); await load(); } finally { setBusyId(null); }
  };

  const pending = managers.length;

  return (
    <div className={`mb-6 overflow-hidden rounded-xl border ${L ? 'border-[#e7e5e4] bg-white' : 'border-white/[0.06] bg-[#141414]'}`}>
      {/* Header */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setCollapsed(v => !v)}
        onKeyDown={e => e.key === 'Enter' && setCollapsed(v => !v)}
        className={`flex w-full cursor-pointer items-center justify-between px-5 py-4 text-left transition-colors ${
          L ? 'hover:bg-[#f6f2eb]' : 'hover:bg-white/[0.02]'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${
            L ? 'bg-[#fdfaf2]' : 'bg-[#d4af37]/10'
          }`}>
            <UserCheck className={`h-4 w-4 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
          </div>
          <div className='flex items-center'>
            <span className={`font-display text-sm font-bold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
              Заявки менеджеров
            </span>
            {!loading && (
              <span className={`ml-2 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                pending > 0
                  ? L ? 'bg-amber-100 text-amber-700' : 'bg-amber-400/15 text-amber-400'
                  : L ? 'bg-[#faf8f4] text-[#44403c]' : 'bg-white/10 text-gray-400'
              }`}>
                {pending}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={e => { e.stopPropagation(); load(); }}
            className={`rounded p-1 transition-colors ${L ? 'text-[#57534e] hover:text-[#1b1712]' : 'text-[#a8a29e] hover:text-white'}`}
            title="Обновить"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {collapsed
            ? <ChevronDown className={`h-4 w-4 ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`} />
            : <ChevronUp className={`h-4 w-4 ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`} />
          }
        </div>
      </div>

      {/* Body */}
      {!collapsed && (
        <div className={`border-t px-5 py-4 ${L ? 'border-[#e7e5e4]' : 'border-white/[0.06]'}`}>
          {loading ? (
            <p className={`text-sm ${t.muted}`}>Загрузка…</p>
          ) : pending === 0 ? (
            <p className={`text-sm ${t.muted}`}>Нет новых заявок на роль менеджера.</p>
          ) : (
            <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(260px,1fr))]">
              {managers.map(m => (
                <div
                  key={m.id}
                  className={`flex flex-col gap-3 rounded-xl border p-4 ${
                    L ? 'border-[#e7e5e4] bg-[#fafafa]' : 'border-white/[0.08] bg-black/20'
                  }`}
                >
                  {/* Name + email */}
                  <div>
                    <p className={`text-sm font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                      {m.profile?.fullName ?? '—'}
                    </p>
                    <p className={`mt-0.5 truncate text-xs ${t.muted}`}>{m.email}</p>
                  </div>

                  {/* Details */}
                  <div className={`space-y-1.5 text-xs ${t.muted}`}>
                    {m.profile?.companyName && (
                      <div className="flex items-center gap-1.5">
                        <Building2 className="h-3 w-3 shrink-0" />
                        <span className="truncate">{m.profile.companyName}</span>
                      </div>
                    )}
                    {m.profile?.phone && (
                      <div className="flex items-center gap-1.5">
                        <Phone className="h-3 w-3 shrink-0" />
                        <span>{m.profile.phone}</span>
                      </div>
                    )}
                    {m.profile?.telegramContact && (
                      <div className="flex items-center gap-1.5">
                        <Send className="h-3 w-3 shrink-0" />
                        <span>{m.profile.telegramContact}</span>
                      </div>
                    )}
                  </div>

                  {/* Date */}
                  <p className={`text-[10px] ${t.muted}`}>
                    {formatDateTimeRu(m.profile?.profileCreatedAt ?? m.createdAt, {
                      day: '2-digit', month: '2-digit', year: '2-digit',
                      hour: '2-digit', minute: '2-digit',
                    })}
                  </p>

                  {/* Actions */}
                  <div className="mt-auto flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={() => run(m.id, () => api.approveManager(m.id))}
                      className={`flex flex-1 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                        L
                          ? 'border-[#059669]/40 bg-[#edfaef] text-[#059669] hover:bg-[#d1fadf]'
                          : 'border-green-500/30 bg-green-500/10 text-green-400 hover:bg-green-500/20'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Одобрить
                    </button>
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={() => {
                        const reason = window.prompt('Причина отклонения (необязательно):') ?? '';
                        run(m.id, () => api.rejectManager(m.id, reason || undefined));
                      }}
                      className={`flex flex-1 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                        L
                          ? 'border-[#dc2626]/40 bg-[#fef2f2] text-[#dc2626] hover:bg-[#fad7d8]'
                          : 'border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20'
                      }`}
                    >
                      <X className="h-3.5 w-3.5" />
                      Отклонить
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface ModeratorUser {
  id: string;
  login: string | null;
  role: string;
  status: string;
  createdAt: string;
}

function ModeratorsSection({ L, t }: { L: boolean; t: ReturnType<typeof dashboardTone> }) {
  const [collapsed, setCollapsed] = useState(true);
  const [moderators, setModerators] = useState<ModeratorUser[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'moderator' | 'articles_moderator'>('moderator');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadingList(true);
    try {
      const [mods, articleMods] = await Promise.all([
        api.listUsers('moderator'),
        api.listUsers('articles_moderator'),
      ]);
      const rows = [...(Array.isArray(mods) ? mods : []), ...(Array.isArray(articleMods) ? articleMods : [])];
      setModerators(rows as unknown as ModeratorUser[]);
    } catch {
      setModerators([]);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await api.createUser({ login: login.trim(), password, role });
      setLogin('');
      setPassword('');
      await load();
    } catch (err: any) {
      setError(err.message ?? 'Не удалось создать пользователя');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (m: ModeratorUser) => {
    if (!window.confirm(`Удалить модератора «${m.login}»?`)) return;
    setDeletingId(m.id);
    try {
      await api.deleteUser(m.id);
      await load();
    } catch (err: any) {
      setError(err.message ?? 'Не удалось удалить пользователя');
    } finally {
      setDeletingId(null);
    }
  };

  const inputClass = `w-full rounded-lg border px-3 py-2 text-sm outline-none transition-colors ${
    L
      ? 'border-[#e7e5e4] bg-white text-[#1b1712] focus:border-[#94700f]'
      : 'border-white/[0.08] bg-white/[0.04] text-white placeholder:text-white/20 focus:border-[#d4af37]/50'
  }`;

  return (
    <div className={`mb-6 overflow-hidden rounded-xl border ${L ? 'border-[#e7e5e4] bg-white' : 'border-white/[0.06] bg-[#141414]'}`}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setCollapsed(v => !v)}
        onKeyDown={e => e.key === 'Enter' && setCollapsed(v => !v)}
        className={`flex w-full cursor-pointer items-center justify-between px-5 py-4 text-left transition-colors ${
          L ? 'hover:bg-[#f6f2eb]' : 'hover:bg-white/[0.02]'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${L ? 'bg-[#fdfaf2]' : 'bg-[#d4af37]/10'}`}>
            <UserPlus className={`h-4 w-4 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
          </div>
          <div className="flex items-center">
            <span className={`font-display text-sm font-bold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
              Модераторы
            </span>
            {!loadingList && (
              <span className={`ml-2 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                L ? 'bg-[#faf8f4] text-[#44403c]' : 'bg-white/10 text-gray-400'
              }`}>
                {moderators.length}
              </span>
            )}
          </div>
        </div>
        {collapsed
          ? <ChevronDown className={`h-4 w-4 ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`} />
          : <ChevronUp className={`h-4 w-4 ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`} />
        }
      </div>

      {!collapsed && (
        <div className={`border-t px-5 py-4 ${L ? 'border-[#e7e5e4]' : 'border-white/[0.06]'}`}>
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_1fr_180px_auto] sm:items-end">
            <div>
              <label className={`mb-1 block text-xs font-medium ${t.muted}`}>Логин</label>
              <input
                type="text"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                required
                placeholder="moderator_ivan"
                className={inputClass}
              />
            </div>
            <div>
              <label className={`mb-1 block text-xs font-medium ${t.muted}`}>Пароль</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                placeholder="••••••••"
                className={inputClass}
              />
            </div>
            <div>
              <label className={`mb-1 block text-xs font-medium ${t.muted}`}>Тип</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as 'moderator' | 'articles_moderator')}
                className={inputClass}
              >
                <option value="moderator">Модератор (полный)</option>
                <option value="articles_moderator">Модератор статей (только статьи)</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={saving}
              className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
                L
                  ? 'border-[#94700f]/40 bg-[#fdfaf2] text-[#94700f] hover:bg-[#f3e7c3]'
                  : 'border-[#d4af37]/30 bg-[#d4af37]/10 text-[#d4af37] hover:bg-[#d4af37]/15'
              }`}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Создать
            </button>
          </form>
          {error && <p className="mt-3 text-xs text-red-400">{error}</p>}

          <div className="mt-5">
            {loadingList ? (
              <p className={`text-sm ${t.muted}`}>Загрузка…</p>
            ) : moderators.length === 0 ? (
              <p className={`text-sm ${t.muted}`}>Модераторов пока нет.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className={`border-b text-xs uppercase tracking-wide ${L ? 'border-[#e7e5e4] text-[#57534e]' : 'border-white/[0.06] text-[#a8a29e]'}`}>
                      <th className="py-2 pr-4 font-medium min-w-[200px]">Логин</th>
                      <th className="py-2 pr-4 font-medium min-w-[140px]">Статус</th>
                      <th className="py-2 pr-4 font-medium min-w-[100px]">Создан</th>
                      <th className="py-2 pr-4 font-medium min-w-[100px]" />
                    </tr>
                  </thead>
                  <tbody>
                    {moderators.map((m) => (
                      <tr key={m.id} className={`border-b last:border-0 ${L ? 'border-[#e7e5e4]' : 'border-white/[0.06]'}`}>
                        <td className={`py-2.5 pr-4 font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                          {m.login ?? '—'}
                          {m.role === 'articles_moderator' ? (
                            <span className={`ml-2 rounded-full border px-2 py-0.5 text-[10px] font-medium ${L ? 'border-[#e7e5e4] bg-[#faf8f4] text-[#78716c]' : 'border-white/[0.08] bg-white/[0.04] text-gray-400'}`}>
                              статьи
                            </span>
                          ) : null}
                        </td>
                        <td className={`py-2.5 pr-4 ${t.muted}`}>{m.status}</td>
                        <td className={`py-2.5 pr-4 ${t.muted}`}>
                          {formatDateRu(m.createdAt, { day: '2-digit', month: '2-digit', year: '2-digit' })}
                        </td>
                        <td className="py-2.5 pr-0 text-right">
                          <button
                            type="button"
                            disabled={deletingId === m.id}
                            onClick={() => remove(m)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              L
                                ? 'border-[#dc2626]/40 bg-[#fef2f2] text-[#dc2626] hover:bg-[#fad7d8]'
                                : 'border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20'
                            }`}
                          >
                            {deletingId === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
                            Удалить
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ModerationPage() {
  return (
    <Suspense fallback={null}>
      <ModerationPageInner />
    </Suspense>
  );
}

function ModerationPageInner() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  const initialTab: ModerationTab = tabParam === 'media' || tabParam === 'reviews' ? tabParam : 'verification';
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);

  useEffect(() => {
    if (user?.role === 'manager') router.replace('/dashboard/models/list');
  }, [user, router]);

  return (
    <ProtectedRoute requiredRoles={['admin', 'moderator']}>
      <div className={`flex min-h-0 flex-1 flex-col ${t.page}`}>
        <div className="mb-5 flex shrink-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className={`font-display text-2xl font-bold ${L ? 'font-semibold text-[#1b1712]' : 'text-white'}`}>
              Модерация и верификация
            </h1>
            <p className={`mt-1 text-sm ${t.muted}`}>Проверка личности моделей, медиа, отзывов и заявки менеджеров — без переключения вкладок браузера.</p>
          </div>
          <Link
            href="/dashboard"
            className={`inline-flex items-center gap-2 text-sm font-medium ${t.link} shrink-0`}
          >
            <ArrowLeft className="h-4 w-4" />
            На панель
          </Link>
        </div>

        <ManagerApplicationsSection L={L} t={t} />
        {user?.role === 'admin' ? <ModeratorsSection L={L} t={t} /> : null}

        <ModerationQueueBoard key={initialTab} initialTab={initialTab} variant="page" className="min-h-0 flex-1" />
      </div>
    </ProtectedRoute>
  );
}
