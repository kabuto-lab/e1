'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Heart, Loader2 } from 'lucide-react';
import { Header } from '@/components/Header';
import { CatalogSectionsBar } from '@/components/CatalogSectionsBar';
import { Footer } from '@/components/Footer';
import { useAuthOrGuest } from '@/components/AuthProvider';
import { api } from '@/lib/api-client';
import { apiUrl } from '@/lib/api-url';
import {
  FAVORITES_CHANGED_EVENT,
  clearFavoriteModels,
  getFavoriteModels,
  notifyFavoritesChanged,
  removeFavoriteModel,
  removeSyncedFavoriteModels,
} from '@/lib/client-favorites';
import { formatPrice } from '@/lib/format-price';
import { publicMediaUrl } from '@/lib/public-media-url';

interface FavoriteCardItem {
  key: string;
  slug: string;
  displayName: string;
  photoUrl: string | null;
  rateHourly?: string | number | null;
  city?: string | null;
  modelId?: string;
  isPlacementActive?: boolean;
  viewToken?: string;
}

interface PublicModelBrief {
  id: string;
  slug: string;
  displayName: string;
  mainPhotoUrl: string | null;
  rateHourly?: string | number | null;
  physicalAttributes?: { city?: string } | null;
  isPlacementActive?: boolean;
}

/** Пакетная загрузка анкет избранного одним запросом вместо N обращений к /models/:slug. */
async function fetchPublicModelBriefs(slugs: string[]): Promise<Map<string, PublicModelBrief>> {
  const unique = Array.from(new Set(slugs.filter(Boolean))).slice(0, 50);
  if (unique.length === 0) return new Map();
  try {
    const res = await fetch(apiUrl(`/models/public/batch?slugs=${encodeURIComponent(unique.join(','))}`), { cache: 'no-store' });
    if (!res.ok) return new Map();
    const rows = (await res.json()) as PublicModelBrief[];
    return new Map(rows.map((row) => [row.slug, row]));
  } catch {
    return new Map();
  }
}

export default function FavoritesPage() {
  const { user, loading: authLoading } = useAuthOrGuest();
  const isClient = user?.role === 'client';
  const [items, setItems] = useState<FavoriteCardItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (authLoading) return;
    setLoading(true);
    try {
      const local = getFavoriteModels();
      const briefs = await fetchPublicModelBriefs(local.map((fav) => fav.slug));

      if (isClient) {
        // Переносим лайки, поставленные гостем до входа, в серверное избранное клиента.
        if (local.length > 0) {
          const syncedSlugs: string[] = [];
          for (const fav of local) {
            try {
              const modelId = fav.modelId ?? briefs.get(fav.slug)?.id;
              if (!modelId) continue;
              await api.addServerFavorite(modelId);
              syncedSlugs.push(fav.slug);
            } catch { /* при сбое сети оставляем анкету в localStorage для повторной синхронизации */ }
          }
          if (syncedSlugs.length === local.length) clearFavoriteModels();
          else if (syncedSlugs.length > 0) removeSyncedFavoriteModels(syncedSlugs);
        }
        const server = await api.getServerFavorites();
        setItems(server.map((m) => ({
          key: m.modelId,
          slug: m.slug,
          displayName: m.displayName,
          photoUrl: m.mainPhotoUrl,
          modelId: m.modelId,
        })));
        return;
      }

      const resolved = local.map((fav): FavoriteCardItem | null => {
        const brief = briefs.get(fav.slug);
        if (!brief) return null;
        return {
          key: fav.slug,
          slug: fav.slug,
          displayName: brief.displayName || fav.displayName,
          photoUrl: brief.mainPhotoUrl,
          rateHourly: brief.rateHourly ?? null,
          city: brief.physicalAttributes?.city ?? null,
          modelId: brief.id,
          isPlacementActive: brief.isPlacementActive,
          viewToken: fav.viewToken,
        };
      });
      setItems(resolved.filter((x): x is FavoriteCardItem => x !== null));
    } finally {
      setLoading(false);
    }
  }, [authLoading, isClient]);

  useEffect(() => {
    void load();
    if (isClient) return;
    const onChange = () => void load();
    window.addEventListener(FAVORITES_CHANGED_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      window.removeEventListener(FAVORITES_CHANGED_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
  }, [load, isClient]);

  const handleRemove = async (item: FavoriteCardItem) => {
    if (isClient && item.modelId) {
      const prev = items;
      setItems((cur) => cur.filter((x) => x.key !== item.key));
      try {
        await api.removeServerFavorite(item.modelId);
        notifyFavoritesChanged();
      } catch {
        setItems(prev);
      }
    } else {
      removeFavoriteModel(item.slug);
      setItems((cur) => cur.filter((x) => x.key !== item.key));
    }
  };

  return (
    <div className="pub-page flex min-h-screen flex-col pt-[var(--site-header-height)]">
      <Header variant="page" />
        <CatalogSectionsBar />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 md:px-8 md:py-12">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="pub-text font-display text-3xl font-bold md:text-[36px]">Избранное</h1>
            <p className="pub-text-muted mt-2 font-body text-sm">
              {isClient
                ? 'Ваши избранные анкеты сохранены в аккаунте и доступны с любого устройства.'
                : 'Сохранено в этом браузере — регистрация не нужна.'}
            </p>
          </div>
          {items.length > 0 ? (
            <span className="pub-text-faint font-body text-sm tabular-nums">{items.length}</span>
          ) : null}
        </div>

        {loading ? (
          <div className="pub-text-muted flex items-center justify-center gap-2 py-20 font-body text-sm">
            <Loader2 className="h-4 w-4 animate-spin" /> Загружаем избранное…
          </div>
        ) : items.length === 0 ? (
          <div className="pub-card rounded-2xl px-6 py-16 text-center">
            <Heart className="pub-text-faint mx-auto mb-4 h-10 w-10" strokeWidth={1.5} />
            <h2 className="pub-text font-display text-xl font-semibold">Пока пусто</h2>
            <p className="pub-text-muted mx-auto mt-2 max-w-md font-body text-sm leading-relaxed">
              Нажимайте на сердечко на карточках анкет в каталоге — они появятся здесь без регистрации.
            </p>
            <Link href="/#catalog" className="pub-btn-primary mt-6 inline-flex !rounded-full !px-6 !py-2.5 !text-sm">
              Перейти к каталогу
            </Link>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
            {items.map((item) => (
              <li key={item.key} className="pub-card group relative flex flex-col overflow-hidden rounded-[20px]">
                <Link
                  href={`/models/${encodeURIComponent(item.slug)}${item.viewToken ? `?t=${encodeURIComponent(item.viewToken)}` : ''}`}
                  className="flex flex-1 flex-col"
                >
                  <div className="pub-surface-2 relative aspect-[3/4] w-full overflow-hidden">
                    {item.photoUrl ? (
                      <Image
                        src={publicMediaUrl(item.photoUrl)}
                        alt={item.displayName}
                        fill
                        sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 280px"
                        unoptimized={item.photoUrl.startsWith('/pic-proxy/') || item.photoUrl.startsWith('/img-proxy/')}
                        className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    ) : null}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 to-transparent" />
                    {item.rateHourly && Number(item.rateHourly) > 0 ? (
                      <span className="absolute bottom-2.5 left-3 font-display text-[15px] font-bold text-white">
                        {formatPrice(item.rateHourly)} ₽ <span className="font-body text-[11px] font-normal text-white/65">/ час</span>
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-0.5 px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="pub-text truncate font-body text-[15px] font-semibold">{item.displayName}</span>
                      {item.city ? <span className="pub-text-muted shrink-0 font-body text-xs">{item.city}</span> : null}
                    </div>
                    {item.isPlacementActive === false ? (
                      <span className="pub-text-faint font-body text-[11px]">Показ завершён · доступны контакты</span>
                    ) : null}
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => void handleRemove(item)}
                  aria-label={`Убрать ${item.displayName} из избранного`}
                  title="Убрать из избранного"
                  className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/60 text-[#d4af37] backdrop-blur-md transition-opacity hover:opacity-80"
                >
                  <Heart className="h-4 w-4 fill-[#d4af37]" strokeWidth={2} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>
      <Footer />
    </div>
  );
}
