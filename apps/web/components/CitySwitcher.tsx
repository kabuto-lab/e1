'use client';

import { useState } from 'react';
import { Check, ChevronDown, MapPin } from 'lucide-react';
import { CATALOG_CITIES, type CatalogCity } from '@/lib/cities';
import { useCatalogCity } from '@/hooks/useCatalogCity';
import { useCityCounts } from '@/hooks/useCityCounts';

const SHORT_LABEL: Record<CatalogCity, string> = {
  Москва: 'Москва',
  'Санкт-Петербург': 'Петербург',
  Сочи: 'Сочи',
};

export function CitySwitcher({
  variant = 'header',
  defaultCity = '',
  syncUrl = true,
  allowAll = false,
  breakpoint = 'md',
  className = '',
}: {
  variant?: 'header' | 'headerAction' | 'page';
  defaultCity?: CatalogCity | '';
  syncUrl?: boolean;
  allowAll?: boolean;
  /** С какого брейкпоинта показывать десктопный сегмент (до него — выпадающий список) */
  breakpoint?: 'md' | 'xl';
  className?: string;
}) {
  const [city, setCity] = useCatalogCity({ defaultCity, syncUrl });
  const counts = useCityCounts();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (variant === 'page') {
    const items: { value: CatalogCity | ''; label: string; count: number }[] = [
      ...(allowAll ? [{ value: '' as const, label: 'Все города', count: counts.all }] : []),
      ...CATALOG_CITIES.map((c) => ({ value: c, label: c, count: counts[c] })),
    ];
    return (
      <div className={`flex flex-wrap items-center gap-2 ${className}`} role="group" aria-label="Выбор города">
        {items.map((item) => {
          const active = city === item.value;
          return (
            <button
              key={item.value || 'all'}
              type="button"
              onClick={() => setCity(item.value)}
              aria-pressed={active}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 font-body text-sm font-medium transition-colors ${
                active
                  ? 'pub-btn-primary !rounded-full !px-4 !py-2 !text-sm border-transparent'
                  : 'pub-border pub-pill pub-text-2 pub-hover-gold pub-hover-text-gold border'
              }`}
            >
              <span>{item.label}</span>
              <span className={`text-xs tabular-nums ${active ? 'opacity-65' : 'pub-text-faint'}`}>
                {item.count}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  const activeLabel = city ? SHORT_LABEL[city] : 'Все города';

  if (variant === 'headerAction') {
    const options: { value: CatalogCity | ''; label: string; count: number }[] = [
      ...(allowAll ? [{ value: '' as const, label: 'Все города', count: counts.all }] : []),
      ...CATALOG_CITIES.map((c) => ({ value: c as CatalogCity | '', label: c, count: counts[c] })),
    ];
    const listbox = mobileOpen ? (
      <>
        <button
          type="button"
          className="fixed inset-0 z-[140] cursor-default"
          aria-label="Закрыть выбор города"
          onClick={() => setMobileOpen(false)}
        />
        <div
          role="listbox"
          aria-label="Город"
          className="pub-drawer pub-border absolute right-0 top-full z-[150] mt-2 w-60 overflow-hidden rounded-xl border p-1.5 shadow-2xl md:left-0 md:right-auto"
        >
          <div className="pub-text-faint px-3 pb-1.5 pt-1 font-body text-[10px] uppercase tracking-wider">Выберите город</div>
          {options.map((opt) => {
            const active = city === opt.value;
            return (
              <button
                key={opt.value || 'all'}
                type="button"
                role="option"
                data-city={opt.value || 'all'}
                aria-selected={active}
                onClick={() => {
                  setCity(opt.value);
                  setMobileOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left font-body text-sm transition-colors ${
                  active ? 'pub-gold' : 'pub-text-2 hover:opacity-80'
                }`}
                style={active ? { backgroundColor: 'var(--pub-gold-soft)' } : undefined}
              >
                <span>{opt.label}</span>
                <span className="pub-text-faint flex items-center gap-2 text-xs tabular-nums">
                  {opt.count}
                  {active ? <Check className="pub-gold h-4 w-4" aria-hidden /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </>
    ) : null;

    return (
      <div className={`relative ${className}`}>
        {/* Десктоп: две строки, как правые пункты шапки */}
        <button
          type="button"
          data-qa-city-trigger
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          aria-haspopup="listbox"
          title="Выбрать город"
          className="group hidden items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--pub-gold-soft)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/40 md:inline-flex"
        >
          <MapPin className="pub-gold h-5 w-5 shrink-0 md:h-[22px] md:w-[22px]" strokeWidth={1.8} aria-hidden />
          <span className="flex flex-col items-start text-left leading-tight">
            <span className="pub-text-muted block text-left font-body text-[10.5px]">Город</span>
            <span className="pub-text inline-flex items-center gap-1 whitespace-nowrap text-left font-body text-[12px] font-semibold">
              {activeLabel}
              <ChevronDown className={`pub-gold h-3.5 w-3.5 transition-transform ${mobileOpen ? 'rotate-180' : ''}`} aria-hidden />
            </span>
          </span>
        </button>

        {/* Мобилка: компактная кнопка «Москва ▾» рядом с фильтрами, как в референсе */}
        <button
          type="button"
          data-qa-city-trigger
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          aria-haspopup="listbox"
          aria-label={`Город: ${activeLabel}`}
          className="pub-border pub-pill pub-text inline-flex h-10 items-center gap-1 rounded-full border px-2.5 font-body text-xs font-medium md:hidden"
        >
          <MapPin className="pub-gold h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
          <span className="max-w-[64px] truncate min-[400px]:max-w-[76px]">{activeLabel}</span>
          <ChevronDown className={`pub-text-faint h-3.5 w-3.5 shrink-0 transition-transform ${mobileOpen ? 'rotate-180' : ''}`} aria-hidden />
        </button>

        {listbox}
      </div>
    );
  }

  return (
    <>
      {/* Десктоп — компактный сегмент как city-select в шапке референса */}
      <div
        className={`${breakpoint === 'xl' ? 'hidden xl:inline-flex' : 'hidden md:inline-flex'} pub-border pub-pill items-center rounded-full border p-0.5 ${className}`}
        role="group"
        aria-label="Город"
      >
        {CATALOG_CITIES.map((c) => {
          const active = city === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => setCity(c)}
              title={`${c} · анкет: ${counts[c]}`}
              aria-pressed={active}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-body text-[12px] font-medium leading-none transition-colors ${
                active ? 'pub-gold-soft pub-gold shadow-[inset_0_0_0_1px_var(--pub-gold-border)]' : 'pub-text-muted hover:opacity-100'
              }`}
              style={active ? { backgroundColor: 'var(--pub-gold-soft)' } : undefined}
            >
              <span>{SHORT_LABEL[c]}</span>
              <span className={`text-[10px] tabular-nums ${active ? 'opacity-70' : 'pub-text-faint'}`}>
                {counts[c]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Мобилка/планшет — кнопка с выпадающим списком городов */}
      <div className={`relative ${breakpoint === 'xl' ? 'xl:hidden' : 'md:hidden'} ${className}`}>
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          aria-haspopup="listbox"
          className="pub-border pub-pill pub-text inline-flex h-9 items-center gap-1.5 rounded-full border px-3 font-body text-xs font-medium"
        >
          <MapPin className="pub-gold h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          <span>{activeLabel}</span>
          <ChevronDown className={`pub-text-faint h-3.5 w-3.5 transition-transform ${mobileOpen ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {mobileOpen ? (
          <>
            <button
              type="button"
              className="fixed inset-0 z-[140] cursor-default"
              aria-label="Закрыть выбор города"
              onClick={() => setMobileOpen(false)}
            />
            <div
              role="listbox"
              aria-label="Город"
              className="pub-drawer pub-border absolute left-0 top-full z-[150] mt-2 w-52 overflow-hidden rounded-xl border p-1 shadow-2xl"
            >
              {allowAll ? (
                <button
                  type="button"
                  role="option"
                  aria-selected={!city}
                  onClick={() => {
                    setCity('');
                    setMobileOpen(false);
                  }}
                  className="pub-text-2 flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left font-body text-sm hover:opacity-80"
                >
                  <span>Все города</span>
                  <span className="pub-text-faint text-xs">{counts.all}</span>
                </button>
              ) : null}
              {CATALOG_CITIES.map((c) => {
                const active = city === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      setCity(c);
                      setMobileOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left font-body text-sm transition-colors ${
                      active ? 'pub-gold' : 'pub-text-2 hover:opacity-80'
                    }`}
                    style={active ? { backgroundColor: 'var(--pub-gold-soft)' } : undefined}
                  >
                    <span>{c}</span>
                    <span className="pub-text-faint flex items-center gap-2 text-xs">
                      {counts[c]}
                      {active ? <Check className="pub-gold h-4 w-4" aria-hidden /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
