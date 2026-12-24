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
  BarChart3,
  Send,
  ListChecks,
  Sun,
  Moon,
  ExternalLink,
  FileText,
} from 'lucide-react';
import { supportStaffApi } from '@/lib/support-staff-api';
import { formatTimeRu } from '@/lib/format-date';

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
  const { isWpAdmin, setTheme } = useDashboardTheme();
  const { textLogo } = usePlatformBranding();
  const logoFirstLetter = (textLogo?.trim() || 'L')[0].toUpperCase();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [showDebugger, setShowDebugger] = useState(false);
  const [logs, setLogs] = useState<DebugLog[]>([]);
  const [profileCount, setProfileCount] = useState(0);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);
  const [newModerationCount, setNewModerationCount] = useState(0);
  const [adminModerationCount, setAdminModerationCount] = useState(0);

  const isManager = user?.role === 'manager';
  const isModerator = user?.role === 'moderator';
  const isArticlesModerator = user?.role === 'articles_moderator';
  const isEmployee = user?.role === 'employee';
  const navigation = [
    { name: 'Дэшборд',      href: '/dashboard',           icon: LayoutDashboard, section: 'Обзор', adminOnly: true    },
    { name: 'Главная',      href: '/dashboard/overview',  icon: Home,            section: 'Обзор', managerOnly: true  },
    { name: 'Главная',      href: '/dashboard/employee-home', icon: Home,        section: 'Обзор', employeeVisible: true },
    { name: 'Модели',       href: '/dashboard/models',     icon: Users,          section: 'Анкеты', shared: true,      employeeVisible: true, moderatorVisible: true },
    { name: 'Мастера',      href: '/dashboard/masters',    icon: Sparkles,       section: 'Анкеты', adminOnly: true    },
    { name: 'Программы',    href: '/dashboard/programs',   icon: ListChecks,     section: 'Анкеты', adminOnly: true    },
    { name: 'Медиатека',    href: '/dashboard/media',      icon: ImageIcon,      section: 'Анкеты', shared: true,      moderatorVisible: true },
    { name: 'Диалоги',      href: '/dashboard/dialogs',    icon: MessageSquare,  section: 'Коммуникации', shared: true, employeeVisible: true, moderatorVisible: true },
    { name: 'Модерация',    href: '/dashboard/team-inbox', icon: Shield,         section: 'Коммуникации', managerOnly: true, employeeVisible: true },
    { name: 'Модерация',    href: '/dashboard/moderation', icon: Shield,         section: 'Коммуникации', adminOnly: true, moderatorVisible: true },
    { name: 'Пользователи', href: '/dashboard/users',      icon: UserCheck,      section: 'Люди', adminOnly: true    },
    { name: 'Чёрный список', href: '/dashboard/blacklist', icon: Ban,            section: 'Люди', adminOnly: true    },
    { name: 'Сотрудники',   href: '/dashboard/employees',  icon: UserCheck,      section: 'Люди', managerOnly: true  },
    { name: 'Telegram-аккаунты', href: '/dashboard/telegram-accounts', icon: Send, section: 'Люди', managerOnly: true, employeeVisible: true },
    { name: 'Статистика',   href: '/dashboard/statistics', icon: BarChart3,      section: 'Люди', managerOnly: true  },
    { name: 'Статьи',       href: '/dashboard/articles',   icon: FileText,       section: 'Система', adminOnly: true, moderatorVisible: true },
    { name: 'Настройки',    href: '/dashboard/settings',   icon: Settings,       section: 'Система', adminOnly: true    },
  ].filter(item => {
    if (isEmployee) {
      if ((item as any).employeeVisible !== true) return false;
      const flag = (item as any).employeeFlag as 'canManagePayouts' | 'canEditModels' | undefined;
      if (flag) return !!user?.employeeAccess?.[flag];
      return true;
    }
    // Модератор статей — только публикация статей.
    if (isArticlesModerator) return item.href === '/dashboard/articles';
    // Обычный модератор — верификация, медиа, отзывы, статьи; без «старых» админских разделов.
    if (isModerator) return (item as any).moderatorVisible === true;
    if (isManager) return (item as any).managerOnly || (item as any).shared;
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

  // Бейджи «новое» на пунктах «Сообщения» (непрочитанные диалоги), «Модерация» у
  // менеджера/сотрудника (незакреплённые обращения) и «Модерация» у admin/moderator
  // (анкеты+медиа+отзывы, ожидающие решения) — те же данные, что сами страницы, просто счётчик.
  useEffect(() => {
    if (!user || user.role === 'client' || user.role === 'model') return;
    const isManagerOrEmployee = user.role === 'manager' || user.role === 'employee';
    const isAdminOrModerator = user.role === 'admin' || user.role === 'moderator';
    let cancelled = false;
    const load = async () => {
      try {
        const conversations = await api.getConversations();
        if (!cancelled) setUnreadMessagesCount(conversations.filter((c) => c.unread).length);
      } catch {
        if (!cancelled) setUnreadMessagesCount(0);
      }
      try {
        const support = await supportStaffApi.unreadCount();
        if (!cancelled) setSupportUnreadCount(support.count);
      } catch {
        if (!cancelled) setSupportUnreadCount(0);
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
                (queue.reviews?.length ?? 0),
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
    if (href === '/dashboard/dialogs') return unreadMessagesCount + supportUnreadCount;
    if (href === '/dashboard/team-inbox') return newModerationCount;
    if (href === '/dashboard/moderation') return adminModerationCount;
    return 0;
  };

  const isNavItemActive = (href: string): boolean => {
    if (href === '/dashboard/dialogs') {
      return ['/dashboard/dialogs', '/dashboard/messages', '/dashboard/support'].some((p) => (pathname ?? '').startsWith(p));
    }
    return href === '/dashboard' ? pathname === '/dashboard' : (pathname ?? '').startsWith(href);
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
      { id: Date.now(), timestamp: formatTimeRu(new Date()), type, message },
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

  const sidebarW = isManager ? 'w-64' : (collapsed ? 'w-14' : isWpAdmin ? 'w-56' : 'w-64');

  const asideBase =
    `fixed z-50 flex flex-col transition-all duration-200 lg:translate-x-0 ${sidebarW} ` +
    (isWpAdmin
      ? 'top-0 left-0 h-screen border-r border-black/20 bg-[#1c1917]'
      : 'top-0 left-0 h-screen border-r border-white/[0.06] bg-[#141414]');

  const navLinkClass = (active: boolean) => {
    if (collapsed) {
      return `group relative flex items-center justify-center rounded py-2.5 transition-colors ${
        isWpAdmin
          ? active
            ? 'bg-[#292524] text-white'
            : 'text-[#c9c4bc] hover:bg-[#292524] hover:text-[#e0c25a]'
          : active
            ? 'text-[#d4af37]'
            : 'text-gray-400 hover:text-white'
      }`;
    }
    if (isWpAdmin) {
      return `flex items-center gap-2 px-3 py-2 text-[13px] transition-colors ${
        active
          ? 'border-l-4 border-l-[#e0c25a] bg-[#292524] font-semibold text-white'
          : 'border-l-4 border-l-transparent text-[#c9c4bc] hover:border-l-transparent hover:bg-[#292524] hover:text-[#e0c25a]'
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
      ? 'border-[#292524] text-[#c9c4bc] hover:bg-[#292524] hover:text-[#e0c25a]'
      : 'text-gray-400 hover:bg-[#262626] hover:text-white');

  const dbgIconBtn =
    dbgRowBtn + (isWpAdmin ? ' border-l border-[#292524]' : ' border-l border-white/[0.08]');

  const dbgLabelAbove =
    'pointer-events-none mb-0.5 min-h-[13px] w-full max-w-full px-0.5 text-center text-[10px] font-medium leading-tight opacity-0 transition-opacity duration-200 ' +
    'group-hover:opacity-100 group-focus-visible:opacity-100 ' +
    (isWpAdmin ? 'text-[#e2e4e7]' : 'text-gray-200');

  const ROLE_LABELS: Record<string, string> = {
    admin: 'Администратор',
    moderator: 'Модератор',
    articles_moderator: 'Модератор статей',
    manager: 'Менеджер',
    employee: 'Сотрудник',
  };
  const currentTitle =
    navigation.find((item) => isNavItemActive(item.href))?.name ?? 'Панель управления';

  const renderNav = () => {
    let lastSection: string | undefined;
    return navigation.map((item) => {
      const isActive = isNavItemActive(item.href) && item.href !== '#';
      const badgeCount = navBadgeCount(item.href);
      const showSectionHeader = !collapsed && item.section && item.section !== lastSection;
      lastSection = item.section;
      return (
        <div key={`${item.section}-${item.name}-${item.href}`}>
          {showSectionHeader && (
            <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#a8a29e]">
              {item.section}
            </div>
          )}
          <Link
            href={item.href}
            title={collapsed ? item.name : undefined}
            className={navLinkClass(isActive)}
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
                isWpAdmin ? 'bg-[#dc2626] text-white' : 'bg-[#d4af37] text-black'
              }`}>
                {badgeCount > 99 ? '99+' : badgeCount}
              </span>
            )}
            {collapsed && badgeCount > 0 && (
              <span className={`absolute right-1 top-1 h-2 w-2 rounded-full ${isWpAdmin ? 'bg-[#dc2626]' : 'bg-[#d4af37]'}`} />
            )}
            {collapsed && (
              <span className="pointer-events-none absolute left-[calc(100%+0.5rem)] top-1/2 z-[60] -translate-y-1/2 whitespace-nowrap rounded border border-[#292524] bg-[#1c1917] px-2.5 py-1.5 text-xs font-medium text-white shadow-lg opacity-0 transition-opacity group-hover:opacity-100">
                {item.name}
              </span>
            )}
          </Link>
        </div>
      );
    });
  };

  return (
    <div
      className={isWpAdmin ? 'min-h-screen bg-[#faf8f4]' : 'min-h-screen bg-[#0a0a0a]'}
      data-dashboard-theme={isWpAdmin ? 'wp-admin' : 'default'}
      style={{ colorScheme: isWpAdmin ? 'light' : 'dark' }}
    >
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
          } ${isWpAdmin ? 'border-b border-[#292524]' : 'border-b border-white/[0.06]'}`}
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
                  ? 'bg-[#292524] text-sm text-white hover:bg-[#3c4248]'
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
              className={isWpAdmin ? 'text-[#c9c4bc] hover:text-white lg:hidden' : 'text-gray-400 hover:text-white lg:hidden'}
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav className={`flex-1 space-y-0.5 ${
          collapsed
            ? 'overflow-visible px-1 py-2'
            : isWpAdmin
              ? 'overflow-y-auto px-0 py-1'
              : 'overflow-y-auto px-3 py-3'
        }`}>
          {renderNav()}
        </nav>

        {isManager ? (
          <div className={`border-t p-4 ${isWpAdmin ? 'border-[#292524]' : 'border-white/[0.06]'}`}>
            <button
              type="button"
              onClick={handleLogout}
              className={`flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 font-body text-sm transition-colors ${
                isWpAdmin
                  ? 'border-[#44403c] text-[#e7e5e4] hover:border-red-400/50 hover:bg-red-500/10 hover:text-red-300'
                  : 'border-white/[0.08] text-white/70 hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-300'
              }`}
            >
              <LogOut className="h-4 w-4 flex-shrink-0" />
              Выйти
            </button>
          </div>
        ) : (
          <div className={isWpAdmin ? 'border-t border-[#292524]' : 'border-t border-white/[0.06]'}>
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
                          isWpAdmin ? 'bg-[#94700f] text-white' : 'bg-[#d4af37]/20 text-[#d4af37]'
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
                  isWpAdmin ? 'border border-[#d6d3d1] bg-white text-[#292524]' : 'rounded-lg bg-[#0a0a0a] p-3'
                }`}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className={isWpAdmin ? 'text-[#57534e]' : 'text-gray-400'}>Profiles:</span>
                  <span className={`font-mono ${isWpAdmin ? 'text-[#1b1712]' : 'text-white'}`}>{profileCount}</span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={refreshData}
                    className={
                      isWpAdmin
                        ? 'flex flex-1 items-center justify-center gap-1 rounded border border-[#d6d3d1] bg-[#f6f2eb] px-2 py-1.5 text-[#292524] hover:bg-[#faf8f4]'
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
                        ? 'flex flex-1 items-center justify-center gap-1 rounded border border-[#dc2626] bg-[#fef2f2] px-2 py-1.5 text-[#dc2626] hover:bg-[#fee2e2]'
                        : 'flex flex-1 items-center justify-center gap-1 rounded bg-red-500/20 px-2 py-1.5 text-red-400 hover:bg-red-500/30'
                    }
                  >
                    <Trash2 className="h-3 w-3" /> Clear
                  </button>
                </div>
              </div>
              <div
                className={`max-h-48 space-y-1 overflow-y-auto p-2 font-mono text-xs ${
                  isWpAdmin ? 'border border-[#d6d3d1] bg-white' : 'rounded-lg bg-[#0a0a0a] p-2'
                }`}
              >
                {logs.length === 0 ? (
                  <div className={`py-4 text-center ${isWpAdmin ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>No logs</div>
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
                              ? 'text-[#dc2626]'
                              : 'text-red-400'
                            : log.type === 'success'
                              ? isWpAdmin
                                ? 'text-[#059669]'
                                : 'text-green-400'
                              : isWpAdmin
                                ? 'text-[#57534e]'
                                : 'text-gray-400'
                        }`}
                      >
                        <span className={isWpAdmin ? 'text-[#c9c4bc]' : 'text-gray-600'}>{log.timestamp}</span>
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
          <div className={`mt-auto border-t p-3 ${isWpAdmin ? 'border-[#292524]' : 'border-white/[0.06]'}`}>
            <Link
              href="/"
              title="На сайт"
              className={
                isWpAdmin
                  ? `flex items-center justify-center gap-2 rounded border border-[#d6d3d1] bg-[#f6f2eb] px-3 py-2 text-[12px] font-medium text-[#94700f] hover:border-[#94700f] hover:bg-white ${collapsed ? 'px-0' : ''}`
                  : `flex items-center justify-center gap-2 rounded-lg bg-[#d4af37]/10 px-4 py-2.5 text-sm font-medium text-[#d4af37] hover:bg-[#d4af37]/20 ${collapsed ? 'px-0' : ''}`
              }
            >
              <Home className="h-4 w-4 shrink-0" />
              {!collapsed && <span>На сайт</span>}
            </Link>
          </div>
        )}
      </aside>

      <div className={`flex min-h-dvh flex-col transition-all duration-200 ${
        isManager
          ? 'lg:ml-64'
          : collapsed
            ? 'lg:ml-14'
            : isWpAdmin ? 'lg:ml-56' : 'lg:ml-64'
      }`}>
        <header
          data-qa="dashboard-topbar"
          className={`sticky top-0 z-40 flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-5 ${
            isWpAdmin
              ? 'border-[#e7e5e4] bg-white/95 backdrop-blur-sm'
              : 'border-white/[0.06] bg-[#111110]/95 backdrop-blur-sm'
          }`}
        >
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Открыть меню"
            className={`rounded-md p-1.5 lg:hidden ${isWpAdmin ? 'text-[#44403c] hover:bg-[#f6f2eb]' : 'text-gray-300 hover:bg-white/[0.06]'}`}
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className={`font-display text-sm font-semibold ${isWpAdmin ? 'text-[#1b1712]' : 'text-[#f5f2ec]'}`}>
              {currentTitle}
            </span>
            <span className={`hidden rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide sm:inline ${
              isWpAdmin ? 'bg-[#f6f2eb] text-[#57534e]' : 'bg-white/[0.06] text-[#a8a29e]'
            }`}>
              {ROLE_LABELS[user?.role ?? ''] ?? user?.role}
            </span>
          </div>

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              data-qa="dashboard-theme-toggle"
              onClick={() => setTheme(isWpAdmin ? 'default' : 'wp-admin')}
              title={isWpAdmin ? 'Переключить на тёмную тему' : 'Переключить на светлую тему'}
              aria-label={isWpAdmin ? 'Переключить на тёмную тему' : 'Переключить на светлую тему'}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                isWpAdmin
                  ? 'border-[#e7e5e4] bg-[#faf8f4] text-[#44403c] hover:border-[#b8941f]/50 hover:bg-white'
                  : 'border-white/[0.08] bg-white/[0.03] text-gray-300 hover:border-[#d4af37]/40 hover:text-white'
              }`}
            >
              {isWpAdmin ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5 text-[#d4af37]" />}
              <span className="hidden md:inline">{isWpAdmin ? 'Тёмная' : 'Светлая'}</span>
            </button>

            <Link
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className={`hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors sm:inline-flex ${
                isWpAdmin ? 'text-[#57534e] hover:bg-[#f6f2eb] hover:text-[#1b1712]' : 'text-gray-400 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              Открыть сайт
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>

            {user?.email && (
              <span className={`hidden max-w-[180px] truncate border-l px-3 text-xs lg:inline ${
                isWpAdmin ? 'border-[#e7e5e4] text-[#57534e]' : 'border-white/[0.08] text-gray-400'
              }`}>
                {user.email}
              </span>
            )}
            <button
              type="button"
              onClick={handleLogout}
              title="Выйти"
              aria-label="Выйти"
              className={`rounded-lg p-1.5 transition-colors ${
                isWpAdmin ? 'text-[#57534e] hover:bg-red-50 hover:text-[#b91c1c]' : 'text-gray-400 hover:bg-red-500/10 hover:text-red-300'
              }`}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main
          className={
            isWpAdmin
              ? 'flex min-h-0 flex-1 flex-col bg-[#faf8f4] p-3 sm:p-4 lg:p-5'
              : 'flex min-h-0 flex-1 flex-col bg-[#0a0a0a] p-3 sm:p-4 lg:p-6 lg:pr-8'
          }
        >
          <div
            className={
              isWpAdmin
                ? 'mx-auto flex min-h-0 w-full max-w-[1800px] flex-1 flex-col border border-[#d6d3d1] bg-white p-5 shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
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
