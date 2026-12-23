'use client';

/**
 * Липкая панель разделов под шапкой (в стиле референса): Главная / Все+N / Свежачок / Журнал / Фильтры.
 * «Все» ведёт на отдельную страницу каталога /catalog, «Свежачок» — на /catalog?fresh=1
 * (месячный вид по дням), «Журнал» — на /articles. На страницах каталога (главная и /catalog)
 * «Фильтры» открывает дравер сразу (onOpenFilters), на остальных — ведёт на /catalog?filters=1.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Home, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { apiUrl } from '@/lib/api-url';

export type CatalogSectionKey = 'all' | 'fresh' | 'journal';

export function CatalogSectionsBar({
  active,
  totalCount,
  activeFilterCount = 0,
  onOpenFilters,
  onResetFilters,
  onSelectAll,
  onSelectFresh,
}: {
  active: CatalogSectionKey;
  /** Счётчик «Все»; если не передан (страницы журнала), подгружается один раз с API. */
  totalCount?: number;
  activeFilterCount?: number;
  onOpenFilters?: () => void;
  onResetFilters?: () => void;
  /** На страницах каталога сбрасывает вид «Свежачок» обратно на общий список. */
  onSelectAll?: () => void;
  /** На страницах каталога переключает на месячный вид без полной перезагрузки. */
  onSelectFresh?: () => void;
}) {
  const [fetchedTotal, setFetchedTotal] = useState<number | null>(null);
  const pathname = usePathname();
  // Панель разделов живёт на главной-витрине; /catalog — «чистый» список без панели.
  const onCatalogPage = pathname === '/';

  useEffect(() => {
    if (totalCount !== undefined) return;
    let cancelled = false;
    fetch(apiUrl('/models?limit=1'))
      .then((res) => {
        const header = res.headers.get('X-Total-Count');
        if (!cancelled && header) setFetchedTotal(parseInt(header, 10));
      })
      .catch(() => { /* счётчик не критичен */ });
    return () => { cancelled = true; };
  }, [totalCount]);

  const total = totalCount ?? fetchedTotal;

  const itemCls = (isActive: boolean) =>
    `shrink-0 rounded-full px-3 py-1.5 font-body text-[13px] font-semibold transition-colors ${
      isActive ? 'pub-gold bg-[#d4af37]/10' : 'pub-text-2 hover:text-[#d4af37]'
    }`;

  const filtersCls =
    'pub-border pub-card pub-text hover:border-[#d4af37]/50 ml-auto inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-1.5 font-body text-[13px] font-medium transition-colors';

  const filtersInner = (
    <>
      <SlidersHorizontal className="pub-gold h-4 w-4" strokeWidth={2} aria-hidden />
      Фильтры
      {activeFilterCount > 0 ? (
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#d4af37] px-1.5 text-[11px] font-bold text-black">
          {activeFilterCount}
        </span>
      ) : null}
    </>
  );

  return (
    <div
      className="pub-border pub-surface/95 sticky top-[var(--site-header-height)] z-30 mb-5 w-screen border-y backdrop-blur-sm"
      style={{ marginLeft: 'calc(50% - 50vw)' }}
      data-qa="catalog-sections-bar"
    >
      <div
        className="mx-auto flex max-w-[1080px] items-center gap-1 overflow-x-auto px-4 py-2 [scrollbar-width:none] md:px-8 [&::-webkit-scrollbar]:hidden"
        role="navigation"
        aria-label="Разделы каталога"
      >
        <Link
          href="/"
          aria-label="Главная"
          className="pub-text-2 hover:text-[#d4af37] shrink-0 rounded-full px-2.5 py-1.5 transition-colors"
          data-qa="section-home"
        >
          <Home className="h-4 w-4" strokeWidth={2} aria-hidden />
        </Link>
        <Link
          href="/catalog"
          aria-current={active === 'all' ? 'page' : undefined}
          onClick={onSelectAll}
          className={itemCls(active === 'all')}
          data-qa="section-all"
        >
          Все
          {total != null ? (
            <span className="pub-text-faint ml-1.5 text-[11px] font-medium tabular-nums">{total}</span>
          ) : null}
        </Link>
        <Link
          href="/?fresh=1"
          aria-current={active === 'fresh' ? 'page' : undefined}
          onClick={onSelectFresh}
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
            className="pub-text-muted inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 font-body text-xs transition-colors hover:text-[#d4af37]"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={2} aria-hidden />
            Сбросить ({activeFilterCount})
          </button>
        ) : null}

        {onCatalogPage && onOpenFilters ? (
          <button
            type="button"
            data-qa-open-filters
            onClick={onOpenFilters}
            className={filtersCls}
            aria-label={activeFilterCount > 0 ? `Все фильтры (активно: ${activeFilterCount})` : 'Все фильтры'}
          >
            {filtersInner}
          </button>
        ) : (
          <Link
            href="/catalog?filters=1"
            data-qa-open-filters
            className={filtersCls}
            aria-label="Все фильтры"
          >
            {filtersInner}
          </Link>
        )}
      </div>
    </div>
  );
}
