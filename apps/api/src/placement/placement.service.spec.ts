import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { PlacementService } from './placement.service';
import { PLACEMENT_DAY_PRICE_KOPECKS, PLACEMENT_HOUR_PRICE_KOPECKS } from './placement.constants';
import { daySlotFromMskDate, mskDateString } from './placement.slots';

function makeDb(options: {
  balanceKopecks?: number;
  rateHourly?: string | null;
  existingStarts?: Date[];
  existingSlots?: Array<{ startsAt: Date; endsAt: Date; priceKopecks: number }>;
  verified?: boolean;
  published?: boolean;
  onDebit?: (amount: number) => void;
  onInsertSlots?: (rows: unknown[]) => void;
}) {
  const existing = options.existingSlots ?? (options.existingStarts ?? []).map((startsAt) => ({
    startsAt,
    endsAt: new Date(startsAt.getTime() + 24 * 3600_000),
    priceKopecks: PLACEMENT_DAY_PRICE_KOPECKS,
  }));
  let currentBalance = options.balanceKopecks ?? 0;
  const profile = {
    id: 'profile-1',
    userId: 'user-1',
    slug: 'anna',
    rateHourly: options.rateHourly ?? null,
    verificationStatus: options.verified === false ? 'pending' : 'verified',
    isPublished: options.published !== false,
  };
  const select = jest.fn((projection?: unknown) => {
    const chain: any = {
      from: (table: any) => {
        const tableName = table?.[Symbol.for('drizzle:Name')] ?? '';
        chain.innerJoin = () => chain;
        chain.limit = () => Promise.resolve(tableName === 'model_placement_slots' && !projection ? [] : [profile]);
        chain.orderBy = () => chain;
        chain.for = () => chain;
        chain.where = () => chain;
        chain.then = (resolve: (rows: unknown[]) => unknown) => {
          if (tableName === 'wallet_accounts') return Promise.resolve([{ userId: 'user-1', balanceKopecks: currentBalance }]).then(resolve);
          if (tableName === 'model_placement_slots') return Promise.resolve(existing).then(resolve);
          return Promise.resolve([profile]).then(resolve);
        };
        return chain;
      },
    };
    return chain;
  });
  const tx: any = {
    select,
    insert: () => ({
      values: (rows: unknown[]) => {
        options.onInsertSlots?.(Array.isArray(rows) ? rows : [rows]);
        return Promise.resolve();
      },
    }),
  };
  const db: any = {
    select,
    transaction: (fn: (tx: unknown) => unknown) => fn(tx),
  };
  const walletService = {
    debit: jest.fn(async ({ amountKopecks }: { amountKopecks: number }) => {
      if (currentBalance < amountKopecks) {
        throw new HttpException('Недостаточно средств на балансе', HttpStatus.PAYMENT_REQUIRED);
      }
      currentBalance -= amountKopecks;
      options.onDebit?.(amountKopecks);
      return { balanceAfterKopecks: currentBalance };
    }),
  };
  return { db, walletService, service: new PlacementService(db, walletService as any) };
}

describe('PlacementService', () => {
  it('quotes 2 future MSK days at 300 ₽/day for a regular model', async () => {
    const tomorrow = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 72 * 3600_000).toISOString().slice(0, 10);
    const { service, walletService } = makeDb({ balanceKopecks: 100_000 });
    const quote = await service.quote('user-1', { kind: 'day', dates: [tomorrow, dayAfter] });
    expect(quote.isPremium).toBe(false);
    expect(quote.unitPriceKopecks).toBe(PLACEMENT_DAY_PRICE_KOPECKS);
    expect(quote.newSlotsCount).toBe(2);
    expect(quote.totalKopecks).toBe(60_000);
    expect(quote.enoughBalance).toBe(true);
    expect(walletService.debit).not.toHaveBeenCalled();
  });

  it('doubles placement price and charge for Premium (hourly rate >= 15 000 ₽/час)', async () => {
    const tomorrow = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
    const debits: number[] = [];
    const { service } = makeDb({ balanceKopecks: 200_000, rateHourly: '15000.00', onDebit: (a) => debits.push(a) });
    const overview = await service.getOverview('user-1');
    expect(overview.isPremium).toBe(true);
    expect(overview.dayPriceKopecks).toBe(60_000);
    expect(overview.hourPriceKopecks).toBe(40_00);

    const quote = await service.quote('user-1', { kind: 'hour', hours: [new Date(Date.now() + 3600_000).toISOString()] });
    expect(quote.unitPriceKopecks).toBe(PLACEMENT_HOUR_PRICE_KOPECKS * 2);

    // Само списание за сутки тоже идёт по Премиум-тарифу ×2 (600 ₽)
    await service.purchase('user-1', { kind: 'day', dates: [tomorrow] });
    expect(debits).toEqual([60_000]);
  });

  it('does NOT treat expensive program or 14 999 ₽/час as Premium', async () => {
    const { service } = makeDb({ balanceKopecks: 200_000, rateHourly: '14999.00' });
    const overview = await service.getOverview('user-1');
    expect(overview.isPremium).toBe(false);
    expect(overview.dayPriceKopecks).toBe(30_000);
    expect(overview.hourPriceKopecks).toBe(2_000);
  });

  it('charges wallet and inserts slots atomically on purchase; re-purchase is idempotent', async () => {
    const tomorrow = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 72 * 3600_000).toISOString().slice(0, 10);
    const tomorrowStart = new Date(`${tomorrow}T00:00:00+03:00`);
    const inserted: unknown[] = [];
    const debits: number[] = [];
    const { service } = makeDb({
      balanceKopecks: 100_000,
      existingStarts: [tomorrowStart],
      onDebit: (amount) => debits.push(amount),
      onInsertSlots: (rows) => inserted.push(...rows),
    });

    const overview = await service.purchase('user-1', { kind: 'day', dates: [tomorrow, dayAfter] });
    expect(debits).toEqual([30_000]); // только за новый день
    expect(inserted).toHaveLength(1);
    expect(overview.balanceKopecks).toBe(70_000);
  });

  it('throws 402 when balance is insufficient and does not insert slots', async () => {
    const tomorrow = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 72 * 3600_000).toISOString().slice(0, 10);
    const inserted: unknown[] = [];
    const { service } = makeDb({ balanceKopecks: 40_000, onInsertSlots: (rows) => inserted.push(...rows) });

    await expect(service.purchase('user-1', { kind: 'day', dates: [tomorrow, dayAfter] })).rejects.toMatchObject({ status: 402 });
    expect(inserted).toHaveLength(0);
  });

  it('rejects empty or fully past selections', async () => {
    const { service } = makeDb({ balanceKopecks: 100_000 });
    await expect(service.quote('user-1', { kind: 'day', dates: [] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.quote('user-1', { kind: 'hour', hours: ['2020-01-01T10:00:00Z'] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects purchase for unverified or unpublished profile (400, no debit)', async () => {
    const debits: number[] = [];
    const tomorrow = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
    const unverified = makeDb({ balanceKopecks: 100_000, verified: false, onDebit: (a) => debits.push(a) });
    await expect(unverified.service.purchase('user-1', { kind: 'day', dates: [tomorrow] })).rejects.toMatchObject({ status: 400 });
    const unpublished = makeDb({ balanceKopecks: 100_000, published: false, onDebit: (a) => debits.push(a) });
    await expect(unpublished.service.purchase('user-1', { kind: 'day', dates: [tomorrow] })).rejects.toMatchObject({ status: 400 });
    expect(debits).toEqual([]);
  });

  it('exposes verificationStatus and isPublished in overview', async () => {
    const { service } = makeDb({ balanceKopecks: 100_000 });
    const overview = await service.getOverview('user-1');
    expect(overview.verificationStatus).toBe('verified');
    expect(overview.isPublished).toBe(true);
  });

  it('does not charge again for an hour already covered by a paid day slot', async () => {
    const day = daySlotFromMskDate(mskDateString(new Date(Date.now() + 48 * 3600_000)));
    const hourStart = new Date(day.startsAt.getTime() + 14 * 3600_000);
    const debits: number[] = [];
    const { service } = makeDb({
      balanceKopecks: 100_000,
      existingSlots: [{ ...day, priceKopecks: 30_000 }],
      onDebit: (a) => debits.push(a),
    });

    const quote = await service.quote('user-1', { kind: 'hour', hours: [hourStart.toISOString()] });
    expect(quote.alreadyPaidCount).toBe(1);
    expect(quote.newSlotsCount).toBe(0);
    expect(quote.totalKopecks).toBe(0);

    await service.purchase('user-1', { kind: 'hour', hours: [hourStart.toISOString()] });
    expect(debits).toEqual([]);
  });

  it('credits already-paid hours toward a day purchase and charges the difference', async () => {
    const date = mskDateString(new Date(Date.now() + 48 * 3600_000));
    const day = daySlotFromMskDate(date);
    const paidHours = [12, 13, 14].map((h) => ({
      startsAt: new Date(day.startsAt.getTime() + h * 3600_000),
      endsAt: new Date(day.startsAt.getTime() + (h + 1) * 3600_000),
      priceKopecks: 2_000, // 20 ₽/час × 3 = 60 ₽
    }));
    const debits: number[] = [];
    const inserted: any[] = [];
    const { service } = makeDb({
      balanceKopecks: 100_000,
      existingSlots: paidHours,
      onDebit: (a) => debits.push(a),
      onInsertSlots: (rows) => inserted.push(...rows),
    });

    const quote = await service.quote('user-1', { kind: 'day', dates: [date] });
    expect(quote.creditKopecks).toBe(6_000);
    expect(quote.totalKopecks).toBe(24_000);

    await service.purchase('user-1', { kind: 'day', dates: [date] });
    expect(debits).toEqual([24_000]);
    expect(inserted[0]).toMatchObject({ kind: 'day', priceKopecks: 24_000 });
  });

  it('rejects full-day purchase when less than 4 hours remain before end of MSK day', async () => {
    const now = new Date();
    const today = daySlotFromMskDate(mskDateString(now));
    const remainingMs = today.endsAt.getTime() - now.getTime();
    if (remainingMs <= 0 || remainingMs >= 4 * 3600_000) return; // днём/ночью (>4ч) сутки доступны
    const { service } = makeDb({ balanceKopecks: 100_000 });
    await expect(service.purchase('user-1', { kind: 'day', dates: [mskDateString(now)] })).rejects.toMatchObject({ status: 400 });
  });
});
