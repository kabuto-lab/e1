'use client';

import { Building2, Landmark, Waves } from 'lucide-react';
import { useCatalogCity } from '@/hooks/useCatalogCity';
import { useCityCounts } from '@/hooks/useCityCounts';
import { CATALOG_CITIES, type CatalogCity } from '@/lib/cities';

const CITY_META: Record<CatalogCity, { label: string; icon: typeof Landmark }> = {
  Москва: { label: 'Москва', icon: Landmark },
  'Санкт-Петербург': { label: 'Питер', icon: Building2 },
  Сочи: { label: 'Сочи', icon: Waves },
};

/**
 * Компактные кнопки городов каталога — тем же блоком, что и действия справа в шапке
 * (иконка + две строки: название / счётчик), для симметрии.
 */
export function CatalogCityButtons({ className = '' }: { className?: string }) {
  const [city, setCity] = useCatalogCity({ syncUrl: true });
  const counts = useCityCounts();

  return (
    <div className={`flex items-center gap-2.5 lg:gap-12 ${className}`} role="group" aria-label="Город каталога">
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
            className="group flex items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--pub-gold-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/40"
          >
            <Icon
              className={`h-[22px] w-[22px] shrink-0 transition-transform duration-200 group-hover:scale-105 md:h-6 md:w-6 ${
                active ? 'pub-gold' : 'pub-text-muted group-hover:text-[var(--pub-gold-text)]'
              }`}
              strokeWidth={1.8}
              aria-hidden
            />
            <span className="flex flex-col items-start text-left leading-tight">
              <span className={`font-body text-[13px] font-semibold ${active ? 'pub-text' : 'pub-text-2'}`}>
                {meta.label}
              </span>
              <span className={`font-body text-[11px] tabular-nums ${active ? 'pub-gold' : 'pub-text-muted'}`}>
                {counts[value]}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
