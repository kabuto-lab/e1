'use client';

import { Building2, Landmark, Waves } from 'lucide-react';
import { useCatalogCity } from '@/hooks/useCatalogCity';
import { useCityCounts } from '@/hooks/useCityCounts';
import { CATALOG_CITIES, type CatalogCity } from '@/lib/cities';

const CITY_META: Record<CatalogCity, { label: string; icon: typeof Landmark }> = {
  Москва: { label: 'Москва', icon: Landmark },
  'Санкт-Петербург': { label: 'Петербург', icon: Building2 },
  Сочи: { label: 'Сочи', icon: Waves },
};

/** Компактные кнопки городов каталога (без «Все города», по умолчанию Москва). */
export function CatalogCityButtons({ className = '' }: { className?: string }) {
  const [city, setCity] = useCatalogCity({ syncUrl: true });
  const counts = useCityCounts();

  return (
    <div className={`flex items-center gap-1.5 ${className}`} role="group" aria-label="Город каталога">
      {CATALOG_CITIES.map((value) => {
        const meta = CITY_META[value];
        const Icon = meta.icon;
        const active = city === value;
        return (
          <button
            key={value}
            type="button"
            data-qa-city-button={value}
            aria-pressed={active}
            onClick={() => setCity(value)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left transition-all ${
              active
                ? 'border-[#d4af37]/65 bg-[#d4af37]/12 shadow-[0_4px_16px_-10px_rgba(212,175,55,0.6)]'
                : 'pub-border pub-card hover:border-[#d4af37]/40'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${active ? 'pub-gold' : 'pub-text-muted'}`} strokeWidth={1.8} aria-hidden />
            <span className={`whitespace-nowrap font-body text-[12px] leading-none ${active ? 'pub-text font-semibold' : 'pub-text-2 font-medium'}`}>
              {meta.label}
            </span>
            <span className={`font-body text-[11px] tabular-nums ${active ? 'pub-gold font-semibold' : 'pub-text-faint'}`}>
              {counts[value]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
