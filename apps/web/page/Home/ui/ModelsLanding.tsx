'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Home, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { CatalogModelCard, type CatalogCardModel } from '@/components/CatalogModelCard';
import { ArticleCover } from '@/components/ArticleCover';
import { CatalogFiltersPanel } from '@/components/CatalogFiltersPanel';
import { useAuth } from '@/components/AuthProvider';
import { useCatalogCity } from '@/hooks/useCatalogCity';
import { api, type ArticleCard } from '@/lib/api-client';
import { apiUrl } from '@/lib/api-url';
import { CATALOG_CITY_STORAGE_KEY, type CatalogCity } from '@/lib/cities';
import { OPEN_CATALOG_FILTERS_EVENT, publishCatalogFiltersCount } from '@/lib/catalog-filters-drawer';
import {
  buildCatalogParams,
  countActiveFilters,
  DEFAULT_CATALOG_FILTERS,
  hasActiveFilters,
  type CatalogFilterState,
} from '@/lib/catalog-filters';
import { formatDateRu, mskDateInputValue } from '@/lib/format-date';
import type { ModelProgram } from '@/types/model';

const PAGE_SIZE = 20;
const FRESH_LIMIT = 12;
const FRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const FRESH_MONTH_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const FRESH_MONTH_LIMIT = 100;
const FILTER_DEBOUNCE_MS = 350;

type CatalogSection = 'all' | 'fresh';

interface ModelsLandingProps {
  initialModels?: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
  initialPromoted?: CatalogCardModel[];
  initialFresh?: CatalogCardModel[];
  initialJournal?: ArticleCard[];
}

/**
 * Каталог на главной:
 * - на десктопе сверху компактные кнопки городов и быстрые чипы фильтров + кнопка боковой панели;
 * - первым блоком «Свежачок» (новые анкеты за 7 дней, один горизонтальный ряд со стрелками);
 * - затем «Все анкеты» с пагинацией (модели «В смене» автоматически идут первыми).
 * На мобиле шапка, выбор города и фильтры остаются как были.
 */
export function ModelsLanding({
  initialModels,
  initialTotal,
  initialCity,
  initialFresh,
  initialJournal,
}: ModelsLandingProps) {
  const { user } = useAuth();
  const [section, setSection] = useState<CatalogSection>('all');
  const [city, setCity] = useCatalogCity({ defaultCity: initialCity, syncUrl: true });
  const [filters, setFilters] = useState<CatalogFilterState>(DEFAULT_CATALOG_FILTERS);
  const [debouncedFilters, setDebouncedFilters] = useState<CatalogFilterState>(DEFAULT_CATALOG_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [models, setModels] = useState<CatalogCardModel[]>(initialModels ?? []);
  const [total, setTotal] = useState(initialTotal);
  const [offset, setOffset] = useState(0);
  const [programs, setPrograms] = useState<ModelProgram[]>([]);
  const [fresh, setFresh] = useState<CatalogCardModel[]>(initialFresh ?? []);
  const [freshMonth, setFreshMonth] = useState<CatalogCardModel[]>([]);
  const [freshMonthLoading, setFreshMonthLoading] = useState(false);
  const [journal, setJournal] = useState<ArticleCard[]>(initialJournal ?? []);
  const [loading, setLoading] = useState(!initialModels);
  const [error, setError] = useState<string | null>(null);
  // Если SSR не смог загрузить каталог (undefined) — грузим на клиенте при монтировании.
  const skipFirst = useRef(Boolean(initialModels));
  const requestId = useRef(0);
  const gridRef = useRef<HTMLElement>(null);
  const freshTrackRef = useRef<HTMLDivElement>(null);
  const journalTrackRef = useRef<HTMLDivElement>(null);

  // Дебаунс ввода в фильтрах (поиск по имени, диапазоны) — не дёргаем API на каждый символ.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedFilters(filters), FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [filters]);

  const loadCatalog = useCallback(async (
    nextCity: string,
    nextOffset: number,
    activeFilters: CatalogFilterState = DEFAULT_CATALOG_FILTERS,
  ) => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const params = buildCatalogParams(activeFilters, nextCity, nextOffset, PAGE_SIZE);
      const res = await fetch(apiUrl(`/models?${params.toString()}`));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = (await res.json()) as CatalogCardModel[];
      if (id !== requestId.current) return;
      const header = res.headers.get('X-Total-Count');
      setModels(items);
      setTotal(header ? parseInt(header, 10) : items.length);
    } catch {
      if (id !== requestId.current) return;
      setModels([]);
      setTotal(0);
      setError('Не удалось загрузить анкеты. Попробуйте обновить страницу.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  const [prevCity, setPrevCity] = useState(city);
  if (prevCity !== city) {
    setPrevCity(city);
    if (offset !== 0) setOffset(0);
  }

  const filtersKey = JSON.stringify(debouncedFilters);
  const [prevFiltersKey, setPrevFiltersKey] = useState(filtersKey);
  if (prevFiltersKey !== filtersKey) {
    setPrevFiltersKey(filtersKey);
    if (offset !== 0) setOffset(0);
  }

  // Блок «Свежачок» показывается только на чистой выдаче первой страницы без фильтров.
  const isCleanCatalog = offset === 0 && !hasActiveFilters(debouncedFilters);

  useEffect(() => {
    if (!isCleanCatalog) {
      setFresh([]);
      return;
    }
    let cancelled = false;
    fetch(
      apiUrl(
        `/models?${buildCatalogParams(
          { ...DEFAULT_CATALOG_FILTERS, sort: 'createdAt' },
          city,
          0,
          FRESH_LIMIT,
          { createdAfter: new Date(Date.now() - FRESH_WINDOW_MS).toISOString(), featuredNewFirst: true },
        ).toString()}`,
      ),
    )
      .then((res) => (res.ok ? res.json() : []))
      .then((freshItems) => {
        if (!cancelled) setFresh(Array.isArray(freshItems) ? (freshItems as CatalogCardModel[]) : []);
      })
      .catch(() => { if (!cancelled) setFresh([]); });
    return () => { cancelled = true; };
  }, [city, isCleanCatalog]);

  // Раздел «Свежачок»: новые анкеты за месяц, с разбивкой по дням регистрации.
  useEffect(() => {
    if (section !== 'fresh') return;
    let cancelled = false;
    setFreshMonthLoading(true);
    fetch(
      apiUrl(
        `/models?${buildCatalogParams(
          { ...DEFAULT_CATALOG_FILTERS, sort: 'createdAt' },
          city,
          0,
          FRESH_MONTH_LIMIT,
          { createdAfter: new Date(Date.now() - FRESH_MONTH_WINDOW_MS).toISOString(), featuredNewFirst: true },
        ).toString()}`,
      ),
    )
      .then((res) => (res.ok ? res.json() : []))
      .then((items) => {
        if (!cancelled) setFreshMonth(Array.isArray(items) ? (items as CatalogCardModel[]) : []);
      })
      .catch(() => { if (!cancelled) setFreshMonth([]); })
      .finally(() => { if (!cancelled) setFreshMonthLoading(false); });
    return () => { cancelled = true; };
  }, [section, city]);

  // «Журнал MyMuse»: если SSR не отдал статьи (undefined), подгружаем на клиенте.
  useEffect(() => {
    if (initialJournal) return;
    let cancelled = false;
    api
      .getArticles()
      .then((items) => { if (!cancelled) setJournal(Array.isArray(items) ? items : []); })
      .catch(() => { if (!cancelled) setJournal([]); });
    return () => { cancelled = true; };
  }, [initialJournal]);

  useEffect(() => {
    if (skipFirst.current) {
      skipFirst.current = false;
      // Если на клиенте в localStorage сохранён другой город или применены фильтры — подгружаем.
      try {
        const stored = window.localStorage.getItem(CATALOG_CITY_STORAGE_KEY);
        if ((stored === city && city !== initialCity) || filtersKey !== JSON.stringify(DEFAULT_CATALOG_FILTERS)) {
          void loadCatalog(city, offset, debouncedFilters);
        }
      } catch { /* ignore */ }
      return;
    }
    void loadCatalog(city, offset, debouncedFilters);
  }, [city, offset, initialCity, loadCatalog, debouncedFilters, filtersKey]);

  useEffect(() => {
    if (!filtersOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFiltersOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [filtersOpen]);

  // Кнопка «Фильтры» живёт на главной (и на внутренних страницах ведёт на /?filters=1#catalog).
  useEffect(() => {
    const open = () => setFiltersOpen(true);
    window.addEventListener(OPEN_CATALOG_FILTERS_EVENT, open);
    if (new URLSearchParams(window.location.search).get('filters') === '1') {
      setFiltersOpen(true);
      const url = new URL(window.location.href);
      url.searchParams.delete('filters');
      window.history.replaceState(window.history.state, '', url);
    }
    return () => window.removeEventListener(OPEN_CATALOG_FILTERS_EVENT, open);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api.getModelProgramCatalog()
      .then((items) => { if (!cancelled) setPrograms(items); })
      .catch(() => { if (!cancelled) setPrograms([]); });
    return () => { cancelled = true; };
  }, []);

  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeFilterCount = countActiveFilters(filters);

  useEffect(() => {
    publishCatalogFiltersCount(activeFilterCount);
  }, [activeFilterCount]);

  const goToPage = (page: number) => {
    const nextOffset = Math.max(0, (page - 1) * PAGE_SIZE);
    setOffset(nextOffset);
    const top = gridRef.current?.getBoundingClientRect().top ?? 0;
    const headerOffset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-height')) || 102;
    window.scrollTo({ top: Math.max(0, window.scrollY + top - headerOffset - 12), behavior: 'smooth' });
  };

  const scrollFresh = (direction: -1 | 1) => {
    const track = freshTrackRef.current;
    if (!track) return;
    const card = track.querySelector<HTMLElement>('[data-fresh-card]');
    const step = card ? card.offsetWidth * 2 + 16 : 520;
    track.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const scrollJournal = (direction: -1 | 1) => {
    const track = journalTrackRef.current;
    if (!track) return;
    const card = track.querySelector<HTMLElement>('[data-journal-card]');
    const step = card ? card.offsetWidth * 2 + 16 : 520;
    track.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const renderModelCard = (model: CatalogCardModel) => (
    <ModelCardWithPermissions key={model.id} model={model} user={user} />
  );

  return (
    <div className="pub-page">
      <h1 className="sr-only">Модели{city ? ` — ${city}` : ''}</h1>

      <section ref={gridRef} id="catalog" className="mx-auto max-w-[1080px] scroll-mt-28 px-4 pb-6 pt-[calc(var(--site-header-height)+20px)] md:px-8 md:pb-8 md:pt-[calc(var(--site-header-height)+24px)]" aria-label="Анкеты моделей">
        {/* Панель разделов под шапкой: Главная / Все+N / Свежачок / Журнал / Фильтры (липкая, в стиле референса) */}
        <div className="pub-border pub-surface/95 sticky top-[var(--site-header-height)] z-30 mb-5 w-screen border-y backdrop-blur-sm" style={{ marginLeft: 'calc(50% - 50vw)' }} data-qa="catalog-sections-bar">
          <div
            className="mx-auto flex max-w-[1080px] items-center gap-1 overflow-x-auto px-4 py-2 [scrollbar-width:none] md:px-8 [&::-webkit-scrollbar]:hidden"
            role="tablist"
            aria-label="Разделы каталога"
          >
            <Link
              href="/"
              aria-label="Главная"
              className="bar-item pub-text-2 hover:text-[#d4af37] shrink-0 rounded-full px-2.5 py-1.5 transition-colors"
              data-qa="section-home"
            >
              <Home className="h-4 w-4" strokeWidth={2} aria-hidden />
            </Link>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'all'}
              onClick={() => setSection('all')}
              className={`shrink-0 rounded-full px-3 py-1.5 font-body text-[13px] font-semibold transition-colors ${
                section === 'all' ? 'pub-gold bg-[#d4af37]/10' : 'pub-text-2 hover:text-[#d4af37]'
              }`}
              data-qa="section-all"
            >
              Все
              <span className="pub-text-faint ml-1.5 text-[11px] font-medium tabular-nums">{total}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'fresh'}
              onClick={() => setSection('fresh')}
              className={`shrink-0 rounded-full px-3 py-1.5 font-body text-[13px] font-semibold transition-colors ${
                section === 'fresh' ? 'pub-gold bg-[#d4af37]/10' : 'pub-text-2 hover:text-[#d4af37]'
              }`}
              data-qa="section-fresh"
            >
              Свежачок
            </button>
            <Link
              href="/articles"
              className="pub-text-2 hover:text-[#d4af37] shrink-0 rounded-full px-3 py-1.5 font-body text-[13px] font-semibold transition-colors"
              data-qa="section-journal"
            >
              Журнал
            </Link>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                onClick={() => setFilters(DEFAULT_CATALOG_FILTERS)}
                className="pub-text-muted inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 font-body text-xs transition-colors hover:text-[#d4af37]"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={2} aria-hidden />
                Сбросить ({activeFilterCount})
              </button>
            ) : null}

            <button
              type="button"
              data-qa-open-filters
              onClick={() => setFiltersOpen(true)}
              className="pub-border pub-card pub-text hover:border-[#d4af37]/50 ml-auto inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-1.5 font-body text-[13px] font-medium transition-colors"
              aria-label={activeFilterCount > 0 ? `Все фильтры (активно: ${activeFilterCount})` : 'Все фильтры'}
            >
              <SlidersHorizontal className="pub-gold h-4 w-4" strokeWidth={2} aria-hidden />
              Фильтры
              {activeFilterCount > 0 ? (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#d4af37] px-1.5 text-[11px] font-bold text-black">
                  {activeFilterCount}
                </span>
              ) : null}
            </button>
          </div>
        </div>

        {/* Мобильный сброс фильтров (как было) */}
        {activeFilterCount > 0 ? (
          <div className="mb-4 flex items-center md:hidden">
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_CATALOG_FILTERS)}
              className="pub-border pub-pill pub-text-2 inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-body text-xs transition-colors hover:text-[#d4af37]"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              Сбросить фильтры ({activeFilterCount})
            </button>
          </div>
        ) : null}

        <div className="min-w-0">
          {section === 'fresh' ? (
            <div data-qa="fresh-month">
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h2 className="pub-text font-display text-lg font-semibold md:text-xl">Свежачок за месяц</h2>
                <span className="pub-text-muted font-body text-xs tabular-nums md:text-sm">
                  {freshMonth.length} {pluralAnkety(freshMonth.length)}
                </span>
              </div>
              {freshMonthLoading && freshMonth.length === 0 ? (
                <div className="pub-card rounded-2xl py-14 text-center">
                  <p className="pub-text-muted font-body text-sm">Загрузка…</p>
                </div>
              ) : freshMonth.length === 0 ? (
                <div className="pub-card rounded-2xl px-6 py-14 text-center">
                  <p className="pub-text font-body">За последний месяц в городе {city || 'выбранном городе'} новых анкет не появилось.</p>
                </div>
              ) : (
                <div className="flex flex-col gap-8">
                  {groupFreshByDay(freshMonth).map(({ label, items }) => (
                    <section key={label} data-qa="fresh-day-group" aria-label={label}>
                      <div className="mb-3 flex items-baseline gap-2.5">
                        <h3 className="pub-text font-display text-base font-semibold">{label}</h3>
                        <span className="pub-text-muted font-body text-xs tabular-nums">{items.length}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 md:gap-4 lg:grid-cols-4">
                        {items.map((model) => renderModelCard(model))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          ) : (
          <>
          {/* 1. Свежачок: новые анкеты за 7 дней — отдельная редакционная полоса во всю ширину */}
          {isCleanCatalog && fresh.length > 0 ? (
            <section
              className="relative left-1/2 mb-6 w-screen -translate-x-1/2 border-y border-[#d4af37]/15 bg-[#f3ede3] py-5 md:py-6 dark:bg-[#151310]"
              aria-label="Свежачок"
            >
              <div className="mx-auto max-w-[1080px] md:px-8">
                <div className="flex items-center justify-between gap-3 px-4 md:px-0">
                  <div className="flex items-baseline gap-2.5">
                    <h2 className="pub-text font-display text-lg font-semibold md:text-xl">Свежачок</h2>
                    <span className="pub-text-muted font-body text-xs tabular-nums">{fresh.length}</span>
                  </div>
                  <div className="hidden items-center gap-2 md:flex">
                    <button
                      type="button"
                      onClick={() => scrollFresh(-1)}
                      aria-label="Прокрутить «Свежачок» назад"
                      className="pub-border pub-surface pub-text-2 inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors hover:border-[#d4af37]/50 hover:text-[#d4af37]"
                    >
                      <ChevronLeft className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollFresh(1)}
                      aria-label="Прокрутить «Свежачок» вперёд"
                      className="pub-border pub-surface pub-text-2 inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors hover:border-[#d4af37]/50 hover:text-[#d4af37]"
                    >
                      <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </button>
                  </div>
                </div>
                <div
                  ref={freshTrackRef}
                  className="-my-2 mt-2 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-pl-4 px-4 py-2 [-ms-overflow-style:none] [scrollbar-width:none] [scroll-padding-top:8px] md:scroll-pl-0 md:gap-4 md:px-0 [&::-webkit-scrollbar]:hidden"
                >
                  {fresh.map((model) => (
                    <div key={`fresh-${model.id}`} data-fresh-card className="w-[150px] shrink-0 snap-start">
                      <CatalogModelCard model={model} />
                    </div>
                  ))}
                </div>
              </div>
              </section>
          ) : null}

          {/* 2. Журнал MyMuse: статьи лентой с горизонтальной прокруткой (ниже карточек «Свежачка») */}
          {isCleanCatalog && journal.length > 0 ? (
            <section className="mb-6" aria-label="Журнал MyMuse" data-qa="journal-strip">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="pub-text font-display text-lg font-semibold md:text-xl">Журнал MyMuse</h2>
                  <span className="pub-text-muted font-body text-xs tabular-nums">{journal.length}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href="/articles"
                    className="pub-text-muted pub-hover-text-gold font-body text-xs transition-colors"
                    data-qa="journal-all-link"
                  >
                    Все статьи →
                  </Link>
                  <div className="hidden items-center gap-2 md:flex">
                    <button
                      type="button"
                      onClick={() => scrollJournal(-1)}
                      aria-label="Прокрутить «Журнал» назад"
                      className="pub-border pub-surface pub-text-2 inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors hover:border-[#d4af37]/50 hover:text-[#d4af37]"
                    >
                      <ChevronLeft className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollJournal(1)}
                      aria-label="Прокрутить «Журнал» вперёд"
                      className="pub-border pub-surface pub-text-2 inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors hover:border-[#d4af37]/50 hover:text-[#d4af37]"
                    >
                      <ChevronRight className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </button>
                  </div>
                </div>
              </div>
              <div
                ref={journalTrackRef}
                className="-mx-4 mt-2 flex snap-x gap-3 overflow-x-auto scroll-pl-4 px-4 py-1 [scrollbar-width:none] md:mx-0 md:scroll-pl-0 md:px-0 [&::-webkit-scrollbar]:hidden"
              >
                {journal.map((article) => (
                  <Link
                    key={article.id}
                    href={`/articles/${article.slug}`}
                    data-journal-card
                    className="group w-[200px] shrink-0 snap-start md:w-[230px]"
                    data-qa="journal-card"
                  >
                    <ArticleCover
                      src={article.imageUrl}
                      title={article.title}
                      sizes="230px"
                      className="pub-border aspect-[16/10] w-full rounded-xl border"
                    />
                    {article.publishedAt ? (
                      <p className="pub-text-faint mt-2 font-body text-[11px]">
                        {formatDateRu(article.publishedAt, { day: 'numeric', month: 'long', year: 'numeric' })}
                      </p>
                    ) : null}
                    <h3 className="pub-text mt-0.5 line-clamp-2 font-body text-[13px] font-semibold leading-snug transition-colors group-hover:text-[#d4af37]">
                      {article.title}
                    </h3>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* Все анкеты: модели «В смене» идут первыми */}
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="pub-text font-display text-lg font-semibold md:text-xl">
              {activeFilterCount > 0 ? 'Результаты поиска' : 'Все анкеты'}
            </h2>
            <span className="pub-text-muted font-body text-xs tabular-nums md:text-sm">{total} анкет</span>
          </div>

          {loading && models.length === 0 ? (
            <div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 md:gap-4 lg:grid-cols-4">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="pub-card h-[420px] animate-pulse rounded-xl">
                  <div className="h-10" />
                  <div className="aspect-[3/4] pub-surface-2" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="pub-card rounded-2xl py-16 text-center">
              <p className="font-body text-sm text-amber-600 dark:text-amber-200">{error}</p>
            </div>
          ) : models.length === 0 ? (
            <div className="pub-card rounded-2xl px-6 py-16 text-center">
              <h2 className="pub-text font-display text-xl font-semibold">
                {activeFilterCount > 0 ? 'По выбранным фильтрам ничего не найдено' : `В городе ${city || 'выбранном городе'} пока нет анкет`}
              </h2>
              <p className="pub-text-muted mx-auto mt-3 max-w-md font-body text-sm leading-relaxed">
                {activeFilterCount > 0
                  ? 'Попробуйте расширить диапазон параметров или сбросить фильтры.'
                  : 'Мы добавляем новые профили. Попробуйте выбрать другой город или посмотреть весь каталог.'}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {activeFilterCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setFilters(DEFAULT_CATALOG_FILTERS)}
                    className="pub-btn-primary !rounded-full !px-5 !py-2.5 !text-sm"
                  >
                    Сбросить фильтры
                  </button>
                ) : null}
                {city !== 'Москва' ? (
                  <button
                    type="button"
                    onClick={() => setCity('Москва')}
                    className="pub-btn-secondary !rounded-full !px-5 !py-2.5 !text-sm"
                  >
                    Показать анкеты Москвы
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <div data-qa-catalog-grid className={`grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 md:gap-4 lg:grid-cols-4 ${loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}`}>
                {models.map((model) => renderModelCard(model))}
              </div>

              {totalPages > 1 ? (
                <CatalogPagination page={currentPage} totalPages={totalPages} onPageChange={goToPage} />
              ) : null}
            </>
          )}
          </>
          )}
        </div>
      </section>

      {filtersOpen ? (
        <CatalogFiltersPanel
          drawer
          value={filters}
          onChange={setFilters}
          resultCount={total}
          loading={loading}
          programs={programs}
          onClose={() => setFiltersOpen(false)}
        />
      ) : null}
    </div>
  );
}

/** Карточка модели с учётом прав текущего пользователя (как в общей сетке, так и в «Свежачке»). */
function ModelCardWithPermissions({
  model,
  user,
}: {
  model: CatalogCardModel;
  user: ReturnType<typeof useAuth>['user'];
}) {
  const role = user?.role;
  const canEdit = Boolean(
    user &&
      (role === 'admin' ||
        role === 'moderator' ||
        (role === 'model' && model.userId === user.id) ||
        (role === 'manager' && model.managerId === user.id) ||
        (role === 'employee' && user.employeeAccess?.canEditModels)),
  );
  const editHref = role === 'model' ? '/model/profile' : `/dashboard/models/${model.id}/edit`;
  return <CatalogModelCard model={model} canEdit={canEdit} editHref={editHref} />;
}

/** Разбивка «Свежачка» по дням регистрации: «Сегодня» / «Вчера» / «21 декабря». */
function groupFreshByDay(items: CatalogCardModel[]): Array<{ label: string; items: CatalogCardModel[] }> {
  const todayKey = mskDateInputValue();
  const yesterdayKey = mskDateInputValue(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
  const groups = new Map<string, { label: string; items: CatalogCardModel[] }>();
  for (const item of items) {
    const key = mskDateInputValue(item.createdAt ?? undefined);
    let group = groups.get(key);
    if (!group) {
      const label =
        key === todayKey
          ? 'Сегодня'
          : key === yesterdayKey
            ? 'Вчера'
            : formatDateRu(item.createdAt ?? new Date().toISOString(), { day: 'numeric', month: 'long' });
      group = { label, items: [] };
      groups.set(key, group);
    }
    group.items.push(item);
  }
  return [...groups.values()];
}

function pluralAnkety(n: number): string {
  const mod100 = Math.abs(n) % 100;
  const mod10 = Math.abs(n) % 10;
  if (mod100 >= 11 && mod100 <= 19) return 'анкет';
  if (mod10 === 1) return 'анкета';
  if (mod10 >= 2 && mod10 <= 4) return 'анкеты';
  return 'анкет';
}

function CatalogPagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  const pages: (number | 'ellipsis')[] = [];
  const windowSize = 2;
  const start = Math.max(1, page - windowSize);
  const end = Math.min(totalPages, page + windowSize);
  if (start > 1) {
    pages.push(1);
    if (start > 2) pages.push('ellipsis');
  }
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < totalPages) {
    if (end < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
  }

  const btnBase =
    'flex h-9 min-w-9 items-center justify-center rounded-full px-3 font-body text-xs font-medium transition-colors';
  const btnIdle = 'pub-border pub-pill pub-text-2 border hover:opacity-80';

  return (
    <nav className="mt-9 flex items-center justify-center gap-1.5" aria-label="Страницы каталога">
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
        className={`${btnBase} ${btnIdle} disabled:pointer-events-none disabled:opacity-30`}
        aria-label="Предыдущая страница"
      >
        ←
      </button>
      {pages.map((p, i) =>
        p === 'ellipsis' ? (
          <span key={`e${i}`} className="pub-text-faint px-1.5 font-body text-xs">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onPageChange(p)}
            aria-current={p === page ? 'page' : undefined}
            className={`${btnBase} ${p === page ? 'pub-btn-primary !rounded-full !px-3 !py-0 !text-xs' : btnIdle}`}
          >
            {p}
          </button>
        ),
      )}
      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= totalPages}
        className={`${btnBase} ${btnIdle} disabled:pointer-events-none disabled:opacity-30`}
        aria-label="Следующая страница"
      >
        →
      </button>
    </nav>
  );
}
