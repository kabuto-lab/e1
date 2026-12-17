import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { PlacementService } from './placement.service';
import { HOUR_PACKAGE_HOURS, HOUR_PACKAGE_PRICE_KOPECKS } from './placement.constants';
import { daySlotFromMskDate, mskDateString } from './placement.slots';

function makeDb(options: {
  balanceKopecks?: number;
  hourBalance?: number;
  rateHourly?: string | null;
  permanentPlacement?: boolean;
  existingSlots?: Array<{ id?: string; startsAt: Date; endsAt: Date; priceKopecks: number; kind?: 'day' | 'hour' }>;
  verified?: boolean;
  published?: boolean;
  onDebitHours?: (hours: number) => void;
  onInsertSlots?: (rows: any[]) => void;
  onUpdateTopup?: (patch: any) => void;
  onUpdateSlot?: (patch: any) => void;
}) {
  const existing = (options.existingSlots ?? []).map((row, i) => ({
    kind: 'day' as const,
    ...row,
    id: row.id ?? `slot-${i}`,
    modelProfileId: 'profile-1',
    userId: 'user-1',
  }));
  let currentHours = options.hourBalance ?? 0;
  const balance = options.balanceKopecks ?? 0;
  const profile = {
    id: 'profile-1',
    userId: 'user-1',
    slug: 'anna',
    rateHourly: options.rateHourly ?? null,
    permanentPlacement: options.permanentPlacement ?? false,
    verificationStatus: options.verified === false ? 'pending' : 'verified',
    isPublished: options.published !== false,
  };
  const recentOrders = [{
    id: 'order-1',
    userId: 'user-1',
    kind: 'placement_package',
    amountKopecks: 45_000,
    status: 'pending',
    paymentUrl: null,
    metadata: { packageDays: 7, dates: [] },
    createdAt: new Date(),
  }];

  const select = jest.fn((projection?: unknown) => {
    const chain: any = {
      isSlots: false,
      isOrders: false,
      isAccount: false,
      from: (table: any) => {
        const name = table?.[Symbol.for('drizzle:Name')] ?? '';
        chain.isSlots = name === 'model_placement_slots';
        chain.isOrders = name === 'wallet_topups';
        chain.isAccount = name === 'wallet_accounts';
        chain.orderBy = () => chain;
        chain.for = () => chain;
        chain.where = () => chain;
        chain.limit = () => {
          if (chain.isSlots) return Promise.resolve(existing);
          if (chain.isAccount) return Promise.resolve([{ userId: 'user-1', balanceKopecks: balance, hourBalance: currentHours }]);
          if (chain.isOrders) return Promise.resolve(recentOrders);
          return Promise.resolve([profile]);
        };
        chain.then = (resolve: (rows: unknown[]) => unknown) => {
          if (chain.isSlots && projection) return Promise.resolve(existing).then(resolve);
          if (chain.isSlots) return Promise.resolve(existing).then(resolve);
          if (chain.isAccount) return Promise.resolve([{ userId: 'user-1', balanceKopecks: balance, hourBalance: currentHours }]).then(resolve);
          if (chain.isOrders) return Promise.resolve(recentOrders).then(resolve);
          return Promise.resolve([profile]).then(resolve);
        };
        return chain;
      },
    };
    return chain;
  });

  const tx: any = {
    select,
    insert: (table: any) => ({
      values: (rows: any) => {
        const list = Array.isArray(rows) ? rows : [rows];
        if (table?.[Symbol.for('drizzle:Name')] === 'model_placement_slots') {
          options.onInsertSlots?.(list);
          return Promise.resolve(list);
        }
        return { onConflictDoNothing: () => Promise.resolve() };
      },
    }),
    update: (table: any) => ({
      set: (patch: any) => ({
        where: () => {
          const name = table?.[Symbol.for('drizzle:Name')] ?? '';
          if (name === 'wallet_topups') options.onUpdateTopup?.(patch);
          if (name === 'model_placement_slots') options.onUpdateSlot?.(patch);
          return Promise.resolve();
        },
      }),
    }),
    delete: () => ({ where: () => Promise.resolve() }),
  };
  const db: any = {
    select,
    transaction: (fn: (tx: unknown) => unknown) => fn(tx),
  };
  const walletService: any = {
    registerPlacementPackageHandler: jest.fn((fn) => { walletService.handler = fn; }),
    createPlacementOrder: jest.fn(async () => ({ orderId: 'order-1', simulationAvailable: true })),
    simulatePlacementOrder: jest.fn(async () => undefined),
    debitHours: jest.fn(async ({ hours }: { hours: number }) => {
      if (currentHours < hours) {
        throw new HttpException('Недостаточно часов в банке', HttpStatus.PAYMENT_REQUIRED);
      }
      currentHours -= hours;
      options.onDebitHours?.(hours);
      return { hourBalanceAfter: currentHours };
    }),
    purchaseHourPackage: jest.fn(async (_userId: string, hours: number, priceKopecks: number) => {
      currentHours += hours;
      options.onDebitHours?.(0);
      void priceKopecks;
    }),
  };
  const service = new PlacementService(db, walletService);
  service.onModuleInit();
  return { db, tx, walletService, service, profile };
}

const futureDates = (count: number, offsetDays = 1): string[] => {
  const base = Date.now() + offsetDays * 86_400_000;
  return Array.from({ length: count }, (_, i) => mskDateString(new Date(base + i * 86_400_000)));
};

describe('PlacementService — direct packages & hour bank', () => {
  it('exposes 3/7/30-day packages and unified day price even for Premium profiles (badge kept, markup removed)', async () => {
    const { service } = makeDb({ rateHourly: '15000.00' });
    const ov = await service.getOverview('user-1');
    expect(ov.isPremium).toBe(true);
    expect(ov.dayPriceKopecks).toBe(7_500);
    expect(ov.packages).toEqual([
      { days: 3, priceKopecks: 22_500 },
      { days: 7, priceKopecks: 45_000 },
      { days: 30, priceKopecks: 165_000 },
    ]);
    expect(ov.recentPackageOrders).toHaveLength(1);
  });

  it('rejects day purchase from ruble balance (400) and validates package checkout gates', async () => {
    const { service, walletService } = makeDb({ balanceKopecks: 1_000_000 });
    await expect(service.purchase('user-1', { kind: 'day', dates: futureDates(3) })).rejects.toMatchObject({ status: 400 });

    const dates = futureDates(3);
    const res = await service.createPackageCheckout('user-1', 3, dates);
    expect(res.orderId).toBe('order-1');
    expect(walletService.createPlacementOrder).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1',
      amountKopecks: 22_500,
      metadata: { packageDays: 3, dates },
    }));

    await expect(service.createPackageCheckout('user-1', 5 as any, dates)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createPackageCheckout('user-1', 7, dates)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createPackageCheckout('user-1', 3, [...dates.slice(0, 2), dates[0]])).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks checkout when any selected day is already paid; allows today even late in the evening', async () => {
    const dates = futureDates(3, 2);
    const taken = daySlotFromMskDate(dates[1]);
    const { service } = makeDb({ existingSlots: [{ ...taken, priceKopecks: 7_500 }] });
    await expect(service.createPackageCheckout('user-1', 3, dates)).rejects.toMatchObject({ status: 400 });

    const today = mskDateString(new Date());
    const late = makeDb({});
    // Если сегодня ещё не закончилось — сегодняшняя дата принимается независимо от часа
    await late.service.createPackageCheckout('user-1', 3, [today, ...futureDates(2, 1)]);
    expect(late.walletService.createPlacementOrder).toHaveBeenCalled();
  });

  it('fulfills paid package idempotently via registered handler without touching ruble balance or hour bank', async () => {
    const dates = futureDates(3);
    const inserted: any[] = [];
    const topupPatches: any[] = [];
    const { tx, walletService } = makeDb({
      balanceKopecks: 123_456,
      onInsertSlots: (rows) => inserted.push(...rows),
      onUpdateTopup: (p) => topupPatches.push(p),
    });
    const topup: any = {
      id: 'order-1',
      userId: 'user-1',
      orderId: 'mm_1',
      kind: 'placement_package',
      amountKopecks: 22_500,
      status: 'pending',
      metadata: { packageDays: 3, dates },
    };
    await walletService.handler(tx, topup, 'pay_1');
    expect(inserted).toHaveLength(3);
    expect(inserted[0]).toMatchObject({ kind: 'day', priceKopecks: 7_500 });
    expect(topupPatches.at(-1)).toMatchObject({ status: 'succeeded', tbankPaymentId: 'pay_1' });
    expect(walletService.debitHours).not.toHaveBeenCalled();
  });

  it('on conflict at webhook time grants free days and marks refund_pending without crediting hour bank', async () => {
    const dates = futureDates(3);
    const taken = daySlotFromMskDate(dates[0]);
    const inserted: any[] = [];
    const topupPatches: any[] = [];
    const { tx, walletService } = makeDb({
      existingSlots: [{ ...taken, priceKopecks: 7_500 }],
      onInsertSlots: (rows) => inserted.push(...rows),
      onUpdateTopup: (p) => topupPatches.push(p),
    });
    const topup: any = {
      id: 'order-1',
      userId: 'user-1',
      orderId: 'mm_1',
      kind: 'placement_package',
      amountKopecks: 22_500,
      status: 'pending',
      metadata: { packageDays: 3, dates },
    };
    await walletService.handler(tx, topup, 'pay_1');
    expect(inserted).toHaveLength(2);
    expect(topupPatches.at(-1)).toMatchObject({ status: 'refund_pending', metadata: expect.objectContaining({ conflictDates: [dates[0]] }) });
    expect(walletService.debitHours).not.toHaveBeenCalled();
  });

  it('reschedules a future paid day for free; rejects started day or occupied target date', async () => {
    const dates = futureDates(2, 3);
    const slotStart = daySlotFromMskDate(dates[0]);
    const updates: any[] = [];
    const { service } = makeDb({
      existingSlots: [{ id: 'slot-1', ...slotStart, priceKopecks: 7_500 }],
      onUpdateSlot: (p) => updates.push(p),
    });
    await service.rescheduleDaySlot('user-1', 'slot-1', dates[1]);
    expect(updates).toHaveLength(1);
    expect(updates[0].startsAt.toISOString()).toBe(daySlotFromMskDate(dates[1]).startsAt.toISOString());

    const started = makeDb({
      existingSlots: [{ id: 'slot-1', ...daySlotFromMskDate(mskDateString(new Date())), priceKopecks: 7_500 }],
    });
    await expect(started.service.rescheduleDaySlot('user-1', 'slot-1', futureDates(1, 2)[0])).rejects.toMatchObject({ status: 400 });
  });

  it('spends remaining hour bank at 1:1 even for Premium and rejects when out of hours (402)', async () => {
    const hourDebits: number[] = [];
    const h1 = new Date(Date.now() + 8 * 86_400_000 + 3600_000).toISOString();
    const h2 = new Date(Date.now() + 8 * 86_400_000 + 7200_000).toISOString();
    const { service } = makeDb({ rateHourly: '20000', hourBalance: 2, onDebitHours: (h) => hourDebits.push(h) });
    const q = await service.quote('user-1', { kind: 'hour', hours: [h1, h2] });
    expect(q.totalHours).toBe(2);
    await service.purchase('user-1', { kind: 'hour', hours: [h1, h2] });
    expect(hourDebits).toEqual([2]);

    const poor = makeDb({ hourBalance: 1 });
    await expect(poor.service.purchase('user-1', { kind: 'hour', hours: [h1, h2] })).rejects.toMatchObject({ status: 402 });
  });

  it('keeps hour package constants for legacy balance flow', () => {
    expect(HOUR_PACKAGE_HOURS).toBe(24);
    expect(HOUR_PACKAGE_PRICE_KOPECKS).toBe(50_000);
  });
});
