'use client';

import { Check, RotateCcw, Search, X } from 'lucide-react';
import { SelectDropdown } from '@/components/SelectDropdown';
import { formatPrice } from '@/lib/format-price';
import {
  CATALOG_SORTS,
  DEFAULT_CATALOG_FILTERS,
  countActiveFilters,
  hasActiveFilters,
  sanitizeFilterNumber,
  toggleProgramId,
  type CatalogFilterState,
} from '@/lib/catalog-filters';
import type { ModelProgram } from '@/types/model';

function FilterSwitch({
  label,
  dotClass,
  checked,
  onToggle,
}: {
  label: string;
  dotClass?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="pub-border pub-surface-2 flex w-full items-center justify-between rounded-lg border px-3 py-2.5"
    >
      <span className="flex items-center gap-2 font-body text-sm">
        {dotClass ? <span className={`h-2 w-2 shrink-0 rounded-full ${checked ? dotClass : 'pub-border border bg-transparent'}`} /> : null}
        <span className="pub-text">{label}</span>
      </span>
      <span className={`relative h-5 w-9 rounded-full transition-colors ${checked ? 'bg-[#d4af37]' : 'pub-border bg-black/10'}`}>
        <span className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
      </span>
    </button>
  );
}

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
  programs = [],
  mobile = false,
  drawer,
  onClose,
}: {
  value: CatalogFilterState;
  onChange: (next: CatalogFilterState) => void;
  resultCount: number;
  loading: boolean;
  programs?: ModelProgram[];
  /** @deprecated Используйте drawer — оставлено для обратной совместимости. */
  mobile?: boolean;
  /** Выезжающая панель: bottom-sheet на мобиле, правый сайдбар на десктопе (lg+). */
  drawer?: boolean;
  onClose?: () => void;
}) {
  const dirty = hasActiveFilters(value);
  const activeCount = countActiveFilters(value);
  const isDrawer = drawer ?? mobile;

  const body = (
    <div className="space-y-4">
      <div>
        <label htmlFor="catalog-search" className="pub-text-2 mb-1.5 block font-body text-xs font-medium">
          Поиск по имени
        </label>
        <div className="relative">
          <Search className="pub-text-faint pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" strokeWidth={2} aria-hidden />
          <input
            id="catalog-search"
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

      <div>
        <label htmlFor="catalog-metro" className="pub-text-2 mb-1.5 block font-body text-xs font-medium">
          Метро или район
        </label>
        <input
          id="catalog-metro"
          type="text"
          value={value.districtOrMetro}
          maxLength={80}
          onChange={(e) => onChange({ ...value, districtOrMetro: e.target.value })}
          placeholder="Например, Арбат"
          className="pub-border pub-surface-2 pub-text w-full rounded-lg border px-3 py-2.5 font-body text-sm placeholder:opacity-35 focus:border-[#d4af37]/50 focus:outline-none"
        />
      </div>

      <FilterSwitch
        label="Только онлайн"
        dotClass="bg-emerald-500"
        checked={value.onlineOnly}
        onToggle={() => onChange({ ...value, onlineOnly: !value.onlineOnly })}
      />
      <FilterSwitch
        label="Премиум (от 15 000 ₽/час)"
        checked={value.premiumOnly}
        onToggle={() => onChange({ ...value, premiumOnly: !value.premiumOnly })}
      />
      <FilterSwitch
        label="Только с видео"
        checked={value.hasVideoOnly}
        onToggle={() => onChange({ ...value, hasVideoOnly: !value.hasVideoOnly })}
      />

      <RangeRow label="Цена за час" unit="₽" minKey="priceMin" maxKey="priceMax" minPlaceholder="От" maxPlaceholder="До" value={value} onChange={onChange} />
      <RangeRow label="Возраст" unit="лет" minKey="ageMin" maxKey="ageMax" minPlaceholder="От" maxPlaceholder="До" maxLength={3} value={value} onChange={onChange} />
      <RangeRow label="Рост" unit="см" minKey="heightMin" maxKey="heightMax" minPlaceholder="От" maxPlaceholder="До" maxLength={3} value={value} onChange={onChange} />
      <RangeRow label="Вес" unit="кг" minKey="weightMin" maxKey="weightMax" minPlaceholder="От" maxPlaceholder="До" maxLength={3} value={value} onChange={onChange} />
      <RangeRow label="Размер груди" minKey="bustMin" maxKey="bustMax" minPlaceholder="От" maxPlaceholder="До" maxLength={2} value={value} onChange={onChange} />

      {programs.length > 0 ? (
        <fieldset>
          <legend className="pub-text-2 mb-1.5 font-body text-xs font-medium">Программы и допуслуги</legend>
          <div className="pub-border max-h-52 space-y-1 overflow-y-auto rounded-lg border p-1.5">
            {programs.map((program) => {
              const checked = value.programIds.includes(program.id);
              const title = program.russianName?.trim() || program.name;
              const price = program.priceLabel
                ?? (program.price != null && Number(program.price) > 0
                  ? `${program.priceFrom ? 'от ' : ''}${formatPrice(program.price)} ₽`
                  : null);
              return (
                <label
                  key={program.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 font-body text-xs transition-colors ${
                    checked ? 'bg-[#d4af37]/12 pub-text' : 'pub-text-2 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onChange({ ...value, programIds: toggleProgramId(value.programIds, program.id) })}
                    className="sr-only"
                  />
                  <span
                    aria-hidden
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      checked ? 'border-[#d4af37] bg-[#d4af37] text-black' : 'pub-border'
                    }`}
                  >
                    {checked ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                  </span>
                  <span className="min-w-0 flex-1 truncate" title={title}>{title}</span>
                  {price ? <span className="pub-text-faint shrink-0 tabular-nums">{price}</span> : null}
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      <div>
        <label className="pub-text-2 mb-1.5 block font-body text-xs font-medium">Сортировка</label>
        <SelectDropdown
          pub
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

  if (isDrawer) {
    return (
      <div
        className="fixed inset-0 z-[220] flex items-end lg:items-stretch lg:justify-end"
        role="dialog"
        aria-modal="true"
        aria-label="Фильтры каталога"
      >
        <button type="button" className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} aria-label="Закрыть фильтры" />
        <div className="pub-drawer relative flex max-h-[88dvh] w-full flex-col rounded-t-[24px] border-t pub-border shadow-2xl lg:h-full lg:max-h-none lg:w-[380px] lg:rounded-none lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between border-b pub-border px-5 py-4">
            <h2 className="pub-text font-display text-base font-semibold">Фильтры{activeCount ? ` · ${activeCount}` : ''}</h2>
            <div className="flex items-center gap-3">
              {resetButton}
              <button type="button" onClick={onClose} aria-label="Закрыть панель фильтров" className="pub-text-muted rounded-lg p-1 hover:text-[#d4af37]">
                <X className="h-5 w-5" />
              </button>
            </div>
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
    <aside className="pub-card self-start rounded-2xl p-4" aria-label="Фильтры каталога">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="pub-text font-display text-sm font-semibold">Фильтры</h2>
        {resetButton}
      </div>
      {body}
    </aside>
  );
}
