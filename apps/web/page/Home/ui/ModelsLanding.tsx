'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { CitySwitcher } from '@/components/CitySwitcher';
import { CatalogModelCard, type CatalogCardModel } from '@/components/CatalogModelCard';
import { CatalogFiltersPanel } from '@/components/CatalogFiltersPanel';
import { SelectDropdown } from '@/components/SelectDropdown';
import { useAuth } from '@/components/AuthProvider';
import { useCatalogCity } from '@/hooks/useCatalogCity';
import { api } from '@/lib/api-client';
import { apiUrl } from '@/lib/api-url';
import { CATALOG_CITY_STORAGE_KEY, type CatalogCity } from '@/lib/cities';
import {
  buildCatalogParams,
  CATALOG_SORTS,
  countActiveFilters,
  DEFAULT_CATALOG_FILTERS,
  hasActiveFilters,
  type CatalogFilterState,
} from '@/lib/catalog-filters';
import type { ModelProgram } from '@/types/model';

const PAGE_SIZE = 20;
const FILTER_DEBOUNCE_MS = 350;

interface ModelsLandingProps {
  initialModels?: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
}

/**
 * Каталог на главной: заголовок города, переключатель города, боковые фильтры с поиском
 * (на мобиле — bottom-sheet), сетка анкет и пагинация (без Журнала, Трендов и Салонов).
 */
export function ModelsLanding({ initialModels, initialTotal, initialCity }: ModelsLandingProps) {
  const { user } = useAuth();
  const [city, setCity] = useCatalogCity({ defaultCity: initialCity, syncUrl: true });
  const [filters, setFilters] = useState<CatalogFilterState>(DEFAULT_CATALOG_FILTERS);
  const [debouncedFilters, setDebouncedFilters] = useState<CatalogFilterState>(DEFAULT_CATALOG_FILTERS);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [models, setModels] = useState<CatalogCardModel[]>(initialModels ?? []);
  const [total, setTotal] = useState(initialTotal);
  const [offset, setOffset] = useState(0);
  const [programs, setPrograms] = useState<ModelProgram[]>([]);
  const [promoted, setPromoted] = useState<CatalogCardModel[]>([]);
  const [loading, setLoading] = useState(!initialModels);
  const [error, setError] = useState<string | null>(null);
  // Если SSR не смог загрузить каталог (undefined) — грузим на клиенте при монтировании.
  const skipFirst = useRef(Boolean(initialModels));
  const requestId = useRef(0);
  const gridRef = useRef<HTMLElement>(null);

  // Дебаунс ввода в фильтрах (поиск по имени, диапазоны) — не дёргаем API на каждый символ.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedFilters(filters), FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [filters]);

  const loadCatalog = useCallback(async (nextCity: string, nextOffset: number, activeFilters: CatalogFilterState = DEFAULT_CATALOG_FILTERS) => {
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
    if (!mobileFiltersOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileFiltersOpen(false); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [mobileFiltersOpen]);

  useEffect(() => {
    let cancelled = false;
    api.getModelProgramCatalog()
      .then((items) => { if (!cancelled) setPrograms(items); })
      .catch(() => { if (!cancelled) setPrograms([]); });
    return () => { cancelled = true; };
  }, []);

  // Блок «Продвигаемые анкеты» (E3) — только на чистой выдаче первой страницы без фильтров.
  const showPromoted = offset === 0 && !hasActiveFilters(debouncedFilters);
  useEffect(() => {
    if (!showPromoted) {
      setPromoted([]);
      return;
    }
    let cancelled = false;
    api.getPromotedModels(city || undefined, 4)
      .then((items) => { if (!cancelled) setPromoted(items as unknown as CatalogCardModel[]); })
      .catch(() => { if (!cancelled) setPromoted([]); });
    return () => { cancelled = true; };
  }, [city, showPromoted]);

  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeFilterCount = countActiveFilters(filters);

  const goToPage = (page: number) => {
    const nextOffset = Math.max(0, (page - 1) * PAGE_SIZE);
    setOffset(nextOffset);
    const top = gridRef.current?.getBoundingClientRect().top ?? 0;
    const headerOffset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-height')) || 102;
    window.scrollTo({ top: Math.max(0, window.scrollY + top - headerOffset - 12), behavior: 'smooth' });
  };

  return (
    <div className="pub-page">
      <section className="relative pub-border border-b pb-6 pt-[calc(var(--site-header-height)+20px)] md:pb-7 md:pt-[calc(var(--site-header-height)+28px)]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,var(--pub-gold-soft),transparent_60%)]" />
        <div className="relative mx-auto max-w-[1280px] px-4 md:px-8">
          <div className="flex flex-col gap-4">
            <div className="min-w-0">
              <h1 className="pub-text font-display text-3xl font-bold leading-tight md:text-[36px]">
                Модели{city ? <span className="pub-gold"> — {city}</span> : ''}
              </h1>
              <p className="pub-text-muted mt-2 max-w-2xl font-body text-sm leading-relaxed">
                {loading && models.length === 0
                  ? 'Загружаем анкеты…'
                  : total > 0
                    ? `${total} ${pluralModels(total)} · фотографии, параметры и программы в каждой анкете.`
                    : 'Выберите город или настройте фильтры, чтобы найти анкету.'}
              </p>
            </div>
          </div>

          <CitySwitcher
            variant="page"
            defaultCity={initialCity}
            syncUrl
            allowAll
            className="mt-4 md:mt-5"
          />
        </div>
      </section>

      <section ref={gridRef} id="catalog" className="mx-auto max-w-[1280px] scroll-mt-28 px-4 py-6 md:px-8 md:py-8" aria-label="Анкеты моделей">
        {/* Мобильная панель: кнопка фильтров + сортировка */}
        <div className="mb-4 flex items-center gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="pub-border pub-pill pub-text inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 font-body text-sm font-medium"
            aria-expanded={mobileFiltersOpen}
          >
            <SlidersHorizontal className="pub-gold h-4 w-4" strokeWidth={2} aria-hidden />
            Фильтры
            {activeFilterCount > 0 ? (
              <span className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-[#d4af37] px-1 text-[10px] font-bold text-black">
                {activeFilterCount}
              </span>
            ) : null}
          </button>
          <div className="min-w-0 flex-1">
            <SelectDropdown
              size="md"
              value={filters.sort}
              onChange={(sort) => setFilters((f) => ({ ...f, sort: sort as CatalogFilterState['sort'] }))}
              options={CATALOG_SORTS.map((s) => ({ value: s.value, label: s.label }))}
            />
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[236px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)] xl:gap-6">
          <CatalogFiltersPanel
            value={filters}
            onChange={setFilters}
            resultCount={total}
            loading={loading}
            programs={programs}
          />

          <div className="min-w-0">
            {showPromoted && promoted.length > 0 ? (
              <section className="mb-6 rounded-2xl border border-[#d4af37]/25 bg-[#d4af37]/[0.04] p-4" aria-label="Продвигаемые анкеты">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="pub-text font-display text-sm font-semibold">
                    Продвигаемые анкеты<span className="pub-gold"> · Топ</span>
                  </h2>
                  <span className="pub-text-faint font-body text-xs">Приоритетное размещение</span>
                </div>
                <div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 md:gap-4 xl:grid-cols-4">
                  {promoted.map((model) => (
                    <CatalogModelCard key={`promoted-${model.id}`} model={model} />
                  ))}
                </div>
              </section>
            ) : null}

            {loading && models.length === 0 ? (
              <div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 md:gap-4 xl:grid-cols-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-[380px] animate-pulse rounded-[20px] pub-card">
                    <div className="h-[46px]" />
                    <div className="mx-0 h-[250px] pub-surface-2" />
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
                  <button
                    type="button"
                    onClick={() => setCity('')}
                    className="pub-btn-secondary !rounded-full !px-5 !py-2.5 !text-sm"
                  >
                    Показать все города
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className={`grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 md:gap-4 xl:grid-cols-4 ${loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}`}>
                  {models.map((model) => {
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
                    return <CatalogModelCard key={model.id} model={model} canEdit={canEdit} editHref={editHref} />;
                  })}
                </div>

                {totalPages > 1 ? (
                  <CatalogPagination page={currentPage} totalPages={totalPages} onPageChange={goToPage} />
                ) : null}
              </>
            )}
          </div>
        </div>
      </section>

      {mobileFiltersOpen ? (
        <CatalogFiltersPanel
          mobile
          value={filters}
          onChange={setFilters}
          resultCount={total}
          loading={loading}
          programs={programs}
          onClose={() => setMobileFiltersOpen(false)}
        />
      ) : null}
    </div>
  );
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

function pluralModels(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'анкета';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'анкеты';
  return 'анкет';
}
