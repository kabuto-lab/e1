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
  Radio,
  MessageSquare,
  BarChart3,
  Wallet,
  CalendarClock,
  Megaphone,
  Clock3,
  ExternalLink,
} from 'lucide-react';
import { formatMoneyRu } from '@/lib/format-date';

const NAV_SECTIONS: {
  title: string;
  items: { href: string; label: string; icon: React.ElementType; exact?: boolean }[];
}[] = [
  {
    title: 'Анкета',
    items: [
      { href: '/model/profile', label: 'Профиль', icon: User },
      { href: '/model/photos', label: 'Фото', icon: Images },
      { href: '/model/status', label: 'Статус', icon: Radio },
    ],
  },
  {
    title: 'Размещение и продвижение',
    items: [
      { href: '/model/wallet', label: 'Баланс', icon: Wallet },
      { href: '/model/placement', label: 'Размещение', icon: CalendarClock },
      { href: '/model/boosts', label: 'Продвижение', icon: Megaphone },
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
  const [walletSummary, setWalletSummary] = useState<{ balanceKopecks: number; hourBalance: number } | null>(null);

  // Бейдж непрочитанных диалогов и остаток баланса в шапке. Поллинг раз в 30с.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const load = async () => {
      try {
        const [convs, wallet] = await Promise.all([
          api.getConversations(),
          api.getMyWallet().catch(() => null),
        ]);
        if (!cancelled) {
          setUnreadMessagesCount(convs.filter((c) => c.unread).length);
          if (wallet) setWalletSummary({ balanceKopecks: wallet.balanceKopecks, hourBalance: wallet.hourBalance });
        }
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
            <span className="flex-1">Сообщения</span>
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
        {/* Верхняя шапка кабинета в стиле шапки сайта: лого + кликабельный баланс */}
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
            <Link href="/model" className="hidden items-baseline gap-2.5 lg:flex">
              <span className="text-lg"><Logo /></span>
              <span className="mc-text-faint font-body text-xs">Кабинет модели</span>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/model/wallet"
              data-qa-header-wallet
              title="Открыть баланс и банк часов"
              className="mc-pill mc-border mc-hover-gold flex items-center gap-2.5 rounded-full border px-3 py-1.5 transition-colors sm:px-3.5"
            >
              <Wallet className="mc-gold h-4 w-4 shrink-0" />
              <span data-qa-header-balance className="mc-text font-display text-sm font-bold tabular-nums">
                {walletSummary ? `${formatMoneyRu(walletSummary.balanceKopecks / 100)} ₽` : '…'}
              </span>
              <span className="mc-border mc-text-muted hidden items-center gap-1 border-l pl-2.5 font-body text-xs tabular-nums min-[420px]:inline-flex">
                <Clock3 className="h-3 w-3 mc-gold" />
                {walletSummary ? `${walletSummary.hourBalance} ч` : '…'}
              </span>
            </Link>
            <Link
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              title="Открыть сайт в новой вкладке"
              className="mc-text-muted mc-hover-gold-text hidden items-center gap-1.5 rounded-lg px-2 py-1.5 font-body text-xs transition-colors sm:inline-flex"
            >
              На сайт
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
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
