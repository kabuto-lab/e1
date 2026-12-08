/**
 * Dashboard Layout — боковое меню, светлая тема (WordPress) или тёмная премиум.
 */

'use client';

import { useState, useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import Logo from '@/components/Logo';
import { useAuth } from '@/components/AuthProvider';
import { DashboardThemeProvider, useDashboardTheme } from '@/components/DashboardThemeContext';
import { usePlatformBranding } from '@/components/PlatformBrandingProvider';
import { apiUrl } from '@/lib/api-url';
import api from '@/lib/api-client';
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Calendar,
  DollarSign,
  Shield,
  Ban,
  Settings,
  LogOut,
  Menu,
  X,
  Home,
  Bug,
  Trash2,
  RefreshCw,
  Image as ImageIcon,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Wallet,
  BarChart3,
  Send,
  ListChecks,
} from 'lucide-react';

interface DashboardLayoutProps {
  children: React.ReactNode;
}

interface DebugLog {
  id: number;
  timestamp: string;
  type: 'info' | 'success' | 'error';
  message: string;
}

function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { isWpAdmin } = useDashboardTheme();
  const { textLogo } = usePlatformBranding();
  const logoFirstLetter = (textLogo?.trim() || 'L')[0].toUpperCase();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [showDebugger, setShowDebugger] = useState(false);
  const [logs, setLogs] = useState<DebugLog[]>([]);
  const [profileCount, setProfileCount] = useState(0);
  const [newBookingsCount, setNewBookingsCount] = useState(0);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [newModerationCount, setNewModerationCount] = useState(0);
  const [adminModerationCount, setAdminModerationCount] = useState(0);

  const isManager = user?.role === 'manager';
  const isModerator = user?.role === 'moderator';
  const isEmployee = user?.role === 'employee';
  const navigation = [
    { name: 'Главная',      href: '/dashboard/overview',  icon: Home,            managerOnly: true  },
    { name: 'Дэшборд',      href: '/dashboard',           icon: LayoutDashboard, adminOnly: true    },
    // { name: 'Главная',      href: '/dashboard/home',       icon: Home,            adminOnly: true    },
    { name: 'Главная',      href: '/dashboard/employee-home', icon: Home,         employeeVisible: true },
    { name: 'Модели',       href: '/dashboard/models',     icon: Users,           shared: true,      employeeVisible: true },
    { name: 'Мастера',      href: '/dashboard/masters',    icon: Sparkles,        adminOnly: true    },
    { name: 'Программы',    href: '/dashboard/programs',   icon: ListChecks,      adminOnly: true    },
    { name: 'Медиатека',    href: '/dashboard/media',      icon: ImageIcon,       shared: true       },
    { name: 'Бронирования', href: '/dashboard/bookings',   icon: Calendar,        shared: true,      employeeVisible: true },
    { name: 'Заработок',    href: '/dashboard/earnings',   icon: Wallet,          managerOnly: true  },
    { name: 'Статистика',   href: '/dashboard/statistics', icon: BarChart3,       managerOnly: true  },
    { name: 'Выплаты',      href: '/dashboard/payouts',    icon: DollarSign,      shared: true,      employeeVisible: true, employeeFlag: 'canManagePayouts' },
    { name: 'Сотрудники',   href: '/dashboard/employees',  icon: UserCheck,       managerOnly: true  },
    { name: 'Telegram-аккаунты', href: '/dashboard/telegram-accounts', icon: Send, managerOnly: true, employeeVisible: true },
    { name: 'Модерация',    href: '/dashboard/team-inbox', icon: Shield,          managerOnly: true, employeeVisible: true },
    { name: 'Сообщения',   href: '/dashboard/messages',   icon: MessageSquare,   shared: true,      employeeVisible: true },
    { name: 'Модерация',    href: '/dashboard/moderation', icon: Shield,          adminOnly: true    },
    { name: 'Пользователи', href: '/dashboard/users',      icon: UserCheck,       adminOnly: true    },
    { name: 'Чёрный список', href: '/dashboard/blacklist', icon: Ban,             adminOnly: true    },
    // { name: 'Страницы',     href: '/dashboard/pages',      icon: FileText,        adminOnly: true    },
    { name: 'Настройки',    href: '/dashboard/settings',   icon: Settings,        adminOnly: true    },
  ].filter(item => {
    if (isEmployee) {
      if ((item as any).employeeVisible !== true) return false;
      const flag = (item as any).employeeFlag as 'canManagePayouts' | 'canEditModels' | undefined;
      if (flag) return !!user?.employeeAccess?.[flag];
      return true;
    }
    if (isManager) return (item as any).managerOnly || (item as any).shared;
    if (isModerator && (item as any).hideForModerator) return false;
    // employeeVisible без shared/adminOnly значит «только для сотрудника» (например,
    // employee-home) — иначе такой пункт просачивался бы и в меню admin/moderator,
    // хотя целевая страница всё равно отбивает их обратно на /dashboard (см. baг:
    // «Главная» дублировалась у админа поверх настоящего «Дэшборд»).
    const employeeOnly = (item as any).employeeVisible === true && !(item as any).shared && !(item as any).adminOnly;
    return !(item as any).managerOnly && !employeeOnly;
  });

  useEffect(() => {
    if (authLoading) return;
    if (user && user.role === 'client') {
      router.replace('/cabinet');
    }
    if (user && user.role === 'model') {
      router.replace('/model');
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    const saved = localStorage.getItem('dashboard-sidebar-collapsed');
    if (saved === 'true') setCollapsed(true);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      const next = !v;
      localStorage.setItem('dashboard-sidebar-collapsed', String(next));
      return next;
    });
  };

  useEffect(() => {
    fetchProfileCount();
    const handleDebugLog = (e: CustomEvent) => {
      addLog(e.detail.type, e.detail.message);
    };
    window.addEventListener('debug-log' as any, handleDebugLog as any);
    return () => window.removeEventListener('debug-log' as any, handleDebugLog as any);
  }, []);

  // Бейджи «новое» на пунктах «Бронирования» (новые заявки, status=draft), «Сообщения»
  // (непрочитанные диалоги), «Модерация» у менеджера/сотрудника (незакреплённые обращения —
  // новый клиент, которого ещё никто не взял в работу) и «Модерация» у admin/moderator
  // (анкеты+медиа+отзывы, ожидающие решения) — те же данные, что сами страницы, просто счётчик.
  useEffect(() => {
    if (!user || user.role === 'client' || user.role === 'model') return;
    const isManagerOrEmployee = user.role === 'manager' || user.role === 'employee';
    const isAdminOrModerator = user.role === 'admin' || user.role === 'moderator';
    let cancelled = false;
    const load = async () => {
      try {
        const bookings = await api.listBookings();
        if (!cancelled) setNewBookingsCount(bookings.filter((b) => b.status === 'draft').length);
      } catch {
        if (!cancelled) setNewBookingsCount(0);
      }
      try {
        const conversations = await api.getConversations();
        if (!cancelled) setUnreadMessagesCount(conversations.filter((c) => c.unread).length);
      } catch {
        if (!cancelled) setUnreadMessagesCount(0);
      }
      if (isManagerOrEmployee) {
        try {
          const [items, tgItems] = await Promise.all([api.getTeamInbox(), api.getTelegramTeamInbox()]);
          if (!cancelled) {
            setNewModerationCount(
              items.filter((i) => !i.claimedBy).length + tgItems.filter((i) => !i.claimedBy).length,
            );
          }
        } catch {
          if (!cancelled) setNewModerationCount(0);
        }
      }
      if (isAdminOrModerator) {
        try {
          const queue = await api.getModerationQueue();
          if (!cancelled) {
            setAdminModerationCount(
              (queue.profiles?.length ?? 0) +
                (queue.media?.length ?? 0) +
                (queue.reviews?.length ?? 0) +
                (queue.disputedReviews?.length ?? 0),
            );
          }
        } catch {
          if (!cancelled) setAdminModerationCount(0);
        }
      }
    };
    load();
    const interval = setInterval(load, 30000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [user, pathname]);

  const navBadgeCount = (href: string): number => {
    if (href === '/dashboard/bookings') return newBookingsCount;
    if (href === '/dashboard/messages') return unreadMessagesCount;
    if (href === '/dashboard/team-inbox') return newModerationCount;
    if (href === '/dashboard/moderation') return adminModerationCount;
    return 0;
  };

  const fetchProfileCount = async () => {
    try {
      const response = await fetch(apiUrl('/models?limit=1'));
      const data = await response.json();
      setProfileCount(Array.isArray(data) ? data.length : 0);
    } catch {
      setProfileCount(0);
    }
  };

  const addLog = (type: 'info' | 'success' | 'error', message: string) => {
    setLogs((prev) => [
      ...prev.slice(-49),
      { id: Date.now(), timestamp: new Date().toLocaleTimeString(), type, message },
    ]);
  };

  const handleLogout = () => {
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
    window.location.href = '/login';
  };

  const clearProfiles = async () => {
    if (!confirm('Delete all test profiles?')) return;
    try {
      const response = await fetch(apiUrl('/models?limit=100'));
      const models = await response.json();
      if (Array.isArray(models)) {
        const token = localStorage.getItem('accessToken');
        const authHeaders: Record<string, string> = token
          ? { Authorization: `Bearer ${token.replace(/^"|"$/g, '')}` }
          : {};
        for (const model of models) {
          await fetch(apiUrl(`/models/${model.id}`), { method: 'DELETE', headers: authHeaders });
        }
        addLog('success', `Deleted ${models.length} models`);
        setProfileCount(0);
      }
    } catch (err: any) {
      addLog('error', `Failed to delete: ${err.message}`);
    }
  };

  const refreshData = () => {
    fetchProfileCount();
    addLog('info', 'Data refreshed');
  };

  if (!authLoading && user && (user.role === 'client' || user.role === 'model')) {
    // client → /cabinet, model → /model (handled above in useEffect)
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0a0a]">
        <div className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-[#d4af37]" />
          <p className="text-sm text-[#d4af37]">Загрузка...</p>
        </div>
      </div>
    );
  }

  const sidebarW = isManager ? 'w-64' : (collapsed ? 'w-14' : isWpAdmin ? 'w-40' : 'w-64');

  const asideBase =
    `fixed z-50 flex flex-col transition-all duration-200 lg:translate-x-0 ${sidebarW} ` +
    (isWpAdmin
      ? 'top-8 left-0 h-[calc(100dvh-2rem)] border-r border-[#00000040] bg-[#23282d] lg:top-8'
      : 'top-0 left-0 h-screen border-r border-white/[0.06] bg-[#141414]');

  const navLinkClass = (active: boolean) => {
    if (collapsed) {
      return `group relative flex items-center justify-center rounded py-2.5 transition-colors ${
        isWpAdmin
          ? active
            ? 'bg-[#32373c] text-white'
            : 'text-[#b4b9be] hover:bg-[#32373c] hover:text-[#00b9eb]'
          : active
            ? 'text-[#d4af37]'
            : 'text-gray-400 hover:text-white'
      }`;
    }
    if (isWpAdmin) {
      return `flex items-center gap-2 px-3 py-2 text-[13px] transition-colors ${
        active
          ? 'border-l-4 border-l-[#00b9eb] bg-[#32373c] font-semibold text-white'
          : 'border-l-4 border-l-transparent text-[#b4b9be] hover:border-l-transparent hover:bg-[#32373c] hover:text-[#00b9eb]'
      }`;
    }
    return `flex items-center gap-3 px-4 py-3 rounded-lg transition-all ${
      active
        ? 'border border-[#d4af37]/20 bg-[#d4af37]/10 text-[#d4af37]'
        : 'text-gray-400 hover:bg-[#262626] hover:text-white'
    }`;
  };

  const dbgRowBtn =
    'group flex flex-1 min-w-0 flex-col items-center justify-end gap-0 px-1 pb-2 pt-1 text-xs font-medium transition-colors ' +
    (isWpAdmin
      ? 'border-[#32373c] text-[#b4b9be] hover:bg-[#32373c] hover:text-[#00b9eb]'
      : 'text-gray-400 hover:bg-[#262626] hover:text-white');

  const dbgIconBtn =
    dbgRowBtn + (isWpAdmin ? ' border-l border-[#32373c]' : ' border-l border-white/[0.08]');

  const dbgLabelAbove =
    'pointer-events-none mb-0.5 min-h-[13px] w-full max-w-full px-0.5 text-center text-[10px] font-medium leading-tight opacity-0 transition-opacity duration-200 ' +
    'group-hover:opacity-100 group-focus-visible:opacity-100 ' +
    (isWpAdmin ? 'text-[#e2e4e7]' : 'text-gray-200');

  return (
    <div
      className={isWpAdmin ? 'min-h-screen bg-[#f0f0f1]' : 'min-h-screen bg-[#0a0a0a]'}
      data-dashboard-theme={isWpAdmin ? 'wp-admin' : 'default'}
    >
      {isWpAdmin && (
        <div className="fixed left-0 right-0 top-0 z-[60] flex h-8 items-center gap-4 border-b border-black/50 bg-[#23282d] px-3 text-[12px] text-[#c3c4c7]">
          <span className="font-semibold text-white">My Muse</span>
          <span className="hidden text-[#a0a5aa] sm:inline">Панель управления</span>
          <span className="ml-auto text-[#a0a5aa]">Светлая тема</span>
        </div>
      )}

      {sidebarOpen && (
        <div
          className={`fixed inset-0 z-40 lg:hidden ${isWpAdmin ? 'bg-black/50' : 'bg-black/50'}`}
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}

      <aside className={`${asideBase} ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div
          className={`flex h-14 flex-shrink-0 items-center px-3 ${
            collapsed ? 'justify-center' : 'justify-between'
          } ${isWpAdmin ? 'border-b border-[#32373c]' : 'border-b border-white/[0.06]'}`}
        >
          {!collapsed && (
            isWpAdmin ? (
              <Link href="/" className="truncate text-sm font-semibold text-white">
                Консоль
              </Link>
            ) : (
              <Link href="/" className="text-xl">
                <Logo />
              </Link>
            )
          )}
          {collapsed && (
            <Link
              href="/"
              className={`flex h-8 w-8 items-center justify-center rounded font-bold transition-colors ${
                isWpAdmin
                  ? 'bg-[#32373c] text-sm text-white hover:bg-[#3c4248]'
                  : 'bg-white/[0.06] text-base text-[#d4af37] hover:bg-white/[0.1]'
              }`}
            >
              {logoFirstLetter}
            </Link>
          )}
          {!collapsed && (
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className={isWpAdmin ? 'text-[#b4b9be] hover:text-white lg:hidden' : 'text-gray-400 hover:text-white lg:hidden'}
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {isManager ? (
          <nav className="flex-1 space-y-1 overflow-y-auto px-4 py-6">
            {navigation.map((item) => {
              const isActive =
                item.href === '/dashboard'
                  ? pathname === '/dashboard'
                  : (pathname ?? '').startsWith(item.href);
              const badgeCount = navBadgeCount(item.href);
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`flex items-center gap-3 rounded-lg px-4 py-3 font-body text-sm font-medium transition-all ${
                    isActive && item.href !== '#'
                      ? 'border border-[#d4af37]/20 bg-[#d4af37]/10 text-[#d4af37]'
                      : 'text-gray-400 hover:bg-[#262626] hover:text-white'
                  }`}
                  onClick={() => setSidebarOpen(false)}
                >
                  <item.icon className="h-5 w-5 flex-shrink-0" />
                  <span>{item.name}</span>
                  {badgeCount > 0 && (
                    <span className="ml-auto flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-[#d4af37] px-1 text-[10px] font-bold text-black">
                      {badgeCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        ) : (
          <nav className={`flex-1 space-y-0.5 ${
            collapsed
              ? 'overflow-visible px-1 py-2'
              : isWpAdmin
                ? 'overflow-y-auto px-0 py-2'
                : 'overflow-y-auto space-y-2 px-4 py-6'
          }`}>
            {navigation.map((item) => {
              const isActive =
                item.href === '/dashboard'
                  ? pathname === '/dashboard'
                  : (pathname ?? '').startsWith(item.href);
              const badgeCount = navBadgeCount(item.href);
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={navLinkClass(isActive && item.href !== '#')}
                  onClick={() => setSidebarOpen(false)}
                >
                  <item.icon className="h-4 w-4 flex-shrink-0" />
                  {!collapsed && (
                    <span className={isWpAdmin ? 'truncate' : 'font-body text-sm font-medium'}>
                      {item.name}
                    </span>
                  )}
                  {!collapsed && badgeCount > 0 && (
                    <span className={`ml-auto flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                      isWpAdmin ? 'bg-[#d63638] text-white' : 'bg-[#d4af37] text-black'
                    }`}>
                      {badgeCount}
                    </span>
                  )}
                  {collapsed && badgeCount > 0 && (
                    <span className={`absolute right-1 top-1 h-2 w-2 rounded-full ${isWpAdmin ? 'bg-[#d63638]' : 'bg-[#d4af37]'}`} />
                  )}
                  {collapsed && (
                    <span className={`pointer-events-none absolute left-[calc(100%+0.5rem)] top-1/2 z-[60] -translate-y-1/2 whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium shadow-lg opacity-0 transition-opacity group-hover:opacity-100 ${
                      isWpAdmin
                        ? 'bg-[#23282d] text-white border border-[#32373c]'
                        : 'bg-[#1a1a1a] text-white border border-white/10'
                    }`}>
                      {item.name}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        )}

        {isManager ? (
          <div className="border-t border-white/[0.06] p-4">
            <p className="mb-3 truncate font-body text-xs text-white/35">{user?.email}</p>
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.08] px-4 py-2.5 font-body text-sm text-white/70 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-300"
            >
              <LogOut className="h-4 w-4 flex-shrink-0" />
              Выйти
            </button>
            <Link
              href="/"
              className="mt-3 flex items-center justify-center gap-2 rounded-lg bg-[#d4af37]/10 px-4 py-2.5 font-body text-sm font-medium text-[#d4af37] hover:bg-[#d4af37]/20"
            >
              <Home className="h-4 w-4 shrink-0" />
              На сайт
            </Link>
          </div>
        ) : (
          <div className={isWpAdmin ? 'border-t border-[#32373c]' : 'border-t border-white/[0.06]'}>
          <div className="flex">
            {!collapsed && (
              <>
                <button
                  type="button"
                  title="Debugger"
                  onClick={() => setShowDebugger(!showDebugger)}
                  className={dbgRowBtn}
                >
                  <span className={dbgLabelAbove}>Debugger</span>
                  <div className="flex items-center justify-center gap-0.5">
                    <Bug className="h-4 w-4 flex-shrink-0" />
                    {logs.length > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-px text-[10px] ${
                          isWpAdmin ? 'bg-[#0073aa] text-white' : 'bg-[#d4af37]/20 text-[#d4af37]'
                        }`}
                      >
                        {logs.length}
                      </span>
                    )}
                  </div>
                </button>
                <button type="button" onClick={handleLogout} className={dbgIconBtn} title="Выйти">
                  <span className={dbgLabelAbove}>Выйти</span>
                  <LogOut className="h-4 w-4 flex-shrink-0" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={toggleCollapsed}
              className={collapsed ? dbgRowBtn : dbgIconBtn}
              title={collapsed ? 'Развернуть панель' : 'Свернуть панель'}
            >
              <span className={dbgLabelAbove}>{collapsed ? 'Развернуть' : 'Свернуть'}</span>
              {collapsed
                ? <PanelLeftOpen className="h-4 w-4 flex-shrink-0" />
                : <PanelLeftClose className="h-4 w-4 flex-shrink-0" />
              }
            </button>
          </div>

          {showDebugger && (
            <div className={`space-y-2 px-2 pb-3 pt-1 ${isWpAdmin ? '' : 'px-4 pb-4'}`}>
              <div
                className={`rounded p-2 text-xs ${
                  isWpAdmin ? 'border border-[#c3c4c7] bg-white text-[#2c3338]' : 'rounded-lg bg-[#0a0a0a] p-3'
                }`}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className={isWpAdmin ? 'text-[#646970]' : 'text-gray-400'}>Profiles:</span>
                  <span className={`font-mono ${isWpAdmin ? 'text-[#1d2327]' : 'text-white'}`}>{profileCount}</span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={refreshData}
                    className={
                      isWpAdmin
                        ? 'flex flex-1 items-center justify-center gap-1 rounded border border-[#c3c4c7] bg-[#f6f7f7] px-2 py-1.5 text-[#2c3338] hover:bg-[#f0f0f1]'
                        : 'flex flex-1 items-center justify-center gap-1 rounded bg-[#262626] px-2 py-1.5 text-gray-300 hover:bg-[#333]'
                    }
                  >
                    <RefreshCw className="h-3 w-3" /> Refresh
                  </button>
                  <button
                    type="button"
                    onClick={clearProfiles}
                    className={
                      isWpAdmin
                        ? 'flex flex-1 items-center justify-center gap-1 rounded border border-[#d63638] bg-[#fcf0f1] px-2 py-1.5 text-[#d63638] hover:bg-[#f6dada]'
                        : 'flex flex-1 items-center justify-center gap-1 rounded bg-red-500/20 px-2 py-1.5 text-red-400 hover:bg-red-500/30'
                    }
                  >
                    <Trash2 className="h-3 w-3" /> Clear
                  </button>
                </div>
              </div>
              <div
                className={`max-h-48 space-y-1 overflow-y-auto p-2 font-mono text-xs ${
                  isWpAdmin ? 'border border-[#c3c4c7] bg-white' : 'rounded-lg bg-[#0a0a0a] p-2'
                }`}
              >
                {logs.length === 0 ? (
                  <div className={`py-4 text-center ${isWpAdmin ? 'text-[#646970]' : 'text-gray-500'}`}>No logs</div>
                ) : (
                  logs
                    .slice()
                    .reverse()
                    .map((log) => (
                      <div
                        key={log.id}
                        className={`flex gap-2 ${
                          log.type === 'error'
                            ? isWpAdmin
                              ? 'text-[#d63638]'
                              : 'text-red-400'
                            : log.type === 'success'
                              ? isWpAdmin
                                ? 'text-[#00a32a]'
                                : 'text-green-400'
                              : isWpAdmin
                                ? 'text-[#646970]'
                                : 'text-gray-400'
                        }`}
                      >
                        <span className={isWpAdmin ? 'text-[#a7aaad]' : 'text-gray-600'}>{log.timestamp}</span>
                        <span className="truncate">{log.message}</span>
                      </div>
                    ))
                )}
              </div>
            </div>
          )}
        </div>
        )}

        {!isManager && (
          <div className={`mt-auto border-t p-3 ${isWpAdmin ? 'border-[#32373c]' : 'border-white/[0.06]'}`}>
            <Link
              href="/"
              title="На сайт"
              className={
                isWpAdmin
                  ? `flex items-center justify-center gap-2 rounded border border-[#c3c4c7] bg-[#f6f7f7] px-3 py-2 text-[12px] font-medium text-[#2271b1] hover:border-[#2271b1] hover:bg-white ${collapsed ? 'px-0' : ''}`
                  : `flex items-center justify-center gap-2 rounded-lg bg-[#d4af37]/10 px-4 py-2.5 text-sm font-medium text-[#d4af37] hover:bg-[#d4af37]/20 ${collapsed ? 'px-0' : ''}`
              }
            >
              <Home className="h-4 w-4 shrink-0" />
              {!collapsed && <span>На сайт</span>}
            </Link>
          </div>
        )}
      </aside>

      <button
        type="button"
        className={`fixed z-[45] rounded-md p-2 shadow-md lg:hidden ${
          isWpAdmin ? 'left-2 top-10 bg-[#23282d] text-[#b4b9be] hover:text-white' : 'left-2 top-2 bg-[#141414] text-gray-300 hover:text-white'
        }`}
        onClick={() => setSidebarOpen(true)}
        aria-label="Открыть меню"
      >
        <Menu className="h-6 w-6" />
      </button>

      <div className={`flex min-h-dvh flex-col transition-all duration-200 ${
        isManager
          ? 'lg:ml-64'
          : collapsed
            ? 'lg:ml-14'
            : isWpAdmin ? 'lg:ml-40' : 'lg:ml-64'
      }`}>
        <main
          className={
            isWpAdmin
              ? 'flex min-h-0 flex-1 flex-col bg-[#f0f0f1] p-4 pt-10 lg:pt-12'
              : 'flex min-h-0 flex-1 flex-col bg-[#0a0a0a] p-4 pt-14 lg:p-6 lg:pr-8'
          }
        >
          <div
            className={
              isWpAdmin
                ? 'mx-auto flex min-h-0 w-full max-w-[1800px] flex-1 flex-col border border-[#c3c4c7] bg-white p-5 shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                : 'mx-auto flex min-h-0 w-full max-w-[1800px] flex-1 flex-col'
            }
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

export default function DashboardLayout({ children }: DashboardLayoutProps) {
  return (
    <DashboardThemeProvider>
      <DashboardShell>{children}</DashboardShell>
    </DashboardThemeProvider>
  );
}
