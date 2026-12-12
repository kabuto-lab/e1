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
  LifeBuoy,
  Wallet,
  CalendarClock,
  Megaphone,
} from 'lucide-react';
import { openSupportChat } from '@/lib/support-chat-api';

const NAV: { href: string; label: string; icon: React.ElementType; exact?: boolean }[] = [
  { href: '/model', label: 'Главная', icon: Home, exact: true },
  { href: '/model/profile', label: 'Профиль', icon: User },
  { href: '/model/wallet', label: 'Баланс', icon: Wallet },
  { href: '/model/placement', label: 'Размещение', icon: CalendarClock },
  { href: '/model/boosts', label: 'Продвижение', icon: Megaphone },
  { href: '/model/photos', label: 'Фото', icon: Images },
  { href: '/model/status', label: 'Статус', icon: Radio },
  { href: '/model/stats', label: 'Статистика', icon: BarChart3 },
  { href: '/model/messages', label: 'Сообщения', icon: MessageSquare },
  { href: '/model/settings', label: 'Настройки', icon: Settings },
];

function ModelShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);

  // Бейдж в сайдбаре — непрочитанные диалоги. Поллинг раз в 30с.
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
  }, [user]);

  const badgeCountForHref: Record<string, number> = {
    '/model/messages': unreadMessagesCount,
  };

  const linkClass = (active: boolean) =>
    `flex items-center gap-3 rounded-lg px-4 py-3 font-body text-sm font-medium transition-all ${
      active
        ? 'border border-[#d4af37]/20 bg-[#d4af37]/10 text-[#d4af37]'
        : 'text-gray-400 hover:bg-[#262626] hover:text-white'
    }`;

  return (
    <div className="min-h-screen bg-[#0a0a0a]">
      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      ) : null}

      <aside
        className={`fixed left-0 top-0 z-50 flex h-screen w-64 -translate-x-full flex-col border-r border-white/[0.06] bg-[#141414] transition-transform duration-300 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : ''
        }`}
      >
        <div className="flex h-14 flex-shrink-0 items-center justify-between border-b border-white/[0.06] px-6">
          <Link href="/" className="text-xl" onClick={() => setSidebarOpen(false)}>
            <Logo />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="text-gray-400 hover:text-white lg:hidden"
            aria-label="Закрыть меню"
          >
            <X className="h-5 w-5" />
          </button>
        </div>


        <nav className="flex-1 space-y-1 overflow-y-auto px-4 py-4">
          {NAV.map((item) => {
            const active = item.exact
              ? pathname === item.href
              : (pathname ?? '').startsWith(item.href);
            const badgeCount = badgeCountForHref[item.href] ?? 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={linkClass(active)}
                onClick={() => setSidebarOpen(false)}
              >
                <item.icon className="h-5 w-5 flex-shrink-0" />
                <span className="flex-1">{item.label}</span>
                {badgeCount > 0 && (
                  <span className="flex h-5 min-w-[1.25rem] flex-shrink-0 items-center justify-center rounded-full bg-[#d4af37] px-1 text-[10px] font-bold text-black">
                    {badgeCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.06] p-4">
          <p className="mb-3 truncate font-body text-xs text-white/35" title={user?.email ?? ''}>
            {user?.email}
          </p>
          <button
            type="button"
            onClick={() => logout()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.08] px-4 py-2.5 font-body text-sm text-white/70 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-300"
          >
            <LogOut className="h-4 w-4" />
            Выйти
          </button>
          <button
            type="button"
            onClick={() => { setSidebarOpen(false); openSupportChat(); }}
            className="mb-2 flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.08] px-4 py-2.5 font-body text-sm text-white/70 transition-colors hover:border-[#d4af37]/30 hover:text-[#d4af37]"
          >
            <LifeBuoy className="h-4 w-4" />
            Поддержка
          </button>
          <Link
            href="/"
            className="mt-3 flex items-center justify-center gap-2 rounded-lg bg-[#d4af37]/10 px-4 py-2.5 text-sm font-medium text-[#d4af37] hover:bg-[#d4af37]/20"
            onClick={() => setSidebarOpen(false)}
          >
            <Home className="h-4 w-4" />
            На сайт
          </Link>
        </div>
      </aside>

      <button
        type="button"
        className="fixed left-2 top-2 z-[45] rounded-md bg-[#141414] p-2 text-gray-300 shadow-md hover:text-white lg:hidden"
        onClick={() => setSidebarOpen(true)}
        aria-label="Открыть меню"
      >
        <Menu className="h-6 w-6" />
      </button>

      <div className="lg:ml-64">
        {/* pb-24/lg:pb-28 — запас снизу под плавающую кнопку «Поддержка» (~74px), чтобы не перекрывала «Далее» в мастере */}
        <main className="min-h-dvh p-4 pb-24 pt-14 lg:p-6 lg:pb-28 lg:pt-6">
          <div className="mx-auto max-w-[900px]">{children}</div>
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
