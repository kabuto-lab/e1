const STORAGE_KEY = 'lovnge_client_favorites_v1';
export const FAVORITES_CHANGED_EVENT = 'mymuse-favorites-changed';

export type FavoriteModel = {
  slug: string;
  displayName: string;
  addedAt: number;
  /** ID анкеты, если известен — нужен для переноса гостевых лайков в аккаунт клиента. */
  modelId?: string;
  /** Подписанный токен просмотра (TTL 1 час), выданный пока анкета была в каталоге. */
  viewToken?: string;
};

function readAll(): FavoriteModel[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is FavoriteModel =>
          x &&
          typeof x === 'object' &&
          typeof (x as FavoriteModel).slug === 'string' &&
          typeof (x as FavoriteModel).displayName === 'string',
      )
      .map((x) => ({
        slug: x.slug.trim(),
        displayName: x.displayName.trim() || x.slug,
        addedAt: typeof x.addedAt === 'number' ? x.addedAt : Date.now(),
        ...(typeof x.modelId === 'string' && x.modelId.trim() ? { modelId: x.modelId.trim() } : {}),
        ...(typeof x.viewToken === 'string' && x.viewToken.trim() ? { viewToken: x.viewToken.trim() } : {}),
      }))
      .filter((x) => x.slug.length > 0);
  } catch {
    return [];
  }
}

function writeAll(items: FavoriteModel[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent(FAVORITES_CHANGED_EVENT));
}

export function getFavoriteModels(): FavoriteModel[] {
  const list = readAll();
  const seen = new Set<string>();
  const out: FavoriteModel[] = [];
  for (const x of list) {
    const k = x.slug.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out.sort((a, b) => b.addedAt - a.addedAt);
}

export function isFavoriteSlug(slug: string): boolean {
  const s = slug.trim().toLowerCase();
  return readAll().some((x) => x.slug.toLowerCase() === s);
}

export function addFavoriteModel(slug: string, displayName: string, modelId?: string, viewToken?: string) {
  const s = slug.trim();
  if (!s) return;
  const list = readAll().filter((x) => x.slug.toLowerCase() !== s.toLowerCase());
  const id = modelId?.trim();
  const token = viewToken?.trim();
  list.push({
    slug: s,
    displayName: displayName.trim() || s,
    addedAt: Date.now(),
    ...(id ? { modelId: id } : {}),
    ...(token ? { viewToken: token } : {}),
  });
  writeAll(list);
}

export function removeFavoriteModel(slug: string) {
  const s = slug.trim().toLowerCase();
  writeAll(readAll().filter((x) => x.slug.toLowerCase() !== s));
}

export function toggleFavoriteModel(slug: string, displayName: string, modelId?: string, viewToken?: string): boolean {
  if (isFavoriteSlug(slug)) {
    removeFavoriteModel(slug);
    return false;
  }
  addFavoriteModel(slug, displayName, modelId, viewToken);
  return true;
}

/** Очищает локальное избранное после переноса в аккаунт клиента. */
export function clearFavoriteModels() {
  writeAll([]);
}

/** Удаляет только успешно перенесённые на сервер анкеты (при сбое сети остальные остаются локально). */
export function removeSyncedFavoriteModels(slugs: string[]) {
  const synced = new Set(slugs.map((s) => s.trim().toLowerCase()));
  writeAll(readAll().filter((x) => !synced.has(x.slug.toLowerCase())));
}

/** Уведомляет шапку и карточки об изменении серверного избранного (без перезагрузки страницы). */
export function notifyFavoritesChanged() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(FAVORITES_CHANGED_EVENT));
}
