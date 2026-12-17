'use client';

import { useState, useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Logo from '@/components/Logo';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useAuth } from '@/components/AuthProvider';
import { api } from '@/lib/api-client';
import {
  User,
  Images,
  Settings,
  LogOut,
  Menu,
  X,
  Home,
  MessageSquare,
  BarChart3,
  CalendarClock,
} from 'lucide-react';

const NAV_SECTIONS: {
  title: string;
  items: { href: string; label: string; icon: React.ElementType; exact?: boolean }[];
}[] = [
  {
    title: 'Анкета',
    items: [
      { href: '/model/profile', label: 'Профиль', icon: User },
      { href: '/model/photos', label: 'Фото', icon: Images },
    ],
  },
  {
    title: 'Показ в каталоге',
    items: [
      { href: '/model/placement', label: 'Размещение', icon: CalendarClock },
    ],
  },
  {
    title: 'Аккаунт',
    items: [
      { href: '/model/stats', label: 'Статистика', icon: BarChart3 },
      { href: '/model/settings', label: 'Настройки', icon: Settings },
    ],
  },
];

function ModelShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  // Бейдж непрочитанных сообщений поддержки. Поллинг раз в 30с.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const load = async () => {
      try {
        const convs = await api.getConversations();
        if (!cancelled) setUnreadMessagesCount(convs.filter((c) => c.unread).length);
      } catch {
        if (!cancelled) setUnreadMessagesCount(0);
      }
    };
    load();
    const interval = setInterval(load, 30000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [user, pathname]);

  const linkClass = (active: boolean) =>
    `flex items-center gap-3 rounded-lg px-3.5 py-2.5 font-body text-sm font-medium transition-all ${
      active
        ? 'border border-[#d4af37]/25 bg-[#d4af37]/10 mc-gold'
        : 'mc-text-muted mc-hover-row hover:mc-text'
    }`;

  const messagesActive = (pathname ?? '').startsWith('/model/messages');
  const pageTitle = (() => {
    const p = pathname ?? '';
    if (p === '/model') return 'Главная';
    if (p.startsWith('/model/profile')) return 'Профиль';
    if (p.startsWith('/model/photos')) return 'Фото';
    if (p.startsWith('/model/placement')) return 'Размещение';
    if (p.startsWith('/model/stats')) return 'Статистика';
    if (p.startsWith('/model/messages')) return 'Поддержка';
    if (p.startsWith('/model/settings')) return 'Настройки';
    if (p.startsWith('/model/boosts')) return 'Продвижение';
    if (p.startsWith('/model/wallet')) return 'Баланс';
    if (p.startsWith('/model/status')) return 'Статус';
    return 'Кабинет модели';
  })();

  return (
    <div className="mc-page min-h-screen">
      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      ) : null}

      <aside
        className={`mc-surface mc-border fixed left-0 top-0 z-50 flex h-screen w-64 -translate-x-full flex-col border-r transition-transform duration-300 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : ''
        }`}
      >
        <div className="mc-border flex h-14 flex-shrink-0 items-center justify-between border-b px-5">
          <Link href="/" className="text-xl" onClick={() => setSidebarOpen(false)}>
            <Logo />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="mc-text-muted mc-hover-gold-text lg:hidden"
            aria-label="Закрыть меню"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          <Link
            href="/model"
            className={linkClass(pathname === '/model')}
            onClick={() => setSidebarOpen(false)}
          >
            <Home className="h-4.5 w-4.5 flex-shrink-0" />
            <span className="flex-1">Главная</span>
          </Link>

          {NAV_SECTIONS.map((section) => (
            <div key={section.title}>
              <p className="mc-text-faint mb-1.5 px-3.5 font-body text-[10px] font-semibold uppercase tracking-[0.1em]">
                {section.title}
              </p>
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const active = (pathname ?? '').startsWith(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={linkClass(active)}
                      onClick={() => setSidebarOpen(false)}
                    >
                      <item.icon className="h-4.5 w-4.5 flex-shrink-0" />
                      <span className="flex-1">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="mc-border space-y-1.5 border-t p-3">
          <Link
            href="/model/messages"
            className={linkClass(messagesActive)}
            onClick={() => setSidebarOpen(false)}
          >
            <MessageSquare className="h-4.5 w-4.5 flex-shrink-0" />
            <span className="flex-1">Поддержка</span>
            {unreadMessagesCount > 0 && (
              <span className="flex h-5 min-w-[1.25rem] flex-shrink-0 items-center justify-center rounded-full bg-[#d4af37] px-1 text-[10px] font-bold text-black">
                {unreadMessagesCount}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => logout()}
            className="mc-text-muted mc-hover-row flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 font-body text-sm font-medium transition-colors hover:text-red-400"
          >
            <LogOut className="h-4.5 w-4.5 flex-shrink-0" />
            Выйти
          </button>
        </div>
      </aside>

      <div className="lg:ml-64">
        <header className="mc-surface mc-border sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="mc-text-2 mc-hover-gold-text -ml-1 rounded-md p-1.5 lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Открыть меню"
            >
              <Menu className="h-5 w-5" />
            </button>
            <Link href="/model" className="flex items-baseline gap-2.5 lg:hidden">
              <span className="text-lg"><Logo /></span>
            </Link>
            <span data-qa-model-header-title className="mc-text hidden font-display text-sm font-semibold lg:inline">{pageTitle}</span>
          </div>
          <Link
            href="/"
            className="mc-text-muted mc-hover-gold-text font-body text-xs font-medium"
          >
            На сайт →
          </Link>
        </header>

        <main className="min-h-[calc(100dvh-3.5rem)] p-4 pt-5 sm:p-6">
          <div className="mx-auto max-w-[960px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

export default function ModelLayout({ children }: { children: ReactNode }) {
  return (
    <ProtectedRoute requiredRoles={['model']} redirectOnRoleMismatch="/login">
      <ModelShell>{children}</ModelShell>
    </ProtectedRoute>
  );
}
