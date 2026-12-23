'use client';

import { useState, useEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Ban, Heart, Info, LayoutDashboard, LogIn, SlidersHorizontal, UserPlus } from 'lucide-react';
import { CATALOG_FILTERS_STATE_EVENT, openCatalogFilters } from '@/lib/catalog-filters-drawer';
import Logo from '@/components/Logo';
import { CatalogCityButtons } from '@/components/CatalogCityButtons';
import { CitySwitcher } from '@/components/CitySwitcher';
import { MobileNavDrawer, MobileMenuTrigger } from '@/components/MobileNavDrawer';
import { useAuthOrGuest } from '@/components/AuthProvider';
import { useMassageMode } from '@/hooks/useMassageMode';
import { openSupportChat } from '@/lib/support-chat-api';
import { useFavoriteCount } from '@/hooks/useFavoriteCount';
import type { PublicMobileNavItem } from '@/lib/public-mobile-nav';

/** Массажный режим: свой короткий набор («Мастера», «Поддержка»), без «Вопросов и ответов». */
const MASSAGE_NAV = [
  { href: '/', label: 'О нас' },
  { href: '/#catalog', label: 'Мастера' },
  { href: '#support', label: 'Поддержка', action: 'support' },
] as const;

function HeaderWarningStrip() {
  const items = [
    { icon: Info, text: <>18+ только для совершеннолетних<span className="max-md:hidden"> пользователей</span></>, key: '18+' },
    { icon: Info, text: 'только массаж', key: 'массаж' },
    { icon: Ban, text: 'интим-услуги запрещены', key: 'запрет' },
  ];
  return (
    <div className="pub-header-strip pointer-events-auto h-[var(--site-header-strip)]">
      <div className="mx-auto grid h-full max-w-[1280px] grid-cols-3 items-center gap-1.5 px-2 md:flex md:justify-center md:gap-8 md:px-8">
        {items.map(({ icon: Icon, text, key }) => (
          <span
            key={key}
            className="inline-flex min-w-0 items-center justify-center gap-1 text-center font-body text-[8.5px] uppercase leading-[1.15] tracking-[0.02em] min-[390px]:text-[9px] md:gap-1.5 md:text-[10.5px] md:leading-none md:tracking-[0.05em]"
          >
            <Icon className="h-3 w-3 shrink-0 opacity-90 min-[390px]:h-3.5 min-[390px]:w-3.5" strokeWidth={2} aria-hidden />
            <span>{text}</span>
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
  items: readonly { href: string; label: string; action?: 'support' }[];
  onAnchor: (e: React.MouseEvent<HTMLAnchorElement>, href: string) => void;
  pathname: string;
}) {
  return (
    <nav className="flex flex-nowrap items-center gap-x-4 2xl:gap-x-5" aria-label="Основное меню">
      {items.map((link) => {
        const isActive =
          link.href === '/#catalog'
            ? pathname === '/' || pathname.startsWith('/models')
            : link.href === '/'
              ? pathname === '/'
              : pathname.startsWith(link.href);
        return (
          link.action === 'support' ? (
            <button
              key={link.label}
              type="button"
              onClick={openSupportChat}
              className="pub-text-2 pub-hover-text-gold font-body text-[12px] font-semibold uppercase leading-none tracking-[0.08em] transition-colors duration-200 focus:outline-none"
            >
              {link.label}
            </button>
          ) : (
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
          )
        );
      })}
    </nav>
  );
}

function BrandLogo() {
  return (
    <Link href="/" className="flex shrink-0 cursor-pointer items-baseline gap-2" aria-label="My Muse — на главную">
      <span className="h-1.5 w-1.5 shrink-0 self-center rounded-full bg-[#d4af37]" aria-hidden />
      <span className="hidden min-[360px]:inline md:inline">
        <Logo className="text-base uppercase leading-none tracking-[0.05em] min-[360px]:text-lg md:text-[20px]" />
      </span>
    </Link>
  );
}

function HeaderAction({
  href,
  onClick,
  icon: Icon,
  top,
  bottom,
  className = '',
  title,
}: {
  href?: string;
  onClick?: () => void;
  icon: typeof Heart;
  top: string;
  bottom: string;
  className?: string;
  title?: string;
}) {
  const inner = (
    <>
      <Icon
        className="pub-gold h-5 w-5 shrink-0 transition-transform duration-200 group-hover:scale-105 md:h-[22px] md:w-[22px]"
        strokeWidth={1.8}
        aria-hidden
      />
      <span className="flex flex-col items-start text-left leading-tight">
        <span className="pub-text block whitespace-nowrap text-left font-body text-[12px] font-semibold">{top}</span>
        <span className="pub-text-muted block whitespace-nowrap text-left font-body text-[10.5px] tabular-nums">{bottom}</span>
      </span>
    </>
  );
  const cls = `group items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--pub-gold-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/40 ${className}`;
  const label = title ?? `${top} ${bottom}`;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} title={label} className={cls}>
        {inner}
      </button>
    );
  }
  return (
    <Link href={href ?? '/'} title={label} className={cls}>
      {inner}
    </Link>
  );
}

export function Header({
  variant,
  /** Слот справа от кнопки входа/кабинета (только md+), например правка анкеты для админа */
  afterLoginCta,
}: {
  variant: 'home' | 'page';
  afterLoginCta?: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [scrollHidden, setScrollHidden] = useState(false);
  const lastScrollY = useRef(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pathname = usePathname();
  const { user, privateAreaHref } = useAuthOrGuest();
  const massage = useMassageMode();
  const favoriteCount = useFavoriteCount();
  const [activeFiltersCount, setActiveFiltersCount] = useState(0);
  const isStaffUser = Boolean(
    user && (user.role === 'admin' || user.role === 'manager' || user.role === 'moderator' || user.role === 'employee'),
  );
  const navItems = massage.enabled ? MASSAGE_NAV : [];
  const mobileItems: PublicMobileNavItem[] | undefined = !massage.enabled
    ? [
        { href: '/#catalog', label: 'Каталог', icon: 'models' },
        { href: '/for-models', label: 'Разместить анкету', icon: 'dashboard' },
        { href: '/help', label: 'FAQ', icon: 'help' },
        { href: '#support', label: 'Поддержка', icon: 'contacts', action: 'support' },
        { href: '/favorites', label: 'Избранное', icon: 'heart' },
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

  // На страницах с сабхедером разделов (CatalogSectionsBar) шапка НЕ фиксирована:
  // она уездает со скроллом вверх естественно, а sticky-бар прилипает к верху.
  const [sectionsBar, setSectionsBar] = useState(false);
  useEffect(() => {
    const sync = () => setSectionsBar(document.documentElement.dataset.sectionsBar === '1');
    sync();
    window.addEventListener('sections-bar-present', sync);
    return () => window.removeEventListener('sections-bar-present', sync);
  }, []);

  // Мобильная шапка: скрывается при скролле вниз (с небольшой задержкой), появляется при скролле вверх.
  useEffect(() => {
    lastScrollY.current = window.scrollY;
    const clearHideTimer = () => {
      if (hideTimer.current) {
        clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
    };
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastScrollY.current;
      // Со страницами, где есть сабхедер, шапка уезжает сама (absolute) — прятать не надо.
      // Иначе прячем только на мобильных.
      const barPresent = document.documentElement.dataset.sectionsBar === '1';
      const canHide = !barPresent && window.innerWidth < 768;
      if (!canHide || y < 72) {
        clearHideTimer();
        setScrollHidden(false);
        lastScrollY.current = y;
        return;
      }
      if (delta > 4) {
        if (!hideTimer.current) {
          hideTimer.current = setTimeout(() => {
            setScrollHidden(true);
            hideTimer.current = null;
          }, 140);
        }
      } else if (delta < -4) {
        clearHideTimer();
        setScrollHidden(false);
      }
      lastScrollY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearHideTimer();
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    const onFilters = (e: Event) => setActiveFiltersCount(Number((e as CustomEvent<number>).detail) || 0);
    window.addEventListener(CATALOG_FILTERS_STATE_EVENT, onFilters);
    return () => window.removeEventListener(CATALOG_FILTERS_STATE_EVENT, onFilters);
  }, []);

  const handleAnchor = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!href.startsWith('/#')) return;
    const el = pathname === '/' ? document.querySelector(href.slice(1)) : null;
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: 'smooth' });
    window.history.replaceState(null, '', href);
    setMenuOpen(false);
  };

  return (
    <div className="site-header-slot">
      <header
        className={`pointer-events-none inset-x-0 top-0 z-[100] w-full transition-transform duration-300 ease-out ${
          sectionsBar ? 'absolute' : 'fixed'
        } ${scrollHidden && !menuOpen ? '-translate-y-full' : 'translate-y-0'}`}
        data-site-header={variant}
      >
        <HeaderWarningStrip />

        <div
          className={`pub-header-bar pointer-events-auto border-b backdrop-blur-xl transition-shadow duration-300 ${
            scrolled ? 'shadow-[0_10px_30px_-18px_rgba(0,0,0,0.45)]' : ''
          }`}
        >
          <div className="relative mx-auto flex h-[var(--site-header-inner)] max-w-[1280px] items-center justify-between gap-3 px-4 md:grid md:grid-cols-[1fr_auto_1fr] md:px-8">
            {/* Слева: бургер + логотип + выбор города (на десктопе — компактные кнопки городов) */}
            <div className="flex min-w-0 flex-1 items-center gap-2 md:flex-none md:justify-start md:gap-3">
              <MobileMenuTrigger open={menuOpen} onClick={() => setMenuOpen((o) => !o)} className="md:hidden" />
              {!massage.enabled ? (
                <>
                  <div className="lg:hidden">
                    <CitySwitcher variant="headerAction" />
                  </div>
                  <CatalogCityButtons className="hidden lg:flex" />
                </>
              ) : null}
              <div className="md:hidden">
                <BrandLogo />
              </div>
              {navItems.length > 0 ? (
                <div className="hidden shrink-0 lg:block">
                  <DesktopNav items={navItems} onAnchor={handleAnchor} pathname={pathname} />
                </div>
              ) : null}
            </div>

            {/* Центр: логотип на десктопе */}
            <div className="hidden md:flex md:justify-center">
              <BrandLogo />
            </div>

            {/* Справа: «Разместить анкету», вход/кабинет, избранное (на мобиле — фильтры) */}
            <div className="flex shrink-0 items-center gap-1.5 md:justify-end md:gap-2.5">
              {!massage.enabled ? (
                <>
                  <button
                    type="button"
                    data-qa-open-filters
                    onClick={openCatalogFilters}
                    aria-label={activeFiltersCount > 0 ? `Фильтры каталога (активно: ${activeFiltersCount})` : 'Фильтры каталога'}
                    title="Фильтры каталога"
                    className="pub-border pub-pill relative inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors hover:border-[#d4af37]/50 md:hidden"
                  >
                    <SlidersHorizontal className="pub-gold h-4.5 w-4.5" strokeWidth={2} aria-hidden />
                    {activeFiltersCount > 0 ? (
                      <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#d4af37] px-1 text-[9px] font-bold text-black">
                        {activeFiltersCount}
                      </span>
                    ) : null}
                  </button>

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
                    href="/favorites"
                    icon={Heart}
                    top="Избранное"
                    bottom={favoriteCount === null ? '…' : String(favoriteCount)}
                    className="hidden md:inline-flex"
                    title="Избранные анкеты"
                  />
                  {afterLoginCta ? <div className="hidden shrink-0 items-center md:flex">{afterLoginCta}</div> : null}
                </>
              ) : (
                <>
                  {isStaffUser ? (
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
                      onClick={openSupportChat}
                      icon={LogIn}
                      top="Запросить"
                      bottom="доступ"
                      className="hidden md:inline-flex"
                    />
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      <MobileNavDrawer open={menuOpen} onOpenChange={setMenuOpen} items={mobileItems} />
    </div>
  );
}
