'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuthOrGuest } from '@/components/AuthProvider';
import { FAVORITES_CHANGED_EVENT, getFavoriteModels } from '@/lib/client-favorites';
import { api } from '@/lib/api-client';

/**
 * Количество анкет в избранном для шапки: у клиента — серверный список,
 * у гостя/модели — localStorage. Обновляется при клике на сердечко и между вкладками.
 */
export function useFavoriteCount(): number | null {
  const { user, loading } = useAuthOrGuest();
  const isClient = user?.role === 'client';
  const [count, setCount] = useState<number | null>(null);

  const refresh = useCallback(async () => {
    if (loading) return;
    if (isClient) {
      try {
        const list = await api.getServerFavorites();
        setCount(list.length);
        return;
      } catch {
        // fallback на локальное избранное ниже
      }
    }
    setCount(getFavoriteModels().length);
  }, [isClient, loading]);

  useEffect(() => {
    void refresh();
    const onLocal = () => {
      if (isClient) void refresh();
      else setCount(getFavoriteModels().length);
    };
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key.startsWith('lovnge_') || e.key.startsWith('sb-')) void refresh();
    };
    window.addEventListener(FAVORITES_CHANGED_EVENT, onLocal);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener(FAVORITES_CHANGED_EVENT, onLocal);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh, isClient]);

  return count;
}
