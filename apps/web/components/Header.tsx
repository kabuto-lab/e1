'use client';

import { useState, useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Ban, Heart, Info, LayoutDashboard, LogIn, Sparkles, UserPlus } from 'lucide-react';
import Logo from '@/components/Logo';
import { MobileNavDrawer, MobileMenuTrigger } from '@/components/MobileNavDrawer';
import { useAuthOrGuest } from '@/components/AuthProvider';
import { useMassageMode } from '@/hooks/useMassageMode';
import { useFavoriteCount } from '@/hooks/useFavoriteCount';
import type { PublicMobileNavItem } from '@/lib/public-mobile-nav';

/** Основной режим: одно и то же меню на всех публичных страницах (главная и внутренние). */
const MAIN_NAV = [
  { href: '/models', label: 'Каталог' },
  { href: '/for-models', label: 'Для моделей' },
  { href: '/help', label: 'FAQ' },
  { href: '/contacts', label: 'Поддержка' },
] as const;

/** Массажный режим: свой короткий набор («Мастера», «Контакты»), без «Вопросов и ответов». */
const MASSAGE_NAV = [
  { href: '/', label: 'О нас' },
  { href: '/models', label: 'Мастера' },
  { href: '/contacts', label: 'Контакты' },
] as const;

export type SiteHeaderCrumb = { href?: string; label: string };

function SiteHeaderCrumbs({
  crumbs,
  hint,
  className,
}: {
  crumbs: SiteHeaderCrumb[];
  hint?: ReactNode;
  className?: string;
}) {
  if (!crumbs.length && !hint) return null;
  const lastIdx = crumbs.length - 1;
  const inner = (
    <>
      {crumbs.map((c, i) => {
        const isLast = i === lastIdx;
        const segmentRow = isLast
          ? 'flex min-w-0 flex-1 items-center gap-1.5'
          : 'flex shrink-0 items-center gap-1.5';
        const textCommon =
          'font-body text-[12px] font-medium leading-normal pub-text-2 transition-colors hover:opacity-100 whitespace-nowrap';
        const textLast = `${textCommon} min-w-0 flex-1 truncate`;
        const textMid = `${textCommon} shrink-0`;
        return (
          <span key={`${i}-${c.label}`} className={segmentRow}>
            <span className="shrink-0 pub-text-faint" aria-hidden>
              /
            </span>
            {c.href ? (
              <Link href={c.href} className={isLast ? textLast : textMid} title={isLast ? c.label : undefined}>
                {c.label}
              </Link>
            ) : (
              <span className={isLast ? textLast : textMid} title={isLast ? c.label : undefined}>
                {c.label}
              </span>
            )}
          </span>
        );
      })}
      {hint ? <span className="ml-1 min-w-0 shrink truncate whitespace-nowrap">{hint}</span> : null}
    </>
  );
  if (crumbs.length) {
    return (
      <nav
        className={`flex min-w-0 max-w-full flex-nowrap items-center gap-x-1.5 gap-y-1 ${className ?? ''}`}
        aria-label="Хлебные крошки"
      >
        {inner}
      </nav>
    );
  }
  return <div className={`flex min-w-0 max-w-full flex-nowrap items-center gap-x-1.5 ${className ?? ''}`}>{inner}</div>;
}

function HeaderWarningStrip() {
  const items = [
    { icon: Info, text: '18+ только для совершеннолетних пользователей' },
    { icon: Info, text: 'только эротический массаж' },
    { icon: Ban, text: 'интим-услуги запрещены' },
  ];
  return (
    <div className="pub-header-strip pointer-events-auto h-[var(--site-header-strip)]">
      <div className="mx-auto flex h-full max-w-[1280px] items-center gap-4 overflow-x-auto px-4 scrollbar-hide md:justify-center md:gap-8 md:px-8">
        {items.map(({ icon: Icon, text }) => (
          <span
            key={text}
            className="inline-flex shrink-0 items-center gap-1.5 font-body text-[9.5px] uppercase tracking-[0.05em] leading-none md:text-[10.5px]"
          >
            <Icon className="h-3.5 w-3.5 shrink-0 opacity-90" strokeWidth={2} aria-hidden />
            {text}
          </span>
        ))}
      </div>
    </div>
  );
}

function DesktopNav({
  items,
  onAnchor,
  pathname,
}: {
  items: readonly { href: string; label: string }[];
  onAnchor: (e: React.MouseEvent<HTMLAnchorElement>, href: string) => void;
  pathname: string;
}) {
  return (
    <nav className="flex flex-nowrap items-center gap-x-4 2xl:gap-x-5" aria-label="Основное меню">
      {items.map((link) => {
        const isActive = link.href === '/' ? pathname === '/' : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            onClick={(e) => onAnchor(e, link.href)}
            className={`font-body text-[12px] font-semibold uppercase leading-none tracking-[0.08em] transition-colors duration-200 focus:outline-none ${
              isActive ? 'pub-gold' : 'pub-text-2 pub-hover-text-gold'
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

function BrandLogo() {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="My Muse — на главную">
      <span className="pub-gold-soft pub-border-gold flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border md:h-10 md:w-10">
        <Sparkles className="pub-gold h-4.5 w-4.5 md:h-5 md:w-5" strokeWidth={1.8} aria-hidden />
      </span>
      <span className="flex flex-col justify-center">
        <Logo className="text-lg uppercase leading-none tracking-[0.06em] md:text-[20px]" />
        <span className="pub-text-muted mt-1 font-body text-[7.5px] font-medium uppercase leading-none tracking-[0.13em] md:text-[8.5px]">
          Все красивые модели
        </span>
      </span>
    </Link>
  );
}

function HeaderAction({
  href,
  icon: Icon,
  top,
  bottom,
  className = '',
  title,
}: {
  href: string;
  icon: typeof Heart;
  top: string;
  bottom: string;
  className?: string;
  title?: string;
}) {
  return (
    <Link
      href={href}
      title={title ?? `${top} ${bottom}`}
      className={`group items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--pub-gold-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/40 ${className}`}
    >
      <Icon
        className="pub-gold h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-105 md:h-[22px] md:w-[22px]"
        strokeWidth={1.8}
        aria-hidden
      />
      <span className="flex flex-col leading-tight">
        <span className="pub-text font-body text-[12px] font-semibold whitespace-nowrap">{top}</span>
        <span className="pub-text-muted font-body text-[10.5px] whitespace-nowrap tabular-nums">{bottom}</span>
      </span>
    </Link>
  );
}

export function Header({
  variant,
  segment,
  /** Слот справа от кнопки входа/кабинета (только md+), например правка анкеты для админа */
  afterLoginCta,
}: {
  variant: 'home' | 'page';
  segment?: { crumbs: SiteHeaderCrumb[]; hint?: ReactNode };
  afterLoginCta?: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();
  const { user, privateAreaHref } = useAuthOrGuest();
  const massage = useMassageMode();
  const favoriteCount = useFavoriteCount();
  const isStaffUser = Boolean(
    user && (user.role === 'admin' || user.role === 'manager' || user.role === 'moderator' || user.role === 'employee'),
  );
  const navItems = massage.enabled ? MASSAGE_NAV : MAIN_NAV;
  const mobileItems: PublicMobileNavItem[] | undefined = !massage.enabled
    ? [
        { href: '/models', label: 'Каталог', icon: 'models' },
        { href: '/for-models', label: 'Разместить анкету', icon: 'dashboard' },
        { href: '/help', label: 'FAQ', icon: 'help' },
        { href: '/contacts', label: 'Поддержка', icon: 'contacts' },
        { href: '/cabinet/favorites', label: 'Избранное', icon: 'heart' },
        { href: user ? privateAreaHref : '/login', label: user ? 'Личный кабинет' : 'Войти', icon: user ? 'home' : 'login' },
        ...(isStaffUser ? [{ href: '/cabinet', label: 'Кабинет', icon: 'dashboard' as const }] : []),
      ]
    : undefined;

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 24);
    fn();
    window.addEventListener('scroll', fn, { passive: true });
    return () => window.removeEventListener('scroll', fn);
  }, []);

  const handleAnchor = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!href.startsWith('/#')) return;
    const el = pathname === '/' ? document.querySelector(href.slice(1)) : null;
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: 'smooth' });
    setMenuOpen(false);
  };

  const crumbs = segment?.crumbs ?? [];
  const crumbHint = segment?.hint;
  const showCrumbs = variant === 'page' && (crumbs.length > 0 || Boolean(crumbHint));

  return (
    <div className="site-header-slot">
      <header className="pointer-events-none fixed inset-x-0 top-0 z-[100] w-full" data-site-header={variant}>
        <HeaderWarningStrip />

        <div
          className={`pub-header-bar pointer-events-auto border-b backdrop-blur-xl transition-shadow duration-300 ${
            scrolled ? 'shadow-[0_10px_30px_-18px_rgba(0,0,0,0.45)]' : ''
          }`}
        >
          <div className="mx-auto flex h-[var(--site-header-inner)] max-w-[1280px] items-center justify-between gap-3 px-4 md:px-8">
            {/* Логотип + меню (как в референсе: слева бренд, рядом разделы) */}
            <div className="flex min-w-0 items-center gap-5 xl:gap-6">
              <BrandLogo />
              {showCrumbs ? (
                <div className={`hidden min-w-0 flex-1 md:block ${crumbs.length > 1 ? 'max-w-[14rem] xl:max-w-[18rem]' : 'max-w-[10rem]'}`}>
                  <SiteHeaderCrumbs crumbs={crumbs} hint={crumbHint} />
                </div>
              ) : null}
              <div className="hidden shrink-0 xl:block">
                <DesktopNav items={navItems} onAnchor={handleAnchor} pathname={pathname} />
              </div>
            </div>

            {/* Правые действия в стиле референса: иконка + две строки */}
            <div className="flex shrink-0 items-center gap-1.5 md:gap-3">
              {!massage.enabled ? (
                <>
                  <HeaderAction
                    href="/for-models"
                    icon={UserPlus}
                    top="Разместить"
                    bottom="анкету"
                    className="hidden lg:inline-flex"
                  />
                  <HeaderAction
                    href={privateAreaHref}
                    icon={user ? LayoutDashboard : LogIn}
                    top={user ? (isStaffUser ? 'Панель' : 'Личный') : 'Вход для'}
                    bottom={user ? (isStaffUser ? 'управления' : 'кабинет') : 'моделей'}
                    className="hidden md:inline-flex"
                  />
                  <HeaderAction
                    href={user?.role === 'client' ? '/cabinet/favorites' : '/login'}
                    icon={Heart}
                    top="Избранное"
                    bottom={favoriteCount === null ? '…' : String(favoriteCount)}
                    className="inline-flex"
                    title={user?.role === 'client' ? 'Избранные анкеты' : 'Войдите, чтобы открыть избранное'}
                  />
                  {afterLoginCta ? <div className="hidden shrink-0 items-center md:flex">{afterLoginCta}</div> : null}
                </>
              ) : (
                <>
                  {!massage.enabled || isStaffUser ? (
                    <HeaderAction
                      href={privateAreaHref}
                      icon={user ? LayoutDashboard : LogIn}
                      top={user ? 'Панель' : 'Войти'}
                      bottom={user ? 'управления' : 'для персонала'}
                      className="hidden md:inline-flex"
                    />
                  ) : null}
                  {massage.catalogMode === 'closed' ? (
                    <HeaderAction
                      href="/contacts"
                      icon={LogIn}
                      top="Запросить"
                      bottom="доступ"
                      className="hidden md:inline-flex"
                    />
                  ) : null}
                </>
              )}
              <MobileMenuTrigger open={menuOpen} onClick={() => setMenuOpen((o) => !o)} className="xl:hidden" />
            </div>
          </div>
        </div>
      </header>

      <MobileNavDrawer open={menuOpen} onOpenChange={setMenuOpen} items={mobileItems} />
    </div>
  );
}
