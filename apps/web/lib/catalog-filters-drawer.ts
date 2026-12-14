'use client';

/** События связки «кнопка Фильтры в фиксированной шапке» ↔ «дравер фильтров на главной». */
export const OPEN_CATALOG_FILTERS_EVENT = 'mymuse:open-catalog-filters';
export const CATALOG_FILTERS_STATE_EVENT = 'mymuse:catalog-filters-state';

export function openCatalogFilters(): void {
  if (typeof window === 'undefined') return;
  if (window.location.pathname !== '/') {
    // С внутренней страницы уходим на каталог и сразу открываем дравер фильтров.
    window.location.assign('/?filters=1#catalog');
    return;
  }
  window.dispatchEvent(new CustomEvent(OPEN_CATALOG_FILTERS_EVENT));
}

export function publishCatalogFiltersCount(count: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(CATALOG_FILTERS_STATE_EVENT, { detail: count }));
}
