import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { PlacementService } from './placement.service';
import { HOUR_PACKAGE_HOURS, HOUR_PACKAGE_PRICE_KOPECKS, PLACEMENT_DAY_PRICE_KOPECKS } from './placement.constants';
import { daySlotFromMskDate, mskDateString } from './placement.slots';

function makeDb(options: {
  balanceKopecks?: number;
  hourBalance?: number;
  rateHourly?: string | null;
  existingStarts?: Date[];
  existingSlots?: Array<{ id?: string; startsAt: Date; endsAt: Date; priceKopecks: number }>;
  verified?: boolean;
  published?: boolean;
  onDebit?: (amount: number) => void;
  onDebitHours?: (hours: number) => void;
  onInsertSlots?: (rows: unknown[]) => void;
  onDeleteSlots?: (ids: string[]) => void;
}) {
  const existing = (options.existingSlots ?? (options.existingStarts ?? []).map((startsAt) => ({
    startsAt,
    endsAt: new Date(startsAt.getTime() + 24 * 3600_000),
    priceKopecks: PLACEMENT_DAY_PRICE_KOPECKS,
  })) as Array<{ id?: string; startsAt: Date; endsAt: Date; priceKopecks: number }>).map((row, i) => ({ ...row, id: row.id ?? `slot-${i}` }));
  let currentBalance = options.balanceKopecks ?? 0;
  let currentHours = options.hourBalance ?? 0;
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
          if (tableName === 'wallet_accounts') return Promise.resolve([{ userId: 'user-1', balanceKopecks: currentBalance, hourBalance: currentHours }]).then(resolve);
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
    delete: () => ({
      where: async () => {
        options.onDeleteSlots?.(existing.map((r) => r.id));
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
    debitHours: jest.fn(async ({ hours }: { hours: number }) => {
      if (currentHours < hours) {
        throw new HttpException('Недостаточно часов в банке', HttpStatus.PAYMENT_REQUIRED);
      }
      currentHours -= hours;
      options.onDebitHours?.(hours);
      return { hourBalanceAfter: currentHours };
    }),
    purchaseHourPackage: jest.fn(async (_userId: string, hours: number, priceKopecks: number) => {
      if (currentBalance < priceKopecks) {
        throw new HttpException('Недостаточно средств на балансе', HttpStatus.PAYMENT_REQUIRED);
      }
      currentBalance -= priceKopecks;
      currentHours += hours;
      options.onDebit?.(priceKopecks);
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

  it('doubles day price and bank-hour burn for Premium (hourly rate >= 15 000 ₽/час)', async () => {
    const tomorrow = new Date(Date.now() + 48 * 3600_000).toISOString().slice(0, 10);
    const debits: number[] = [];
    const hourDebits: number[] = [];
    const { service } = makeDb({
      balanceKopecks: 200_000,
      hourBalance: 10,
      rateHourly: '15000.00',
      onDebit: (a) => debits.push(a),
      onDebitHours: (h) => hourDebits.push(h),
    });
    const overview = await service.getOverview('user-1');
    expect(overview.isPremium).toBe(true);
    expect(overview.dayPriceKopecks).toBe(60_000);
    expect(overview.hourPackageHours).toBe(HOUR_PACKAGE_HOURS);
    expect(overview.hourPackagePriceKopecks).toBe(HOUR_PACKAGE_PRICE_KOPECKS);

    // 2 часа показа для Премиум = 4 часа из банка (0 ₽ с рублёвого баланса)
    const h1 = new Date(Date.now() + 3600_000).toISOString();
    const h2 = new Date(Date.now() + 7200_000).toISOString();
    const quote = await service.quote('user-1', { kind: 'hour', hours: [h1, h2] });
    expect(quote.totalKopecks).toBe(0);
    expect(quote.totalHours).toBe(4);
    expect(quote.enoughHours).toBe(true);

    await service.purchase('user-1', { kind: 'hour', hours: [h1, h2] });
    expect(hourDebits).toEqual([4]);

    // Само списание за сутки идёт по Премиум-тарифу ×2 (600 ₽)
    await service.purchase('user-1', { kind: 'day', dates: [tomorrow] });
    expect(debits).toEqual([60_000]);
  });

  it('does NOT treat expensive program or 14 999 ₽/час as Premium', async () => {
    const { service } = makeDb({ balanceKopecks: 200_000, hourBalance: 5, rateHourly: '14999.00' });
    const overview = await service.getOverview('user-1');
    expect(overview.isPremium).toBe(false);
    expect(overview.dayPriceKopecks).toBe(30_000);
    const quote = await service.quote('user-1', { kind: 'hour', hours: [new Date(Date.now() + 3600_000).toISOString()] });
    expect(quote.totalHours).toBe(1);
    expect(quote.enoughHours).toBe(true);
  });

  it('hour bank: buys 24h package for 500 ₽, allocates hours across different days without touching ruble balance, throws 402 when out of hours', async () => {
    const debits: number[] = [];
    const hourDebits: number[] = [];
    const { service } = makeDb({ balanceKopecks: 50_000, hourBalance: 0, onDebit: (a) => debits.push(a), onDebitHours: (h) => hourDebits.push(h) });

    // Покупка пакета 24 ч за 500 ₽
    const afterPack = await service.purchaseHourPackage('user-1');
    expect(debits).toEqual([50_000]);
    expect(afterPack.hourBalance).toBe(24);
    expect(afterPack.balanceKopecks).toBe(0);

    // Раскидываем 2 часа завтра и 1 час послезавтра — рубли не трогаем
    const tomorrowH = new Date(Date.now() + 26 * 3600_000).toISOString();
    const dayAfterH = new Date(Date.now() + 50 * 3600_000).toISOString();
    await service.purchase('user-1', { kind: 'hour', hours: [tomorrowH] });
    const afterAlloc = await service.purchase('user-1', { kind: 'hour', hours: [dayAfterH] });
    expect(hourDebits).toEqual([1, 1]);
    expect(afterAlloc.hourBalance).toBe(22);
    expect(afterAlloc.balanceKopecks).toBe(0);

    // Банк пуст — 402 без создания слота
    const poor = makeDb({ balanceKopecks: 100_000, hourBalance: 1 });
    await expect(poor.service.purchase('user-1', { kind: 'hour', hours: [tomorrowH, dayAfterH] })).rejects.toMatchObject({ status: 402 });
    expect(poor.walletService.debitHours).toHaveBeenCalledTimes(1);
  });

  it('hour bank: re-purchasing an hour already covered by a paid day slot does not burn bank hours', async () => {
    const day = daySlotFromMskDate(mskDateString(new Date(Date.now() + 48 * 3600_000)));
    const hourStart = new Date(day.startsAt.getTime() + 14 * 3600_000);
    const hourDebits: number[] = [];
    const { service } = makeDb({
      hourBalance: 5,
      existingSlots: [{ ...day, priceKopecks: 30_000 }],
      onDebitHours: (h) => hourDebits.push(h),
    });

    const quote = await service.quote('user-1', { kind: 'hour', hours: [hourStart.toISOString()] });
    expect(quote.alreadyPaidCount).toBe(1);
    expect(quote.totalHours).toBe(0);

    const overview = await service.purchase('user-1', { kind: 'hour', hours: [hourStart.toISOString()] });
    expect(hourDebits).toEqual([]);
    expect(overview.hourBalance).toBe(5);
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
      priceKopecks: 2_083, // условная стоимость 1 ч из пакета 500 ₽ / 24 ч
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
    expect(quote.creditKopecks).toBe(6_249);
    expect(quote.totalKopecks).toBe(23_751);

    await service.purchase('user-1', { kind: 'day', dates: [date] });
    expect(debits).toEqual([23_751]);
    expect(inserted[0]).toMatchObject({ kind: 'day', priceKopecks: 23_751 });
  });

  it('replaces a paid 00:00 hour atomically when buying the full MSK day (no unique starts_at conflict)', async () => {
    const date = mskDateString(new Date(Date.now() + 48 * 3600_000));
    const day = daySlotFromMskDate(date);
    const midnightHour = {
      id: 'slot-midnight',
      startsAt: day.startsAt,
      endsAt: new Date(day.startsAt.getTime() + 3600_000),
      priceKopecks: 2_083,
    };
    const debits: number[] = [];
    const deleted: string[] = [];
    const inserted: any[] = [];
    const { service } = makeDb({
      balanceKopecks: 100_000,
      existingSlots: [midnightHour],
      onDebit: (a) => debits.push(a),
      onDeleteSlots: (ids) => deleted.push(...ids),
      onInsertSlots: (rows) => inserted.push(...rows),
    });

    const quote = await service.quote('user-1', { kind: 'day', dates: [date] });
    expect(quote.alreadyPaidCount).toBe(0);
    expect(quote.creditKopecks).toBe(2_083);
    expect(quote.totalKopecks).toBe(27_917);

    await service.purchase('user-1', { kind: 'day', dates: [date] });
    expect(debits).toEqual([27_917]);
    expect(deleted).toEqual(['slot-midnight']);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ kind: 'day', startsAt: day.startsAt, priceKopecks: 27_917 });
  });

  it('does not delete or re-insert a fully covered day', async () => {
    const date = mskDateString(new Date(Date.now() + 48 * 3600_000));
    const day = daySlotFromMskDate(date);
    const debits: number[] = [];
    const deleted: string[] = [];
    const inserted: any[] = [];
    const { service } = makeDb({
      balanceKopecks: 100_000,
      existingSlots: [{ ...day, priceKopecks: 30_000 }],
      onDebit: (a) => debits.push(a),
      onDeleteSlots: (ids) => deleted.push(...ids),
      onInsertSlots: (rows) => inserted.push(...rows),
    });

    await service.purchase('user-1', { kind: 'day', dates: [date] });
    expect(debits).toEqual([]);
    expect(deleted).toEqual([]);
    expect(inserted).toEqual([]);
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
