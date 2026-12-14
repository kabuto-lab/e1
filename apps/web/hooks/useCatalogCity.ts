'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_CATALOG_CITY,
  normalizeCatalogCity,
  readStoredCatalogCity,
  storeCatalogCity,
  type CatalogCity,
} from '@/lib/cities';

export const CATALOG_CITY_EVENT = 'catalog-city-change';

export function readCityFromLocation(): CatalogCity | '' {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return normalizeCatalogCity(params.get('city'));
}

export function writeCityToUrl(city: string, mode: 'replace' | 'push' = 'replace'): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (city) url.searchParams.set('city', city);
  else url.searchParams.delete('city');
  window.history[mode === 'push' ? 'pushState' : 'replaceState'](window.history.state, '', url);
}

export function broadcastCatalogCity(city: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CATALOG_CITY_EVENT, { detail: city }));
}

/**
 * Единое состояние выбранного города каталога: URL (?city=) ↔ localStorage ↔ шапка ↔ главная ↔ /models.
 * Без useSearchParams(), чтобы не требовать Suspense на статических страницах, где рендерится Header.
 */
export function useCatalogCity(options?: {
  defaultCity?: CatalogCity | '';
  syncUrl?: boolean;
}) {
  const defaultCity = options?.defaultCity ?? DEFAULT_CATALOG_CITY;
  const syncUrl = options?.syncUrl ?? false;
  const [city, setCityState] = useState<CatalogCity | ''>(defaultCity);

  useEffect(() => {
    const fromUrl = readCityFromLocation();
    const initial = fromUrl || readStoredCatalogCity() || defaultCity;
    setCityState(initial);
    if (initial) storeCatalogCity(initial);
    if (syncUrl) {
      writeCityToUrl(initial, 'replace');
      // Синхронизируем селектор города в шапке с начальным городом каталога (SSR/localStorage).
      broadcastCatalogCity(initial);
    }

    const onCustom = (e: Event) => {
      setCityState(normalizeCatalogCity((e as CustomEvent<string>).detail));
    };
    const onPop = () => {
      setCityState(readCityFromLocation() || defaultCity);
    };
    window.addEventListener(CATALOG_CITY_EVENT, onCustom);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener(CATALOG_CITY_EVENT, onCustom);
      window.removeEventListener('popstate', onPop);
    };
  }, [defaultCity, syncUrl]);

  const setCity = useCallback(
    (nextRaw: string, opts?: { pushUrl?: boolean }) => {
      const next = normalizeCatalogCity(nextRaw);
      setCityState(next);
      storeCatalogCity(next);
      broadcastCatalogCity(next);
      if (syncUrl) writeCityToUrl(next, opts?.pushUrl ? 'push' : 'replace');
    },
    [syncUrl],
  );

  return [city, setCity] as const;
}
