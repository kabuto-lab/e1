'use client';

import { useEffect, useState } from 'react';
import { apiUrl } from '@/lib/api-url';
import { CATALOG_CITIES, type CatalogCity } from '@/lib/cities';

export type CityCounts = Record<CatalogCity, number> & { all: number };

const EMPTY_COUNTS: CityCounts = {
  Москва: 0,
  'Санкт-Петербург': 0,
  Сочи: 0,
  all: 0,
};

let cachedCounts: CityCounts | null = null;
let inflight: Promise<CityCounts> | null = null;

async function fetchCounts(): Promise<CityCounts> {
  const entries = await Promise.all(
    CATALOG_CITIES.map(async (city) => {
      try {
        const res = await fetch(apiUrl(`/models?city=${encodeURIComponent(city)}&limit=1`));
        if (!res.ok) return [city, 0] as const;
        const header = res.headers.get('X-Total-Count');
        const total = header ? parseInt(header, 10) : (await res.json()).length;
        return [city, Number.isFinite(total) ? total : 0] as const;
      } catch {
        return [city, 0] as const;
      }
    }),
  );
  const next = { ...EMPTY_COUNTS };
  for (const [city, count] of entries) next[city] = count;
  next.all = entries.reduce((sum, [, count]) => sum + count, 0);
  cachedCounts = next;
  return next;
}

/** Счётчики опубликованных анкет по городам каталога (кешируются на время сессии). */
export function useCityCounts(enabled = true): CityCounts {
  const [counts, setCounts] = useState<CityCounts>(cachedCounts ?? EMPTY_COUNTS);

  useEffect(() => {
    if (!enabled) return;
    if (cachedCounts) {
      setCounts(cachedCounts);
      return;
    }
    let cancelled = false;
    inflight ??= fetchCounts().finally(() => {
      inflight = null;
    });
    inflight.then((next) => {
      if (!cancelled) setCounts(next);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return counts;
}
