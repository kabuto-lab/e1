export const CATALOG_SORTS = [
  { value: 'rating', label: 'По рейтингу', orderBy: 'rating', order: 'desc' },
  { value: 'createdAt', label: 'Новые анкеты', orderBy: 'createdAt', order: 'desc' },
  { value: 'price_asc', label: 'Сначала дешевле', orderBy: 'price', order: 'asc' },
  { value: 'price_desc', label: 'Сначала дороже', orderBy: 'price', order: 'desc' },
  { value: 'displayName', label: 'По имени (А–Я)', orderBy: 'displayName', order: 'asc' },
] as const;

export type CatalogSort = (typeof CATALOG_SORTS)[number]['value'];

export interface CatalogFilterState {
  search: string;
  onlineOnly: boolean;
  priceMin: string;
  priceMax: string;
  ageMin: string;
  ageMax: string;
  heightMin: string;
  heightMax: string;
  weightMin: string;
  weightMax: string;
  bustMin: string;
  bustMax: string;
  districtOrMetro: string;
  premiumOnly: boolean;
  hasVideoOnly: boolean;
  programIds: string[];
  sort: CatalogSort;
}

export const DEFAULT_CATALOG_FILTERS: CatalogFilterState = {
  search: '',
  onlineOnly: false,
  priceMin: '',
  priceMax: '',
  ageMin: '',
  ageMax: '',
  heightMin: '',
  heightMax: '',
  weightMin: '',
  weightMax: '',
  bustMin: '',
  bustMax: '',
  districtOrMetro: '',
  premiumOnly: false,
  hasVideoOnly: false,
  programIds: [],
  sort: 'rating',
};

/** Только цифры, без ведущих нулей (кроме самого «0») и без переполнения разумной длины. */
export function sanitizeFilterNumber(raw: string, maxLength = 7): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return digits.slice(0, maxLength);
}

export function countActiveFilters(f: CatalogFilterState): number {
  let count = 0;
  if (f.search.trim()) count += 1;
  if (f.onlineOnly) count += 1;
  for (const key of ['priceMin', 'priceMax', 'ageMin', 'ageMax', 'heightMin', 'heightMax', 'weightMin', 'weightMax', 'bustMin', 'bustMax'] as const) {
    if (f[key].trim()) count += 1;
  }
  if (f.districtOrMetro.trim()) count += 1;
  if (f.premiumOnly) count += 1;
  if (f.hasVideoOnly) count += 1;
  if (f.programIds.length > 0) count += 1;
  if (f.sort !== DEFAULT_CATALOG_FILTERS.sort) count += 1;
  return count;
}

export function hasActiveFilters(f: CatalogFilterState): boolean {
  return countActiveFilters(f) > 0;
}

export function toggleProgramId(programIds: string[], id: string): string[] {
  return programIds.includes(id) ? programIds.filter((p) => p !== id) : [...programIds, id];
}

export interface CatalogQueryExtras {
  /** ISO-дата: только анкеты, созданные после неё (блок «Свежачок»). */
  createdAfter?: string;
  /** ID анкет, которые нужно исключить из выдачи (дедупликация с «Топ анкеты»). */
  excludeIds?: string[];
  /** Поднять закреплённые админом в «Новые» анкеты выше остальных свежих. */
  featuredNewFirst?: boolean;
}

export function buildCatalogParams(
  f: CatalogFilterState,
  city: string,
  offset: number,
  limit: number,
  extras?: CatalogQueryExtras,
): URLSearchParams {
  const sort = CATALOG_SORTS.find((s) => s.value === f.sort) ?? CATALOG_SORTS[0];
  const params = new URLSearchParams({
    orderBy: sort.orderBy,
    order: sort.order,
    limit: String(limit),
  });
  if (offset > 0) params.set('offset', String(offset));
  if (city) params.set('city', city);
  if (f.search.trim()) params.set('search', f.search.trim());
  if (f.onlineOnly) params.set('availabilityStatus', 'online');
  for (const key of ['priceMin', 'priceMax', 'ageMin', 'ageMax', 'heightMin', 'heightMax', 'weightMin', 'weightMax', 'bustMin', 'bustMax'] as const) {
    if (f[key].trim()) params.set(key, f[key].trim());
  }
  if (f.districtOrMetro.trim()) params.set('districtOrMetro', f.districtOrMetro.trim());
  if (f.premiumOnly) params.set('premiumOnly', 'true');
  if (f.hasVideoOnly) params.set('hasVideoOnly', 'true');
  for (const id of f.programIds) params.append('programIds', id);
  if (extras?.createdAfter) params.set('createdAfter', extras.createdAfter);
  if (extras?.excludeIds && extras.excludeIds.length > 0) params.set('excludeIds', extras.excludeIds.join(','));
  if (extras?.featuredNewFirst) params.set('featuredNewFirst', 'true');
  return params;
}
