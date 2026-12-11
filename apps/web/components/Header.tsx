'use client';

import { useState, useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Logo from '@/components/Logo';
import { MobileNavDrawer, MobileMenuTrigger } from '@/components/MobileNavDrawer';
import { useAuthOrGuest } from '@/components/AuthProvider';
import { useMassageMode } from '@/hooks/useMassageMode';
import { CitySwitcher } from '@/components/CitySwitcher';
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
          ? 'flex min-w-0 flex-1 items-center gap-2'
          : 'flex shrink-0 items-center gap-2';
        const textCommon =
          'font-body text-[13px] font-bold leading-normal pub-text-2 transition-colors hover:opacity-100 md:text-[14px] whitespace-nowrap';
        /* flex-1 min-w-0 + truncate: полный текст, пока есть место; «…» только когда ряд сжат (до отступа под бургер) */
        const textLast = `${textCommon} min-w-0 flex-1 truncate`;
        const textMid = `${textCommon} shrink-0`;
        return (
          <span key={`${i}-${c.label}`} className={segmentRow}>
            <span className="shrink-0 font-light text-white/35" aria-hidden>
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
      {hint ? (
        <span className="ml-1 min-w-0 max-w-[32%] shrink truncate whitespace-nowrap md:max-w-[min(12rem,40vw)]">
          {hint}
        </span>
      ) : null}
    </>
  );
  if (crumbs.length) {
    return (
      <nav
        className={`flex min-w-0 max-w-full flex-nowrap items-center gap-x-2 gap-y-1 ${className ?? ''}`}
        aria-label="Хлебные крошки"
      >
        {inner}
      </nav>
    );
  }
  return (
    <div className={`flex min-w-0 max-w-full flex-nowrap items-center gap-x-2 gap-y-1 ${className ?? ''}`}>{inner}</div>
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
    <nav
      className="site-header-capsule-nav flex flex-nowrap items-center justify-center gap-x-4 md:gap-x-5"
      aria-label="Основное меню"
    >
      {items.map((link) => {
        const isActive = link.href === '/' ? pathname === '/' : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            onClick={(e) => onAnchor(e, link.href)}
            className={`site-header-nav-link font-body text-[13px] font-medium uppercase leading-none tracking-[0.12em] transition-colors duration-200 focus:outline-none ${
              isActive
                ? 'pub-gold site-header-nav-link--active'
                : 'pub-text-2 pub-hover-text-gold'
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Header({
  variant,
  segment,
  /** Слот справа от золотой кнопки «Войти» / «Вход» (только md+), вне капсулы меню */
  afterLoginCta,
  /** Переключатель городов каталога (Москва / Петербург / Сочи) — на публичных страницах моделей */
  showCitySwitcher = false,
}: {
  variant: 'home' | 'page';
  segment?: { crumbs: SiteHeaderCrumb[]; hint?: ReactNode };
  afterLoginCta?: ReactNode;
  showCitySwitcher?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();
  const { user, privateAreaHref, privateAreaLabel } = useAuthOrGuest();
  const massage = useMassageMode();
  const isStaffUser = Boolean(
    user && (user.role === 'admin' || user.role === 'manager' || user.role === 'moderator' || user.role === 'employee'),
  );
  const navItems = massage.enabled ? MASSAGE_NAV : MAIN_NAV;
  const mobileItems: PublicMobileNavItem[] | undefined = !massage.enabled
    ? [
        { href: '/models', label: 'Каталог', icon: 'models' },
        { href: '/for-models', label: 'Для моделей', icon: 'dashboard' },
        { href: '/help', label: 'FAQ', icon: 'help' },
        { href: '/contacts', label: 'Поддержка', icon: 'contacts' },
        { href: user ? privateAreaHref : '/login', label: user ? 'Личный кабинет' : 'Войти', icon: user ? 'home' : 'login' },
        /* Сотрудникам — вторая кнопка, как на десктопе в шапке: «Кабинет» → /cabinet */
        ...(isStaffUser ? [{ href: '/cabinet', label: 'Кабинет', icon: 'dashboard' as const }] : []),
      ]
    : undefined;

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 48);
    fn();
    window.addEventListener('scroll', fn, { passive: true });
    return () => window.removeEventListener('scroll', fn);
  }, []);

  const handleAnchor = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!href.startsWith('/#')) return;
    const el = pathname === '/' ? document.querySelector(href.slice(1)) : null;
    if (!el) return; // не на главной — обычный переход на /#якорь
    e.preventDefault();
    el.scrollIntoView({ behavior: 'smooth' });
    setMenuOpen(false);
  };

  const crumbs = segment?.crumbs ?? [];
  const crumbHint = segment?.hint;

  const showMobileCrumbs = crumbs.length > 0 || Boolean(crumbHint);

  const leftCluster = (
    <div className="relative z-[11] flex min-w-0 flex-1 items-center md:gap-3">
      <div
        className={`site-header-mobile-brand-capsule xl:hidden ${
          showCitySwitcher && !massage.enabled ? 'site-header-mobile-brand-capsule--with-city' : ''
        }`}
      >
        <Link href="/" className="-translate-y-px shrink-0 text-xl leading-none" aria-label="На главную">
          <Logo />
        </Link>
        {showMobileCrumbs ? (
          <div className="min-w-0 flex-1 overflow-hidden">
            <SiteHeaderCrumbs crumbs={crumbs} hint={crumbHint} className="items-center" />
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <div className="site-header-slot">
      <header
        className={`pointer-events-none fixed inset-x-0 top-0 z-[100] w-full shadow-none border-b transition-[background,border-color] duration-300 ease-out ${
          scrolled
            ? 'pub-header-bar backdrop-blur-xl border-b'
            : 'bg-transparent border-transparent'
        }`}
        data-site-header={variant}
      >
        <div className="pointer-events-auto mx-auto flex h-[var(--site-header-height)] max-w-[1200px] items-center px-[20px]">
          <div className="relative flex w-full items-center justify-between gap-3">
            {leftCluster}

            {/* До xl шапка — мобильная: капсула с лого и крошками слева, бургер справа (меню и CTA в дровере).
                Ряд с логотипом, капсулой меню и кнопками — только с xl. */}
            <div className="pointer-events-none absolute inset-x-0 top-0 bottom-0 z-[9] hidden items-center justify-center xl:flex">
              {/* Ширина ряда ≈ контентная зона под max-w-[1200px]; раньше max 58rem + капсула max 42rem сжимали меню и включали flex-wrap */}
              <div className="pointer-events-auto flex w-full max-w-full items-center justify-center gap-2 md:gap-4 lg:gap-5">
                <Link
                  href="/"
                  className="site-header-capsule-logo mt-[6px] hidden shrink-0 items-center leading-none text-xl md:inline-flex md:-translate-y-[4px] md:text-2xl"
                  aria-label="На главную"
                >
                  <Logo />
                </Link>
                <div className={`hidden min-w-0 max-w-[min(46vw,14rem)] shrink md:block lg:max-w-[min(40vw,20rem)] ${crumbs.length <= 1 && !crumbHint ? 'xl:max-2xl:hidden' : ''}`}>
                  <SiteHeaderCrumbs crumbs={crumbs} hint={crumbHint} />
                </div>
                {/* Меню в шапке показываем только с xl: ниже 1280px ряд не помещается вместе с CTA-кнопками,
                    и меню уезжает в бургер (MobileNavDrawer), который виден до xl включительно. */}
                {showCitySwitcher && !massage.enabled ? (
                  <div className="shrink-0">
                    <CitySwitcher variant="header" defaultCity="" syncUrl breakpoint="md" />
                  </div>
                ) : null}
                <div className="hidden shrink-0 xl:block">
                  <div className="site-header-nav-capsule shrink-0 !pt-[16px]">
                    <DesktopNav items={navItems} onAnchor={handleAnchor} pathname={pathname} />
                  </div>
                </div>
                <div className="hidden shrink-0 items-center gap-2 md:flex">
                  {/* ТЗ массажного режима: кнопку «Войти» для гостей убрать (§1). Но если персонал уже
                      залогинен (admin/manager/moderator), «Панель» остаётся — это не публичное
                      приглашение войти, а быстрый доступ для тех, кто уже авторизован. */}
                  {!massage.enabled || isStaffUser ? (
                    <Link
                      href={privateAreaHref}
                      className="site-header-cta-enter inline-flex !pt-[10px]"
                    >
                      <span className="site-header-cta-enter__label">{!massage.enabled ? (user ? 'Личный кабинет' : 'Войти') : privateAreaLabel}</span>
                    </Link>
                  ) : null}
                  {/* Закрытый каталог массажного режима: та же кнопка, что и на /models, только в шапке. */}
                  {massage.enabled && massage.catalogMode === 'closed' ? (
                    <Link href="/contacts" className="site-header-cta-enter inline-flex !pt-[10px]">
                      <span className="site-header-cta-enter__label">Запросить доступ</span>
                    </Link>
                  ) : null}
                  {/* Материал — как у .btn-secondary (тёмная капсула с золотой рамкой),
                      размер — под шапку: по высоте совпадает с соседней золотой кнопкой. */}
                  {!massage.enabled && isStaffUser ? (
                    <Link href="/cabinet" className="btn-secondary !min-h-0 !px-5 !py-2">
                      <span className="site-header-cta-enter__label">Кабинет</span>
                    </Link>
                  ) : null}
                  {afterLoginCta ? <div className="flex shrink-0 items-center">{afterLoginCta}</div> : null}
                </div>
              </div>
            </div>

            {/* max-xl: shrink-0 — только ширина кнопки; иначе flex-1 делил шапку пополам и крошки усечены «раньше» бургера. До xl бургер — единственный доступ к меню. */}
            <div className="relative z-[11] flex shrink-0 items-center justify-end gap-2 md:flex-1">
              {showCitySwitcher && !massage.enabled ? (
                <div className="xl:hidden">
                  <CitySwitcher variant="header" defaultCity="" syncUrl allowAll breakpoint="xl" />
                </div>
              ) : null}
              <MobileMenuTrigger open={menuOpen} onClick={() => setMenuOpen((o) => !o)} />
            </div>
          </div>
        </div>
      </header>

      <MobileNavDrawer open={menuOpen} onOpenChange={setMenuOpen} items={mobileItems} />
    </div>
  );
}
