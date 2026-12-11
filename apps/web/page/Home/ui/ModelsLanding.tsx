'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { CitySwitcher } from '@/components/CitySwitcher';
import { CatalogModelCard, type CatalogCardModel } from '@/components/CatalogModelCard';
import { useAuth } from '@/components/AuthProvider';
import { useCatalogCity } from '@/hooks/useCatalogCity';
import { apiUrl } from '@/lib/api-url';
import { CATALOG_CITY_STORAGE_KEY, type CatalogCity } from '@/lib/cities';

interface ModelsLandingProps {
  initialModels: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
}

/**
 * Главная страница в стиле референса: сразу заголовок города, переключатель города
 * и сетка анкет (без Журнала, Трендов, Салонов и блока «Свежачок»).
 */
export function ModelsLanding({ initialModels, initialTotal, initialCity }: ModelsLandingProps) {
  const { user } = useAuth();
  const [city, setCity] = useCatalogCity({ defaultCity: initialCity, syncUrl: true });
  const [models, setModels] = useState<CatalogCardModel[]>(initialModels);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const skipFirst = useRef(true);
  const requestId = useRef(0);

  const loadCity = useCallback(async (nextCity: string) => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ orderBy: 'rating', order: 'desc', limit: '20' });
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

  useEffect(() => {
    if (skipFirst.current) {
      skipFirst.current = false;
      // Если на клиенте в localStorage сохранён другой город — сразу подгружаем его.
      try {
        const stored = window.localStorage.getItem(CATALOG_CITY_STORAGE_KEY);
        if (stored === city && city !== initialCity) void loadCity(city);
      } catch { /* ignore */ }
      return;
    }
    void loadCity(city);
  }, [city, initialCity, loadCity]);

  const catalogHref = city ? `/models?city=${encodeURIComponent(city)}` : '/models';

  return (
    <div className="pub-page">
      <section className="relative pub-border border-b pb-8 pt-[calc(var(--site-header-height)+24px)] md:pb-10 md:pt-[calc(var(--site-header-height)+36px)]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,var(--pub-gold-soft),transparent_60%)]" />
        <div className="relative mx-auto max-w-[1280px] px-4 md:px-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-body text-[11px] uppercase tracking-[0.14em] pub-text-faint">
            <span className="pub-gold">18+</span>
            <span>Только для совершеннолетних</span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" aria-hidden />
              Проверенные анкеты
            </span>
          </div>

          <div className="mt-4 flex flex-col gap-5 lg:items-end">
            <div className="min-w-0">
              <h1 className="font-display text-3xl font-bold leading-tight pub-text md:text-[40px]">
                Модели{city ? <span className="pub-gold"> — {city}</span> : ''}
              </h1>
              <p className="mt-3 max-w-2xl font-body text-sm leading-relaxed pub-text-muted md:text-[15px]">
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
            className="mt-6"
          />
        </div>
      </section>

      <section className="mx-auto max-w-[1280px] px-4 py-8 md:px-8 md:py-10" aria-label="Анкеты моделей">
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
            <h2 className="font-display text-xl font-semibold pub-text">
              В городе {city || 'выбранном городе'} пока нет анкет
            </h2>
            <p className="mx-auto mt-3 max-w-md font-body text-sm leading-relaxed pub-text-muted">
              Мы добавляем новые проверенные профили. Попробуйте выбрать другой город или посмотреть весь каталог.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setCity('')}
                className="pub-btn-secondary !rounded-full !px-5 !py-2.5 !text-sm"
              >
                Показать все города
              </button>
              <Link
                href="/models"
                className="pub-border pub-border-strong pub-text-2 rounded-full border px-5 py-2.5 font-body text-sm transition-colors hover:opacity-80"
              >
                Открыть каталог
              </Link>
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

            <div className="mt-10 flex flex-col items-center gap-3">
              <Link
                href={catalogHref}
                className="group inline-flex items-center gap-2.5 rounded-full pub-btn-primary !rounded-full !px-7 !py-3.5 !text-sm"
              >
                {city ? `Все модели — ${city}` : 'Все модели каталога'}
                {total > models.length ? <span className="tabular-nums opacity-70">({total})</span> : null}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
              </Link>
              <p className="font-body text-xs pub-text-faint">
                В каталоге доступны фильтры по возрасту, росту, параметрам и стоимости
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function pluralModels(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'анкета';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'анкеты';
  return 'анкет';
}
