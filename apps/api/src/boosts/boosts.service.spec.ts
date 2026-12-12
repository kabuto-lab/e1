import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { BoostsService, computePlacementCoverageEnd } from './boosts.service';
import { BOOST_PRICES_KOPECKS, HOUR_MS } from './boosts.constants';

describe('computePlacementCoverageEnd', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  const iso = (h: number) => new Date(now.getTime() + h * HOUR_MS);

  it('returns null when there is no active slot right now (even if a future slot exists)', () => {
    expect(computePlacementCoverageEnd([{ startsAt: iso(2), endsAt: iso(5) }], now)).toBeNull();
    expect(computePlacementCoverageEnd([], now)).toBeNull();
  });

  it('extends through contiguous slots and stops at a gap', () => {
    const end = computePlacementCoverageEnd([
      { startsAt: iso(-1), endsAt: iso(2) },
      { startsAt: iso(2), endsAt: iso(6) },
      { startsAt: iso(10), endsAt: iso(14) }, // разрыв — анкета ночью скрыта
    ], now);
    expect(end?.getTime()).toBe(iso(6).getTime());
  });
});

function makeDb(options: {
  balanceKopecks?: number;
  slots?: Array<{ startsAt: Date; endsAt: Date }>;
  onDebit?: (amount: number) => void;
  onInsertBoost?: (row: any) => void;
}) {
  let balance = options.balanceKopecks ?? 0;
  const profile = { id: 'profile-1', userId: 'user-1' };
  const select = jest.fn(() => {
    const chain: any = {
      from: (table: any) => {
        const tableName = table?.[Symbol.for('drizzle:Name')] ?? '';
        chain.for = () => chain;
        chain.limit = () => (tableName === 'model_placement_slots' ? Promise.resolve(options.slots ?? []) : Promise.resolve([profile]));
        chain.orderBy = () => chain;
        chain.where = () => chain;
        chain.then = (resolve: (rows: unknown[]) => unknown) => {
          if (tableName === 'wallet_accounts') return Promise.resolve([{ userId: 'user-1', balanceKopecks: balance }]).then(resolve);
          if (tableName === 'model_placement_slots') return Promise.resolve(options.slots ?? []).then(resolve);
          return Promise.resolve([]).then(resolve);
        };
        return chain;
      },
    };
    return chain;
  });
  const tx: any = {
    select,
    insert: () => ({
      values: (row: any) => {
        options.onInsertBoost?.(row);
        return { returning: () => Promise.resolve([{ id: 'boost-1', ...row }]) };
      },
    }),
  };
  const db: any = {
    select,
    transaction: (fn: (tx: unknown) => unknown) => fn(tx),
  };
  const walletService = {
    debit: jest.fn(async ({ amountKopecks }: { amountKopecks: number }) => {
      if (balance < amountKopecks) {
        throw new HttpException('Недостаточно средств на балансе', HttpStatus.PAYMENT_REQUIRED);
      }
      balance -= amountKopecks;
      options.onDebit?.(amountKopecks);
      return { balanceAfterKopecks: balance };
    }),
  };
  return { service: new BoostsService(db, walletService as any), walletService };
}

describe('BoostsService', () => {
  const activeSlot = () => {
    const now = Date.now();
    return [{ startsAt: new Date(now - HOUR_MS), endsAt: new Date(now + 24 * HOUR_MS) }];
  };

  it('rejects boost purchase without active paid placement (400) and does not charge', async () => {
    const debits: number[] = [];
    const { service } = makeDb({ balanceKopecks: 1_000_000, slots: [], onDebit: (a) => debits.push(a) });
    await expect(service.purchase('user-1', { tier: 'catalog', hours: 3 })).rejects.toMatchObject({ status: 400 });
    expect(debits).toEqual([]);
  });

  it('charges catalog 3h = 300 ₽ and home 12h = 1 300 ₽ per brief grid', async () => {
    const debits: number[] = [];
    const inserted: any[] = [];
    const { service } = makeDb({ balanceKopecks: 200_000, slots: activeSlot(), onDebit: (a) => debits.push(a), onInsertBoost: (r) => inserted.push(r) });

    const r1 = await service.purchase('user-1', { tier: 'catalog', hours: 3 });
    expect(r1.boost.priceKopecks).toBe(30_000);
    expect(r1.clampedToPlacement).toBe(false);

    const r2 = await service.purchase('user-1', { tier: 'home', hours: 12 });
    expect(r2.boost.priceKopecks).toBe(130_000);
    expect(debits).toEqual([30_000, 130_000]);
    expect(inserted).toHaveLength(2);
    expect(r1.boost.tier).toBe('catalog');
    expect(Object.keys(BOOST_PRICES_KOPECKS)).toEqual(['catalog', 'home']);
  });

  it('clamps boost end to the end of paid placement window', async () => {
    const now = Date.now();
    const slots = [{ startsAt: new Date(now - HOUR_MS), endsAt: new Date(now + 2 * HOUR_MS) }];
    const { service } = makeDb({ balanceKopecks: 100_000, slots });

    const result = await service.purchase('user-1', { tier: 'home', hours: 6 });
    expect(result.boost.priceKopecks).toBe(88_000);
    expect(result.clampedToPlacement).toBe(true);
    expect(new Date(result.boost.endsAt).getTime()).toBeLessThanOrEqual(now + 2 * HOUR_MS + 1000);
  });

  it('propagates 402 on insufficient balance and rejects invalid tier/hours with 400', async () => {
    const { service } = makeDb({ balanceKopecks: 10_000, slots: activeSlot() });
    await expect(service.purchase('user-1', { tier: 'home', hours: 12 })).rejects.toMatchObject({ status: 402 });
    await expect(service.purchase('user-1', { tier: 'vip' as any, hours: 3 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.purchase('user-1', { tier: 'catalog', hours: 5 as any })).rejects.toBeInstanceOf(BadRequestException);
  });
});
