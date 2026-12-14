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
  activeBoosts?: Array<{ id: string; tier: 'catalog' | 'home'; startsAt: Date; endsAt: Date }>;
  verified?: boolean;
  published?: boolean;
  onDebit?: (amount: number) => void;
  onInsertBoost?: (row: any) => void;
}) {
  let balance = options.balanceKopecks ?? 0;
  const profile = {
    id: 'profile-1',
    userId: 'user-1',
    verificationStatus: options.verified === false ? 'pending' : 'verified',
    isPublished: options.published !== false,
  };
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
          if (tableName === 'model_boosts') return Promise.resolve(options.activeBoosts ?? []).then(resolve);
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

  it('rejects boost longer than remaining paid placement (400, no debit); allows shorter package', async () => {
    const now = Date.now();
    const slots = [{ startsAt: new Date(now - HOUR_MS), endsAt: new Date(now + 4 * HOUR_MS) }];
    const debits: number[] = [];
    const { service } = makeDb({ balanceKopecks: 100_000, slots, onDebit: (a) => debits.push(a) });

    await expect(service.purchase('user-1', { tier: 'home', hours: 6 })).rejects.toMatchObject({ status: 400 });
    expect(debits).toEqual([]);

    const ok = await service.purchase('user-1', { tier: 'catalog', hours: 3 });
    expect(ok.boost.priceKopecks).toBe(30_000);
    expect(ok.clampedToPlacement).toBe(false);
    expect(debits).toEqual([30_000]);
  });

  it('rejects unverified or unpublished profile (400, no debit)', async () => {
    const debits: number[] = [];
    const unverified = makeDb({ balanceKopecks: 100_000, slots: activeSlot(), verified: false, onDebit: (a) => debits.push(a) });
    await expect(unverified.service.purchase('user-1', { tier: 'catalog', hours: 3 })).rejects.toMatchObject({ status: 400 });
    const unpublished = makeDb({ balanceKopecks: 100_000, slots: activeSlot(), published: false, onDebit: (a) => debits.push(a) });
    await expect(unpublished.service.purchase('user-1', { tier: 'catalog', hours: 3 })).rejects.toMatchObject({ status: 400 });
    expect(debits).toEqual([]);
  });

  it('propagates 402 on insufficient balance and rejects invalid tier/hours with 400', async () => {
    const { service } = makeDb({ balanceKopecks: 10_000, slots: activeSlot() });
    await expect(service.purchase('user-1', { tier: 'home', hours: 12 })).rejects.toMatchObject({ status: 402 });
    await expect(service.purchase('user-1', { tier: 'vip' as any, hours: 3 })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.purchase('user-1', { tier: 'catalog', hours: 5 as any })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects duplicate active tier and catalog boost while home boost is active (400, no debit)', async () => {
    const now = Date.now();
    const debits: number[] = [];
    const { service } = makeDb({
      balanceKopecks: 500_000,
      slots: activeSlot(),
      activeBoosts: [{ id: 'b1', tier: 'home', startsAt: new Date(now - HOUR_MS), endsAt: new Date(now + 5 * HOUR_MS) }],
      onDebit: (a) => debits.push(a),
    });

    await expect(service.purchase('user-1', { tier: 'home', hours: 3 })).rejects.toMatchObject({ status: 400 });
    await expect(service.purchase('user-1', { tier: 'catalog', hours: 3 })).rejects.toMatchObject({ status: 400 });
    expect(debits).toEqual([]);
  });

  it('rejects buying a second catalog boost while one is already active', async () => {
    const now = Date.now();
    const { service } = makeDb({
      balanceKopecks: 500_000,
      slots: activeSlot(),
      activeBoosts: [{ id: 'b2', tier: 'catalog', startsAt: new Date(now - HOUR_MS), endsAt: new Date(now + 2 * HOUR_MS) }],
    });
    await expect(service.purchase('user-1', { tier: 'catalog', hours: 3 })).rejects.toMatchObject({ status: 400 });
  });
});
