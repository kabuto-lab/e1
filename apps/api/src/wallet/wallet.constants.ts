/** Бонусная сетка пополнения из брифа Артура (11.12.2026). Суммы в копейках. */
export const WALLET_TOPUP_BONUSES = [
  { amountKopecks: 100_000, bonusKopecks: 5_000 },     // 1 000 ₽ → +50 ₽
  { amountKopecks: 200_000, bonusKopecks: 14_000 },    // 2 000 ₽ → +140 ₽
  { amountKopecks: 300_000, bonusKopecks: 24_000 },    // 3 000 ₽ → +240 ₽
  { amountKopecks: 500_000, bonusKopecks: 50_000 },    // 5 000 ₽ → +500 ₽
  { amountKopecks: 1_000_000, bonusKopecks: 150_000 }, // 10 000 ₽ → +1 500 ₽
  { amountKopecks: 2_500_000, bonusKopecks: 500_000 }, // 25 000 ₽ → +5 000 ₽
  { amountKopecks: 5_000_000, bonusKopecks: 1_100_000 }, // 50 000 ₽ → +11 000 ₽
] as const;

export type TopupPreset = (typeof WALLET_TOPUP_BONUSES)[number];

export function findTopupPreset(amountKopecks: number): TopupPreset | undefined {
  return WALLET_TOPUP_BONUSES.find((item) => item.amountKopecks === amountKopecks);
}

/** Dev-эмуляция пополнения разрешена только вне production и при явном флаге. */
export function isWalletSimulationEnabled(nodeEnv: string | undefined, flag: string | undefined): boolean {
  return nodeEnv !== 'production' && flag === 'true';
}
