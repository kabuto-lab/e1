'use client';

import { RotateCcw, Search, X } from 'lucide-react';
import { SelectDropdown } from '@/components/SelectDropdown';
import {
  CATALOG_SORTS,
  DEFAULT_CATALOG_FILTERS,
  countActiveFilters,
  hasActiveFilters,
  sanitizeFilterNumber,
  type CatalogFilterState,
} from '@/lib/catalog-filters';

function RangeRow({
  label,
  unit,
  minKey,
  maxKey,
  minPlaceholder,
  maxPlaceholder,
  maxLength,
  value,
  onChange,
}: {
  label: string;
  unit?: string;
  minKey: keyof CatalogFilterState;
  maxKey: keyof CatalogFilterState;
  minPlaceholder: string;
  maxPlaceholder: string;
  maxLength?: number;
  value: CatalogFilterState;
  onChange: (next: CatalogFilterState) => void;
}) {
  const inputCls =
    'pub-border pub-surface-2 pub-text w-full rounded-lg border px-2.5 py-2 font-body text-[13px] tabular-nums placeholder:opacity-35 focus:border-[#d4af37]/50 focus:outline-none';
  return (
    <div>
      <span className="pub-text-2 mb-1.5 block font-body text-xs font-medium">
        {label}{unit ? <span className="pub-text-faint font-normal">, {unit}</span> : null}
      </span>
      <div className="grid grid-cols-2 gap-2">
        <input
          type="text"
          inputMode="numeric"
          aria-label={`${label} от`}
          placeholder={minPlaceholder}
          value={String(value[minKey])}
          onChange={(e) => onChange({ ...value, [minKey]: sanitizeFilterNumber(e.target.value, maxLength) })}
          className={inputCls}
        />
        <input
          type="text"
          inputMode="numeric"
          aria-label={`${label} до`}
          placeholder={maxPlaceholder}
          value={String(value[maxKey])}
          onChange={(e) => onChange({ ...value, [maxKey]: sanitizeFilterNumber(e.target.value, maxLength) })}
          className={inputCls}
        />
      </div>
    </div>
  );
}

export function CatalogFiltersPanel({
  value,
  onChange,
  resultCount,
  loading,
  mobile = false,
  onClose,
}: {
  value: CatalogFilterState;
  onChange: (next: CatalogFilterState) => void;
  resultCount: number;
  loading: boolean;
  mobile?: boolean;
  onClose?: () => void;
}) {
  const dirty = hasActiveFilters(value);
  const activeCount = countActiveFilters(value);

  const body = (
    <div className="space-y-4">
      <div>
        <label htmlFor={mobile ? 'catalog-search-mobile' : 'catalog-search'} className="pub-text-2 mb-1.5 block font-body text-xs font-medium">
          Поиск по имени
        </label>
        <div className="relative">
          <Search className="pub-text-faint pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" strokeWidth={2} aria-hidden />
          <input
            id={mobile ? 'catalog-search-mobile' : 'catalog-search'}
            type="search"
            value={value.search}
            maxLength={80}
            onChange={(e) => onChange({ ...value, search: e.target.value })}
            placeholder="Например, Анна"
            className="pub-border pub-surface-2 pub-text w-full rounded-lg border py-2.5 pl-9 pr-8 font-body text-sm placeholder:opacity-35 focus:border-[#d4af37]/50 focus:outline-none"
          />
          {value.search ? (
            <button
              type="button"
              onClick={() => onChange({ ...value, search: '' })}
              aria-label="Очистить поиск"
              className="pub-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={value.onlineOnly}
        onClick={() => onChange({ ...value, onlineOnly: !value.onlineOnly })}
        className="pub-border pub-surface-2 flex w-full items-center justify-between rounded-lg border px-3 py-2.5"
      >
        <span className="flex items-center gap-2 font-body text-sm">
          <span className={`h-2 w-2 rounded-full ${value.onlineOnly ? 'bg-emerald-500' : 'pub-surface-2'}`} />
          <span className="pub-text">Только онлайн</span>
        </span>
        <span className={`relative h-5 w-9 rounded-full transition-colors ${value.onlineOnly ? 'bg-[#d4af37]' : 'pub-border bg-black/10'}`}>
          <span className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${value.onlineOnly ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
        </span>
      </button>

      <RangeRow label="Цена за час" unit="₽" minKey="priceMin" maxKey="priceMax" minPlaceholder="От" maxPlaceholder="До" value={value} onChange={onChange} />
      <RangeRow label="Возраст" unit="лет" minKey="ageMin" maxKey="ageMax" minPlaceholder="От" maxPlaceholder="До" maxLength={3} value={value} onChange={onChange} />
      <RangeRow label="Рост" unit="см" minKey="heightMin" maxKey="heightMax" minPlaceholder="От" maxPlaceholder="До" maxLength={3} value={value} onChange={onChange} />
      <RangeRow label="Вес" unit="кг" minKey="weightMin" maxKey="weightMax" minPlaceholder="От" maxPlaceholder="До" maxLength={3} value={value} onChange={onChange} />
      <RangeRow label="Размер груди" minKey="bustMin" maxKey="bustMax" minPlaceholder="От" maxPlaceholder="До" maxLength={2} value={value} onChange={onChange} />

      <div>
        <label className="pub-text-2 mb-1.5 block font-body text-xs font-medium">Сортировка</label>
        <SelectDropdown
          size="md"
          value={value.sort}
          onChange={(sort) => onChange({ ...value, sort: sort as CatalogFilterState['sort'] })}
          options={CATALOG_SORTS.map((s) => ({ value: s.value, label: s.label }))}
        />
      </div>
    </div>
  );

  const resetButton = dirty ? (
    <button
      type="button"
      onClick={() => onChange(DEFAULT_CATALOG_FILTERS)}
      className="pub-text-muted inline-flex items-center gap-1 font-body text-xs transition-colors hover:text-[#d4af37]"
    >
      <RotateCcw className="h-3 w-3" strokeWidth={2} aria-hidden />
      Сбросить{activeCount ? ` (${activeCount})` : ''}
    </button>
  ) : null;

  if (mobile) {
    return (
      <div className="fixed inset-0 z-[220] lg:hidden" role="dialog" aria-modal="true" aria-label="Фильтры каталога">
        <button type="button" className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} aria-label="Закрыть фильтры" />
        <div className="pub-drawer absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-[24px] border-t pub-border">
          <div className="flex items-center justify-between border-b pub-border px-5 py-4">
            <h2 className="pub-text font-display text-base font-semibold">Фильтры{activeCount ? ` · ${activeCount}` : ''}</h2>
            {resetButton}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{body}</div>
          <div className="border-t pub-border p-4">
            <button type="button" onClick={onClose} className="pub-btn-primary w-full justify-center !rounded-xl !py-3 !text-sm">
              {loading ? 'Ищем…' : `Показать анкеты (${resultCount})`}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <aside className="pub-card hidden self-start rounded-2xl p-4 lg:sticky lg:top-[calc(var(--site-header-height)+16px)] lg:block" aria-label="Фильтры каталога">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="pub-text font-display text-sm font-semibold">Фильтры</h2>
        {resetButton}
      </div>
      {body}
    </aside>
  );
}
