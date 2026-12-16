'use client';

import { useState, useEffect, useCallback } from 'react';
import { Heart } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { isFavoriteSlug, notifyFavoritesChanged, toggleFavoriteModel } from '@/lib/client-favorites';
import { api } from '@/lib/api-client';
import { ymGoal } from '@/lib/metrika';

type ServerFav = { modelId: string };
let sharedServerFavorites: Promise<ServerFav[]> | null = null;

/** Один запрос избранного на каталог вместо N+1 на каждой карточке. */
function fetchSharedServerFavorites(): Promise<ServerFav[]> {
  if (!sharedServerFavorites) {
    sharedServerFavorites = api.getServerFavorites().catch((err) => {
      sharedServerFavorites = null;
      throw err;
    });
  }
  return sharedServerFavorites;
}

interface IProps {
  slug: string;
  displayName: string;
  modelId?: string;
  /** Подписанный токен просмотра анкеты (сохраняется в локальное избранное на 1 час). */
  viewToken?: string;
  className?: string;
  /** Показывать гостю — избранное сохраняется в localStorage (как на референсе) */
  allowGuest?: boolean;
  size?: 'sm' | 'md';
}

export function ModelFavoriteButton({
  slug,
  displayName,
  modelId,
  viewToken,
  className = '',
  allowGuest = false,
  size = 'md',
}: IProps) {
  const { user } = useAuth();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user?.role !== 'client' || !modelId) {
      setOn(isFavoriteSlug(slug));
      return;
    }
    let cancelled = false;
    fetchSharedServerFavorites()
      .then((list) => {
        if (!cancelled) setOn(list.some((f) => f.modelId === modelId));
      })
      .catch(() => {
        if (!cancelled) setOn(isFavoriteSlug(slug));
      });
    return () => { cancelled = true; };
  }, [slug, modelId, user?.role]);

  const toggle = useCallback(async () => {
    if (busy) return;
    const next = !on;
    setOn(next);
    if (next) ymGoal('favorite_add', modelId ? { modelId } : { slug });

    if (user?.role === 'client' && modelId) {
      setBusy(true);
      try {
        if (next) {
          await api.addServerFavorite(modelId);
        } else {
          await api.removeServerFavorite(modelId);
        }
        sharedServerFavorites = null;
        notifyFavoritesChanged();
      } catch {
        setOn(!next);
      } finally {
        setBusy(false);
      }
    } else {
      toggleFavoriteModel(slug, displayName, modelId, viewToken);
    }
  }, [busy, on, modelId, slug, displayName, viewToken, user?.role]);

  if (!allowGuest && user?.role !== 'client') return null;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void toggle();
      }}
      disabled={busy}
      className={`inline-flex items-center justify-center rounded-full pub-fav-btn border backdrop-blur-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/45 disabled:opacity-60 ${
        size === 'sm' ? 'h-8 w-8' : 'h-10 w-10'
      } ${className}`}
      aria-label={on ? 'Убрать из избранного' : 'В избранное'}
      title={on ? 'В избранном' : 'В избранное'}
    >
      <Heart className={`${size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} ${on ? 'fill-[#d4af37]' : ''}`} strokeWidth={2} aria-hidden />
    </button>
  );
}
