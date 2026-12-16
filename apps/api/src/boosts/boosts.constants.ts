import type { BoostDurationHours, BoostTier } from '@escort/db';

export const HOUR_MS = 60 * 60 * 1000;

/** Тарифы продвижения из брифа Артура (11.12.2026). Суммы в копейках. */
export const BOOST_PRICES_KOPECKS: Record<BoostTier, Record<BoostDurationHours, number>> = {
  // «Частные массажистки» — приоритет в выдаче каталога
  catalog: {
    3: 30_000,   // 300 ₽
    6: 44_000,   // 440 ₽
    12: 77_000,  // 770 ₽
  },
  // «Главная + частные» — приоритет в каталоге + блок «Продвигаемые анкеты» на главной
  home: {
    3: 60_000,   // 600 ₽
    6: 88_000,   // 880 ₽
    12: 130_000, // 1 300 ₽
  },
};

export const BOOST_TIERS: readonly BoostTier[] = ['catalog', 'home'];
export const BOOST_DURATIONS: readonly BoostDurationHours[] = [3, 6, 12];

export const BOOST_TIER_LABELS: Record<BoostTier, string> = {
  catalog: 'Частные массажистки',
  home: 'Главная + частные',
};

export function isBoostTier(value: unknown): value is BoostTier {
  return value === 'catalog' || value === 'home';
}

export function isBoostDuration(value: unknown): value is BoostDurationHours {
  return value === 3 || value === 6 || value === 12;
}

export function getBoostPriceKopecks(tier: BoostTier, hours: BoostDurationHours): number {
  return BOOST_PRICES_KOPECKS[tier][hours];
}
