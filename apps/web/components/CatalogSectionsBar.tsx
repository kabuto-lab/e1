'use client';

/**
 * Липкая панель разделов под шапкой (по мотивам референса don-net): крупные пункты
 * капсом без «пилюль», активный — золотым; справа кнопка фильтров со счётчиком.
 * Разделы — отдельные роуты: Главная `/`, Все `/catalog`, В смене `/shift`,
 * Свежачок `/fresh`, Журнал `/articles`. На страницах каталога «Фильтры» открывает
 * дравер сразу, на прочих — ведёт на /catalog?filters=1.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Home, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { apiUrl } from '@/lib/api-url';

export type CatalogSectionKey = 'all' | 'shift' | 'fresh' | 'journal';

export function CatalogSectionsBar({
  totalCount,
  city,
  activeFilterCount = 0,
  onOpenFilters,
  onResetFilters,
}: {
  /** Счётчик «Все»; если не передан (страницы журнала), подгружается один раз с API. */
  totalCount?: number;
  /** Город каталога: счётчик «Все» считается по городу, но без прочих фильтров. */
  city?: string;
  activeFilterCount?: number;
  onOpenFilters?: () => void;
  onResetFilters?: () => void;
}) {
  const [fetchedTotal, setFetchedTotal] = useState<number | null>(null);
  const pathname = usePathname();

  // Пока бар на странице, шапка не зафиксирована — она уезжает вместе со скроллом,
  // прилипает только сабхедер. Флаг на <html> + событие, читает Header.
  useEffect(() => {
    document.documentElement.dataset.sectionsBar = '1';
    window.dispatchEvent(new Event('sections-bar-present'));
    return () => {
      delete document.documentElement.dataset.sectionsBar;
      window.dispatchEvent(new Event('sections-bar-present'));
    };
  }, []);

  useEffect(() => {
    if (totalCount !== undefined) return;
    let cancelled = false;
    const qs = city?.trim() ? `?limit=1&city=${encodeURIComponent(city.trim())}` : '?limit=1';
    fetch(apiUrl(`/models${qs}`))
      .then((res) => {
        const header = res.headers.get('X-Total-Count');
        if (!cancelled && header) setFetchedTotal(parseInt(header, 10));
      })
      .catch(() => { /* счётчик не критичен */ });
    return () => { cancelled = true; };
  }, [totalCount, city]);

  const total = totalCount ?? fetchedTotal;

  // Активный раздел определяется роутом: главная (/) — активен только домик,
  // /catalog — «Все», /shift — «В смене», /fresh — «Свежачок», /articles — «Журнал».
  const active: CatalogSectionKey | null =
    pathname === '/catalog'
      ? 'all'
      : pathname === '/shift'
        ? 'shift'
        : pathname === '/fresh'
          ? 'fresh'
          : pathname === '/articles'
            ? 'journal'
            : null;
  const homeActive = pathname === '/';
  // На страницах каталога «Фильтры» — кнопка (дравер сразу), на прочих — ссылка.
  const onCatalogPage = pathname === '/' || pathname === '/catalog' || pathname === '/shift' || pathname === '/fresh';

  const itemCls = (isActive: boolean) =>
    `order-2 inline-flex shrink-0 items-center gap-2 py-2 font-body text-[15px] font-bold uppercase tracking-[0.08em] transition-colors md:order-none md:text-[17px] ${
      isActive ? 'pub-gold' : 'pub-text-2 hover:text-[#d4af37]'
    }`;

  const filtersCls =
    'pub-border pub-card pub-text-2 hover:border-[#d4af37]/50 hover:text-[#d4af37] relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors';

  const filtersIcon = (
    <>
      <SlidersHorizontal className="h-5 w-5" strokeWidth={2} aria-hidden />
      {activeFilterCount > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#d4af37] px-1 text-[10px] font-bold text-black">
          {activeFilterCount}
        </span>
      ) : null}
    </>
  );

  return (
    <div
      className="pub-border pub-surface sticky top-0 z-30 mb-5 w-screen border-y"
      style={{ marginLeft: 'calc(50% - 50vw)' }}
      data-qa="catalog-sections-bar"
    >
      <div className="mx-auto flex max-w-[1080px] items-center justify-center px-4 py-1.5 md:px-8">
        <div
          className="flex min-w-0 items-center justify-[safe_center] gap-6 overflow-x-auto [scrollbar-width:none] md:gap-8 [&::-webkit-scrollbar]:hidden"
          role="navigation"
          aria-label="Разделы каталога"
        >
        <Link
          href="/"
          aria-label="Главная"
          aria-current={homeActive ? 'page' : undefined}
          className={`shrink-0 rounded-full p-1.5 transition-colors ${
            homeActive ? 'pub-gold bg-[#d4af37]/10' : 'pub-text-2 hover:text-[#d4af37]'
          }`}
          data-qa="section-home"
        >
          <Home className="h-[22px] w-[22px] md:h-6 md:w-6" strokeWidth={2} aria-hidden />
        </Link>

        <Link
          href="/catalog"
          aria-current={active === 'all' ? 'page' : undefined}
          className={itemCls(active === 'all')}
          data-qa="section-all"
        >
          Все
          {total != null ? (
            <span className="pub-text-faint text-[11px] font-semibold tabular-nums md:text-xs">{total}</span>
          ) : null}
        </Link>

        <Link
          href="/shift"
          aria-current={active === 'shift' ? 'page' : undefined}
          className={itemCls(active === 'shift')}
          data-qa="section-shift"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px] shadow-emerald-500/70" aria-hidden />
          В смене
        </Link>

        <Link
          href="/fresh"
          aria-current={active === 'fresh' ? 'page' : undefined}
          className={itemCls(active === 'fresh')}
          data-qa="section-fresh"
        >
          Свежачок
        </Link>

        <Link
          href="/articles"
          aria-current={active === 'journal' ? 'page' : undefined}
          className={itemCls(active === 'journal')}
          data-qa="section-journal"
        >
          Журнал
        </Link>

        {activeFilterCount > 0 && onResetFilters ? (
          <button
            type="button"
            onClick={onResetFilters}
            className="pub-text-muted order-2 inline-flex shrink-0 items-center gap-1.5 py-2 font-body text-xs uppercase tracking-wide transition-colors hover:text-[#d4af37] md:order-none"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            Сбросить ({activeFilterCount})
          </button>
        ) : null}

          {onCatalogPage && onOpenFilters ? (
            <button
              type="button"
              data-qa-open-filters
              onClick={onOpenFilters}
              className={`${filtersCls} order-1 md:order-none`}
              aria-label={activeFilterCount > 0 ? `Все фильтры (активно: ${activeFilterCount})` : 'Все фильтры'}
            >
              {filtersIcon}
            </button>
          ) : (
            <Link href="/catalog?filters=1" data-qa-open-filters className={`${filtersCls} order-1 md:order-none`} aria-label="Все фильтры">
              {filtersIcon}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
