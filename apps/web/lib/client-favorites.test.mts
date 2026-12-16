import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFavoriteModel,
  clearFavoriteModels,
  getFavoriteModels,
  isFavoriteSlug,
  removeFavoriteModel,
  toggleFavoriteModel,
} from './client-favorites.ts';

const store = new Map<string, string>();
const listeners = new Map<string, Set<() => void>>();

beforeEach(() => {
  store.clear();
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
  };
  (globalThis as any).window = {
    dispatchEvent: (e: Event) => {
      listeners.get(e.type)?.forEach((fn) => fn());
      return true;
    },
    addEventListener: (type: string, fn: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
  };
});

test('гость добавляет анкеты в избранное без регистрации, с modelId и дедупликацией', () => {
  toggleFavoriteModel('anna', 'Анна', 'id-1');
  toggleFavoriteModel('maria', 'Мария');
  assert.equal(isFavoriteSlug('ANNA'), true);
  const list = getFavoriteModels();
  assert.equal(list.length, 2);
  assert.equal(list.find((x) => x.slug === 'anna')?.modelId, 'id-1');

  // Повторный лайк снимает отметку
  assert.equal(toggleFavoriteModel('anna', 'Анна', 'id-1'), false);
  assert.equal(getFavoriteModels().length, 1);

  // Повторное добавление той же анкеты не создаёт дубль
  addFavoriteModel('maria', 'Мария', 'id-2');
  assert.equal(getFavoriteModels().length, 1);
  assert.equal(getFavoriteModels()[0].modelId, 'id-2');
});

test('removeFavoriteModel и clearFavoriteModels уведомляют подписчиков', () => {
  let events = 0;
  window.addEventListener('mymuse-favorites-changed', () => { events += 1; });
  addFavoriteModel('a', 'A');
  addFavoriteModel('b', 'B');
  removeFavoriteModel('a');
  assert.deepEqual(getFavoriteModels().map((x) => x.slug), ['b']);
  clearFavoriteModels();
  assert.equal(getFavoriteModels().length, 0);
  assert.equal(events, 4);
});
