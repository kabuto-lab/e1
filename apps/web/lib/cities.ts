/**
 * Фиксированный список городов — единый источник для кнопок городов в каталоге
 * и селекта «Город» в анкете модели. Значение = подпись = то, что пишется в базу
 * (`physicalAttributes.city`) и уходит параметром `city=` в `GET /models`.
 * Бэкенд фильтрует точным совпадением, поэтому написание менять только здесь.
 */
export const CITIES = ['Москва', 'Санкт-Петербург', 'Казань', 'Сочи'] as const;

export type City = (typeof CITIES)[number];

/**
 * Города в переключателе шапки, на главной и в каталоге (`/models`).
 * Казань остаётся в `CITIES` для форм анкеты, но в публичный ряд не выводится.
 */
export const CATALOG_CITIES = ['Москва', 'Санкт-Петербург', 'Сочи'] as const satisfies readonly City[];

export type CatalogCity = (typeof CATALOG_CITIES)[number];

export const DEFAULT_CATALOG_CITY: CatalogCity = 'Москва';

/** Ключ localStorage — выбранный город сохраняется между главной, каталогом и анкетой. */
export const CATALOG_CITY_STORAGE_KEY = 'mymuse_catalog_city';

const CITY_ALIASES: Record<string, CatalogCity> = {
  'москва': 'Москва',
  'moscow': 'Москва',
  'msk': 'Москва',
  'санкт-петербург': 'Санкт-Петербург',
  'санкт петербург': 'Санкт-Петербург',
  'петербург': 'Санкт-Петербург',
  'питер': 'Санкт-Петербург',
  'spb': 'Санкт-Петербург',
  'spb.ru': 'Санкт-Петербург',
  'piter': 'Санкт-Петербург',
  'сочи': 'Сочи',
  'sochi': 'Сочи',
  'sochi.ru': 'Сочи',
};

/**
 * Приводит значение из URL/localStorage к одному из публичных городов каталога.
 * Неизвестное или пустое значение → '' («Все города»).
 */
export function normalizeCatalogCity(raw: string | null | undefined): CatalogCity | '' {
  if (!raw) return '';
  const trimmed = raw.trim();
  if ((CATALOG_CITIES as readonly string[]).includes(trimmed)) return trimmed as CatalogCity;
  return CITY_ALIASES[trimmed.toLowerCase()] ?? '';
}

export function readStoredCatalogCity(): CatalogCity | '' {
  if (typeof window === 'undefined') return '';
  try {
    return normalizeCatalogCity(window.localStorage.getItem(CATALOG_CITY_STORAGE_KEY));
  } catch {
    return '';
  }
}

export function storeCatalogCity(city: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (city) window.localStorage.setItem(CATALOG_CITY_STORAGE_KEY, city);
    else window.localStorage.removeItem(CATALOG_CITY_STORAGE_KEY);
  } catch {
    // localStorage может быть недоступен (приватный режим) — переключение всё равно работает в рамках вкладки.
  }
}

/**
 * Опции селекта города в анкете: «Не указан» (город необязателен) + города из `CITIES`.
 * Если текущее значение анкеты непустое и не из списка (например, «СПб» из бота),
 * добавляется пункт «<значение> (не из списка)», чтобы сохранение без правки его не теряло.
 * Сравнение строгое (без trim и регистра) — как точное совпадение в фильтре бэкенда.
 */
export function buildCityOptions(
  current: string | null | undefined,
): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [
    { value: '', label: 'Не указан' },
    ...CITIES.map((city) => ({ value: city, label: city })),
  ];
  if (current && !(CITIES as readonly string[]).includes(current)) {
    options.push({ value: current, label: `${current} (не из списка)` });
  }
  return options;
}
