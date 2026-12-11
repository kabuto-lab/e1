'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { CitySwitcher } from '@/components/CitySwitcher';
import { CatalogModelCard, type CatalogCardModel } from '@/components/CatalogModelCard';
import { useAuth } from '@/components/AuthProvider';
import { useCatalogCity } from '@/hooks/useCatalogCity';
import { apiUrl } from '@/lib/api-url';
import { CATALOG_CITY_STORAGE_KEY, type CatalogCity } from '@/lib/cities';

const PAGE_SIZE = 20;

interface ModelsLandingProps {
  initialModels?: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
  /**
   * preview — главная: первые 20 анкет + кнопка перехода во весь каталог.
   * full — /models: тот же hero и сетка, но с постраничной навигацией по всем анкетам.
   */
  mode?: 'preview' | 'full';
}

/**
 * Главная страница в стиле референса: заголовок города, переключатель города
 * и сетка анкет (без Журнала, Трендов, Салонов и блока «Свежачок»).
 * Предупреждения 18+ / массаж / запрет интима живут в верхней полосе Header.
 */
export function ModelsLanding({ initialModels, initialTotal, initialCity, mode = 'preview' }: ModelsLandingProps) {
  const { user } = useAuth();
  const [city, setCity] = useCatalogCity({ defaultCity: initialCity, syncUrl: true });
  const [models, setModels] = useState<CatalogCardModel[]>(initialModels ?? []);
  const [total, setTotal] = useState(initialTotal);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(!initialModels);
  const [error, setError] = useState<string | null>(null);
  // Если SSR не смог загрузить каталог (undefined) — грузим на клиенте при монтировании.
  const skipFirst = useRef(Boolean(initialModels));
  const requestId = useRef(0);
  const gridRef = useRef<HTMLElement>(null);

  const loadCatalog = useCallback(async (nextCity: string, nextOffset: number) => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        orderBy: 'rating',
        order: 'desc',
        limit: String(PAGE_SIZE),
      });
      if (nextOffset > 0) params.set('offset', String(nextOffset));
      if (nextCity) params.set('city', nextCity);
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

  useEffect(() => {
    if (skipFirst.current) {
      skipFirst.current = false;
      // Если на клиенте в localStorage сохранён другой город — сразу подгружаем его.
      try {
        const stored = window.localStorage.getItem(CATALOG_CITY_STORAGE_KEY);
        if (stored === city && city !== initialCity) void loadCatalog(city, 0);
      } catch { /* ignore */ }
      return;
    }
    void loadCatalog(city, offset);
  }, [city, offset, initialCity, loadCatalog]);

  const catalogHref = city ? `/models?city=${encodeURIComponent(city)}` : '/models';
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const goToPage = (page: number) => {
    const nextOffset = Math.max(0, (page - 1) * PAGE_SIZE);
    setOffset(nextOffset);
    const top = gridRef.current?.getBoundingClientRect().top ?? 0;
    const headerOffset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-height')) || 102;
    window.scrollTo({ top: Math.max(0, window.scrollY + top - headerOffset - 12), behavior: 'smooth' });
  };

  return (
    <div className="pub-page">
      <section className="relative pub-border border-b pb-7 pt-[calc(var(--site-header-height)+24px)] md:pb-8 md:pt-[calc(var(--site-header-height)+32px)]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,var(--pub-gold-soft),transparent_60%)]" />
        <div className="relative mx-auto max-w-[1280px] px-4 md:px-8">
          <div className="flex flex-col gap-4">
            <div className="min-w-0">
              <h1 className="pub-text font-display text-3xl font-bold leading-tight md:text-[38px]">
                Модели{city ? <span className="pub-gold"> — {city}</span> : ''}
              </h1>
              <p className="pub-text-muted mt-2.5 max-w-2xl font-body text-sm leading-relaxed md:text-[15px]">
                {loading
                  ? 'Загружаем анкеты…'
                  : total > 0
                    ? `${total} ${pluralModels(total)} · фотографии, параметры, программы и отзывы в каждой анкете.`
                    : 'Выберите город, чтобы посмотреть анкеты, фотографии и программы.'}
              </p>
            </div>
          </div>

          <CitySwitcher
            variant="page"
            defaultCity={initialCity}
            syncUrl
            allowAll
            className="mt-5 md:mt-6"
          />
        </div>
      </section>

      <section ref={gridRef} id="catalog" className="mx-auto max-w-[1280px] scroll-mt-28 px-4 py-7 md:px-8 md:py-9" aria-label="Анкеты моделей">
        {loading ? (
          <div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 min-[900px]:grid-cols-4 xl:grid-cols-5 md:gap-5">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-[440px] animate-pulse rounded-[20px] pub-card">
                <div className="h-[50px]" />
                <div className="mx-0 h-[290px] pub-surface-2" />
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
              В городе {city || 'выбранном городе'} пока нет анкет
            </h2>
            <p className="pub-text-muted mx-auto mt-3 max-w-md font-body text-sm leading-relaxed">
              Мы добавляем новые профили. Попробуйте выбрать другой город или посмотреть весь каталог.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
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
            <div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3 min-[900px]:grid-cols-4 xl:grid-cols-5 md:gap-5">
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

            {mode === 'preview' ? (
              <div className="mt-10 flex flex-col items-center gap-3">
                <Link
                  href={catalogHref}
                  className="group pub-btn-primary !rounded-full !px-7 !py-3.5 !text-sm inline-flex items-center gap-2.5"
                >
                  {city ? `Все модели — ${city}` : 'Все модели каталога'}
                  {total > models.length ? <span className="tabular-nums opacity-70">({total})</span> : null}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
                </Link>
                <p className="pub-text-faint font-body text-xs">
                  В каталоге доступны фильтры по возрасту, росту, параметрам и стоимости
                </p>
              </div>
            ) : totalPages > 1 ? (
              <CatalogPagination page={currentPage} totalPages={totalPages} onPageChange={goToPage} />
            ) : null}
          </>
        )}
      </section>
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
