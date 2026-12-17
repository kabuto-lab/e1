import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { and, asc, desc, eq, gt, inArray, lt } from 'drizzle-orm';
import {
  modelPlacementSlots,
  modelProfiles,
  walletAccounts,
  walletTopups,
  walletTransactions,
  type ModelPlacementSlot,
  type WalletTopup,
} from '@escort/db';
import { WalletService } from '../wallet/wallet.service';
import {
  findPlacementPackage,
  HOUR_PACKAGE_HOURS,
  HOUR_PACKAGE_PRICE_KOPECKS,
  HOUR_UNIT_VALUE_KOPECKS,
  MAX_DAYS_PER_PURCHASE,
  MAX_HOURS_PER_PURCHASE,
  PLACEMENT_DAY_PRICE_KOPECKS,
  PLACEMENT_PACKAGES,
  type PlacementPackageDays,
  PREMIUM_MIN_HOURLY_RATE_KOPECKS,
} from './placement.constants';
import { buildHourSlots, daySlotFromMskDate, type PlacementSlotInterval, validatePackageDates } from './placement.slots';

export type PlacementKind = 'day' | 'hour';

export interface PlacementSelection {
  kind: PlacementKind;
  dates?: string[];
  hours?: string[];
}

export interface PlacementQuote {
  kind: PlacementKind;
  isPremium: boolean;
  unitPriceKopecks: number;
  requestedCount: number;
  newSlotsCount: number;
  alreadyPaidCount: number;
  /** Зачёт уже оплаченных часов, входящих в выбранные сутки (в копейках). */
  creditKopecks: number;
  /** К оплате в копейках (только для kind = 'day'; почасовой показ списывает часы из банка). */
  totalKopecks: number;
  /** Сколько часов банка нужно списать (для kind = 'hour'; Премиум ×2 = 2 часа банка за час показа). */
  totalHours: number;
  balanceKopecks: number;
  hourBalance: number;
  enoughBalance: boolean;
  enoughHours: boolean;
}

interface ExistingSlotRow {
  id: string;
  startsAt: Date | string;
  endsAt: Date | string;
  priceKopecks: number;
}

interface PricedSlot {
  slot: PlacementSlotInterval;
  covered: boolean;
  priceKopecks: number;
}

/**
 * Полное покрытие слота уже оплаченным интервалом → бесплатно.
 * Частичное покрытие (например, 3 часа дня при покупке суток) → зачёт их фактической стоимости.
 */
function priceRequestedSlots(requested: PlacementSlotInterval[], existing: ExistingSlotRow[], unitPriceKopecks: number) {
  const normalized = existing.map((r) => ({
    start: new Date(r.startsAt).getTime(),
    end: new Date(r.endsAt).getTime(),
    unitPerMs: r.priceKopecks / (new Date(r.endsAt).getTime() - new Date(r.startsAt).getTime()),
  }));

  const perSlot: PricedSlot[] = [];
  let alreadyPaidCount = 0;
  let creditKopecks = 0;
  let totalKopecks = 0;

  for (const slot of requested) {
    const start = slot.startsAt.getTime();
    const end = slot.endsAt.getTime();
    const overlapping = normalized
      .filter((r) => r.start < end && r.end > start)
      .map((r) => ({
        start: Math.max(start, r.start),
        end: Math.min(end, r.end),
        origStart: r.start,
        origEnd: r.end,
        unitPerMs: r.unitPerMs,
      }))
      .sort((a, b) => a.start - b.start);

    if (overlapping.some((r) => r.origStart <= start && r.origEnd >= end)) {
      alreadyPaidCount += 1;
      perSlot.push({ slot, covered: true, priceKopecks: 0 });
      continue;
    }

    let rawCredit = 0;
    let cursor = start;
    for (const r of overlapping) {
      const from = Math.max(cursor, r.start);
      if (r.end > from) {
        rawCredit += (r.end - from) * r.unitPerMs;
        cursor = r.end;
      }
    }
    const credit = Math.min(unitPriceKopecks, Math.round(rawCredit));
    const charge = Math.max(0, unitPriceKopecks - credit);
    creditKopecks += credit;
    totalKopecks += charge;
    perSlot.push({ slot, covered: false, priceKopecks: charge });
  }

  return {
    perSlot,
    newSlotsCount: perSlot.filter((p) => !p.covered).length,
    alreadyPaidCount,
    creditKopecks,
    totalKopecks,
  };
}

export interface PlacementOverview extends PlacementQuote {
  profileId: string;
  verificationStatus: string;
  isPublished: boolean;
  dayPriceKopecks: number;
  hourPackageHours: number;
  hourPackagePriceKopecks: number;
  maxDaysPerPurchase: number;
  maxHoursPerPurchase: number;
  packages: readonly { days: PlacementPackageDays; priceKopecks: number }[];
  recentPackageOrders: Array<{
    id: string;
    amountKopecks: number;
    status: string;
    paymentUrl: string | null;
    packageDays: number;
    dates: string[];
    conflictDates: string[];
    createdAt: Date;
  }>;
  isActiveNow: boolean;
  permanentPlacement: boolean;
  activeSlotEndsAt: Date | null;
  paidThroughAt: Date | null;
  upcomingSlots: ModelPlacementSlot[];
}

@Injectable()
export class PlacementService implements OnModuleInit {
  private readonly logger = new Logger(PlacementService.name);

  constructor(
    @Inject('DRIZZLE') private readonly db: any,
    private readonly walletService: WalletService,
  ) {}

  onModuleInit(): void {
    this.walletService.registerPlacementPackageHandler((tx, topup, paymentId) => this.fulfillPaidPackage(tx, topup, paymentId));
  }

  /** Ставка от 15 000 ₽ в час даёт бейдж Премиум в каталоге; наценки на размещение больше нет. */
  private async computeIsPremium(modelProfileId: string, db: any = this.db): Promise<boolean> {
    const [profile] = await db
      .select({ rateHourly: modelProfiles.rateHourly })
      .from(modelProfiles)
      .where(eq(modelProfiles.id, modelProfileId))
      .limit(1);
    return Math.round(Number(profile?.rateHourly ?? 0) * 100) >= PREMIUM_MIN_HOURLY_RATE_KOPECKS;
  }

  /** Единая цена суток в размещении (75 ₽/день из пакета 3 дней); наценка Премиум в размещении отключена. */
  private unitPrice(kind: PlacementKind): number {
    return kind === 'day' ? PLACEMENT_DAY_PRICE_KOPECKS : HOUR_UNIT_VALUE_KOPECKS;
  }

  /** 1 час показа = 1 час банка (наценка Премиум в размещении отключена). */
  private hoursPerSlot(): number {
    return 1;
  }

  private resolveRequestedSlots(selection: PlacementSelection, now: Date): PlacementSlotInterval[] {
    if (selection.kind === 'day') {
      if (!selection.dates?.length) throw new BadRequestException('Выберите хотя бы один день показа');
      throw new BadRequestException('Выберите пакет на 3, 7 или 30 дней и оплатите его напрямую');
    }
    if (!selection.hours?.length) throw new BadRequestException('Выберите хотя бы один час показа');
    return buildHourSlots(selection.hours, now);
  }

  private async requireProfile(userId: string, db: any = this.db) {
    const [profile] = await db.select().from(modelProfiles).where(eq(modelProfiles.userId, userId)).limit(1);
    if (!profile) throw new NotFoundException('Анкета модели не найдена');
    return profile;
  }

  private async getBalance(userId: string, db: any = this.db): Promise<{ balanceKopecks: number; hourBalance: number }> {
    const [account] = await db.select().from(walletAccounts).where(eq(walletAccounts.userId, userId));
    return {
      balanceKopecks: account?.balanceKopecks ?? 0,
      hourBalance: account?.hourBalance ?? 0,
    };
  }

  async getOverview(userId: string, db: any = this.db): Promise<PlacementOverview> {
    const profile = await this.requireProfile(userId, db);
    const now = new Date();
    const isPremium = await this.computeIsPremium(profile.id, db);
    const { balanceKopecks, hourBalance } = await this.getBalance(userId, db);
    const upcomingSlots: ModelPlacementSlot[] = await db
      .select()
      .from(modelPlacementSlots)
      .where(and(eq(modelPlacementSlots.modelProfileId, profile.id), gt(modelPlacementSlots.endsAt, now)))
      .orderBy(asc(modelPlacementSlots.startsAt))
      .limit(200);
    const recentOrders: WalletTopup[] = await db
      .select()
      .from(walletTopups)
      .where(and(eq(walletTopups.userId, userId), eq(walletTopups.kind, 'placement_package')))
      .orderBy(desc(walletTopups.createdAt))
      .limit(5);

    const activeSlot = upcomingSlots.find((slot) => new Date(slot.startsAt) <= now && new Date(slot.endsAt) > now);
    const lastSlot = upcomingSlots[upcomingSlots.length - 1];

    return {
      profileId: profile.id,
      verificationStatus: profile.verificationStatus ?? 'pending',
      isPublished: profile.isPublished ?? false,
      kind: 'day',
      isPremium,
      unitPriceKopecks: this.unitPrice('day'),
      dayPriceKopecks: this.unitPrice('day'),
      hourPackageHours: HOUR_PACKAGE_HOURS,
      hourPackagePriceKopecks: HOUR_PACKAGE_PRICE_KOPECKS,
      maxDaysPerPurchase: MAX_DAYS_PER_PURCHASE,
      maxHoursPerPurchase: MAX_HOURS_PER_PURCHASE,
      packages: PLACEMENT_PACKAGES,
      recentPackageOrders: recentOrders.map((order) => {
        const meta = (order.metadata ?? {}) as { packageDays?: number; dates?: string[]; conflictDates?: string[] };
        return {
          id: order.id,
          amountKopecks: order.amountKopecks,
          status: order.status,
          paymentUrl: order.paymentUrl,
          packageDays: Number(meta.packageDays ?? 0),
          dates: Array.isArray(meta.dates) ? meta.dates : [],
          conflictDates: Array.isArray(meta.conflictDates) ? meta.conflictDates : [],
          createdAt: order.createdAt,
        };
      }),
      requestedCount: 0,
      newSlotsCount: 0,
      alreadyPaidCount: 0,
      creditKopecks: 0,
      totalKopecks: 0,
      totalHours: 0,
      balanceKopecks,
      hourBalance,
      enoughBalance: true,
      enoughHours: true,
      isActiveNow: Boolean(profile.permanentPlacement) || Boolean(activeSlot),
      permanentPlacement: Boolean(profile.permanentPlacement),
      activeSlotEndsAt: activeSlot ? new Date(activeSlot.endsAt) : null,
      paidThroughAt: lastSlot ? new Date(lastSlot.endsAt) : null,
      upcomingSlots,
    };
  }

  async quote(userId: string, selection: PlacementSelection): Promise<PlacementQuote> {
    const now = new Date();
    const profile = await this.requireProfile(userId);
    const requested = this.resolveRequestedSlots(selection, now);
    if (!requested.length) throw new BadRequestException('Все выбранные часы уже прошли');

    const [isPremium, wallet, existing] = await Promise.all([
      this.computeIsPremium(profile.id),
      this.getBalance(userId),
      this.findOverlappingSlots(profile.id, requested),
    ]);
    const unitPriceKopecks = this.unitPrice(selection.kind);
    const priced = priceRequestedSlots(requested, existing, unitPriceKopecks);
    const totalHours = priced.newSlotsCount * this.hoursPerSlot();

    return {
      kind: selection.kind,
      isPremium,
      unitPriceKopecks,
      requestedCount: requested.length,
      newSlotsCount: priced.newSlotsCount,
      alreadyPaidCount: priced.alreadyPaidCount,
      creditKopecks: 0,
      totalKopecks: 0,
      totalHours,
      balanceKopecks: wallet.balanceKopecks,
      hourBalance: wallet.hourBalance,
      enoughBalance: true,
      enoughHours: wallet.hourBalance >= totalHours,
    };
  }

  /**
   * Создание заявки на прямую оплату пакета размещения (3/7/30 дней) через T-Bank.
   * Рублёвый баланс модели не используется и не пополняется.
   */
  async createPackageCheckout(
    userId: string,
    days: number,
    dates: string[],
  ): Promise<{ orderId: string; amountKopecks: number; paymentUrl?: string; simulationAvailable: boolean }> {
    const pkg = findPlacementPackage(days);
    if (!pkg) throw new BadRequestException('Выберите пакет на 3, 7 или 30 дней');

    const profile = await this.requireProfile(userId);
    if (profile.verificationStatus !== 'verified') {
      throw new BadRequestException('Сначала пройдите верификацию анкеты — размещение доступно только верифицированным моделям');
    }
    if (!profile.isPublished) {
      throw new BadRequestException('Опубликуйте анкету перед оплатой размещения — иначе она не будет видна в каталоге');
    }

    const now = new Date();
    const normalizedDates = validatePackageDates(dates, pkg.days, now);
    if (!profile.permanentPlacement) {
      const slots = normalizedDates.map((d) => daySlotFromMskDate(d));
      const existing = await this.findOverlappingSlots(profile.id, slots);
      const busy = slots.some((s) => existing.some((r) => new Date(r.startsAt) <= s.startsAt && new Date(r.endsAt) >= s.endsAt));
      if (busy) {
        throw new BadRequestException('Некоторые выбранные дни уже оплачены — снимите их выделение в календаре');
      }
    }

    const result = await this.walletService.createPlacementOrder({
      userId,
      amountKopecks: pkg.priceKopecks,
      metadata: { packageDays: pkg.days, dates: normalizedDates },
    });
    return { ...result, amountKopecks: pkg.priceKopecks };
  }

  /** Dev-эмуляция оплаты пакета размещения (только при WALLET_SIMULATION_ENABLED=true). */
  async simulatePackageOrder(userId: string, orderId: string): Promise<PlacementOverview> {
    await this.walletService.simulatePlacementOrder(userId, orderId);
    return this.getOverview(userId);
  }

  /**
   * Фулфилмент оплаченного пакета по вебхуку T-Bank CONFIRMED (или dev-эмуляции).
   * Идемпотентен; открывает выбранные свободные дни. Если день успели занять — НЕ начисляет банк часов,
   * а помечает заявку refund_pending для возврата стоимости занятых дней.
   */
  private async fulfillPaidPackage(tx: any, topup: WalletTopup, paymentId: string): Promise<void> {
    const [profile] = await tx.select().from(modelProfiles).where(eq(modelProfiles.userId, topup.userId)).for('update').limit(1);
    if (!profile) throw new NotFoundException('Анкета модели не найдена');

    const meta = (topup.metadata ?? {}) as { packageDays?: number; dates?: string[] };
    const dates = Array.isArray(meta.dates) ? meta.dates : [];
    const slots = dates.map((d) => daySlotFromMskDate(d));
    const existing = slots.length ? await this.findOverlappingSlots(profile.id, slots, tx) : [];
    const now = new Date();
    const expiredDates = dates.filter((_, i) => slots[i].endsAt <= now);
    const isCovered = (s: PlacementSlotInterval) =>
      Boolean(profile.permanentPlacement) ||
      existing.some((r) => new Date(r.startsAt).getTime() <= s.startsAt.getTime() && new Date(r.endsAt).getTime() >= s.endsAt.getTime());

    // A paid link may be completed after midnight. Never report an already
    // expired day as newly delivered; preserve it for explicit refund review.
    const freshDates = dates.filter((_, i) => !isCovered(slots[i]) && slots[i].endsAt > now);
    const conflictDates = dates.filter((_, i) => isCovered(slots[i]) || slots[i].endsAt <= now);

    if (freshDates.length > 0) {
      const basePrice = Math.floor(topup.amountKopecks / dates.length);
      const remainder = topup.amountKopecks % dates.length;
      const newSlots: any[] = [];
      for (const d of freshDates) {
        const s = daySlotFromMskDate(d);
        const priceKopecks = basePrice + (dates.indexOf(d) < remainder ? 1 : 0);
        const midnight = existing.find((r) => new Date(r.startsAt).getTime() === s.startsAt.getTime());
        if (midnight) {
          // A previously paid 00:00 hour shares the unique profile/start key
          // with a day. Extend that same row instead of deleting paid time or
          // repeatedly failing the already charged bank order with 23505.
          await tx.update(modelPlacementSlots).set({
            kind: 'day', endsAt: s.endsAt, priceKopecks: midnight.priceKopecks + priceKopecks,
          }).where(eq(modelPlacementSlots.id, midnight.id));
        } else {
          newSlots.push({
            modelProfileId: profile.id,
            userId: topup.userId,
            kind: 'day',
            startsAt: s.startsAt,
            endsAt: s.endsAt,
            priceKopecks,
          });
        }
      }
      if (newSlots.length) await tx.insert(modelPlacementSlots).values(newSlots);
    }

    const [account] = await tx.select().from(walletAccounts).where(eq(walletAccounts.userId, topup.userId));
    await tx.insert(walletTransactions).values({
      userId: topup.userId,
      type: 'placement_package_charge',
      amountKopecks: 0,
      balanceAfterKopecks: account?.balanceKopecks ?? 0,
      topupId: topup.id,
      idempotencyKey: `placement-package:${topup.id}`,
      description: `Прямая оплата пакета размещения на ${dates.length} дн. (${freshDates.length} новых дней)`,
    }).onConflictDoNothing();

    const needsRefund = conflictDates.length > 0;
    if (needsRefund) {
      this.logger.error(
        `PLACEMENT_PACKAGE_PARTIAL_CONFLICT order=${topup.orderId} user=${topup.userId} conflictDates=${conflictDates.join(',')} — requires manual refund`,
      );
    }
    await tx.update(walletTopups).set({
      status: needsRefund ? 'refund_pending' : 'succeeded',
      tbankPaymentId: paymentId,
      metadata: { ...(topup.metadata ?? {}), conflictDates, expiredDates },
      confirmedAt: new Date(),
      updatedAt: new Date(),
    }).where(eq(walletTopups.id, topup.id));
  }

  /** Покупка пакета 24 часа за 500 ₽ с рублёвого баланса. Часы попадают в банк и тратятся на любые даты. */
  async purchaseHourPackage(userId: string): Promise<PlacementOverview> {
    await this.walletService.purchaseHourPackage(userId, HOUR_PACKAGE_HOURS, HOUR_PACKAGE_PRICE_KOPECKS);
    return this.getOverview(userId);
  }

  /**
   * Бесплатный перенос ещё не начавшегося оплаченного дня на любой свободный день в горизонте 30 дней.
   * Уже начавшийся (текущий) или прошедший день перенести нельзя.
   */
  async rescheduleDaySlot(userId: string, slotId: string, targetDate: string): Promise<PlacementOverview> {
    const now = new Date();
    const [normalizedDate] = validatePackageDates([targetDate], 1, now);
    const target = daySlotFromMskDate(normalizedDate);

    await this.db.transaction(async (tx: any) => {
      const [profile] = await tx.select().from(modelProfiles).where(eq(modelProfiles.userId, userId)).for('update').limit(1);
      if (!profile) throw new NotFoundException('Анкета модели не найдена');

      const [slot] = await tx.select().from(modelPlacementSlots)
        .where(and(eq(modelPlacementSlots.id, slotId), eq(modelPlacementSlots.modelProfileId, profile.id)))
        .for('update')
        .limit(1);
      if (!slot || slot.kind !== 'day') throw new NotFoundException('Оплаченный день не найден');
      if (new Date(slot.startsAt).getTime() <= now.getTime()) {
        throw new BadRequestException('Перенести можно только будущую дату до её начала (00:00 МСК)');
      }
      if (new Date(slot.startsAt).getTime() === target.startsAt.getTime()) {
        throw new BadRequestException('Этот день уже выбран');
      }

      const overlapping = await this.findOverlappingSlots(profile.id, [target], tx);
      if (overlapping.some((r) => r.id !== slotId)) {
        throw new ConflictException('Этот день уже оплачен — выберите другую свободную дату');
      }

      try {
        await tx.update(modelPlacementSlots)
          .set({ startsAt: target.startsAt, endsAt: target.endsAt })
          .where(eq(modelPlacementSlots.id, slotId));
      } catch (error) {
        if ((error as { code?: string })?.code === '23505') {
          throw new ConflictException('Этот день уже оплачен — выберите другую свободную дату');
        }
        throw error;
      }
    });

    return this.getOverview(userId);
  }

  /**
   * Расходование остатка банка часов на выбранные часы показа в одной транзакции.
   * Покупка суток за рублёвый баланс отключена — сутки оплачиваются пакетами напрямую.
   */
  async purchase(userId: string, selection: PlacementSelection): Promise<PlacementOverview> {
    if (selection.kind === 'day') {
      throw new BadRequestException('Оплата суток с баланса отключена — выберите пакет на 3, 7 или 30 дней и оплатите его напрямую');
    }
    const now = new Date();
    return this.db.transaction(async (tx: any) => {
      // Package CONFIRMED locks account before profile. Keep that order here
      // too so an hour allocation cannot deadlock against its fulfillment.
      await this.walletService.lockPlacementAccount(tx, userId);
      const [profile] = await tx.select().from(modelProfiles).where(eq(modelProfiles.userId, userId)).for('update').limit(1);
      if (!profile) throw new NotFoundException('Анкета модели не найдена');
      if (profile.verificationStatus !== 'verified') {
        throw new BadRequestException('Сначала пройдите верификацию анкеты — платное размещение доступно только верифицированным моделям');
      }
      if (!profile.isPublished) {
        throw new BadRequestException('Опубликуйте анкету перед покупкой размещения — иначе она не будет видна в каталоге');
      }

      const requested = this.resolveRequestedSlots(selection, now);
      if (!requested.length) throw new BadRequestException('Все выбранные часы уже прошли');

      const unitPriceKopecks = this.unitPrice(selection.kind);
      const existing = await this.findOverlappingSlots(profile.id, requested, tx);
      const { perSlot, newSlotsCount } = priceRequestedSlots(requested, existing, unitPriceKopecks);
      const fresh = perSlot.filter((p) => !p.covered);

      if (fresh.length > 0) {
        const totalHours = fresh.length * this.hoursPerSlot();
        await this.walletService.debitHours({
          tx,
          userId,
          hours: totalHours,
          idempotencyKey: `placement-hours:${profile.id}:${randomUUID()}`,
          description: `Почасовое размещение из банка: −${totalHours} ч (${newSlotsCount} ч показа)`,
        });
      }

      if (fresh.length > 0) {
        // Частично пересекающиеся слоты (например, час с 00:00 при покупке суток с 00:00)
        // нельзя оставлять: unique (model_profile_id, starts_at) даст 23505.
        // Стоимость таких слотов уже зачтена в creditKopecks — пересоздаём их атомарно.
        const replaceIds = existing
          .filter((row) => {
            const rs = new Date(row.startsAt).getTime();
            const re = new Date(row.endsAt).getTime();
            if (rs === re) return false;
            return fresh.some((p) => {
              const s = p.slot.startsAt.getTime();
              const e = p.slot.endsAt.getTime();
              const subsumesRow = s <= rs && e >= re;
              const subsumesFresh = rs <= s && re >= e;
              return (subsumesRow || subsumesFresh) && !(s === rs && e === re);
            });
          })
          .map((row) => row.id);
        const replaceStartTimes = new Set(
          fresh
            .filter((p) => existing.some((row) => new Date(row.startsAt).getTime() === p.slot.startsAt.getTime()))
            .map((p) => p.slot.startsAt.getTime()),
        );
        if (replaceIds.length > 0) {
          await tx.delete(modelPlacementSlots).where(inArray(modelPlacementSlots.id, replaceIds));
        }
        const toInsert = fresh
          .filter((p) => replaceStartTimes.has(p.slot.startsAt.getTime()) || !existing.some((row) => new Date(row.startsAt).getTime() === p.slot.startsAt.getTime()))
          .map((p) => ({
            modelProfileId: profile.id,
            userId,
            kind: selection.kind,
            startsAt: p.slot.startsAt,
            endsAt: p.slot.endsAt,
            priceKopecks: p.priceKopecks,
          }));
        if (toInsert.length > 0) {
          await tx.insert(modelPlacementSlots).values(toInsert);
        }
      }

      return this.getOverview(userId, tx);
    });
  }

  private async findOverlappingSlots(modelProfileId: string, slots: PlacementSlotInterval[], db: any = this.db): Promise<ExistingSlotRow[]> {
    if (slots.length === 0) return [];
    const minStart = new Date(Math.min(...slots.map((s) => s.startsAt.getTime())));
    const maxEnd = new Date(Math.max(...slots.map((s) => s.endsAt.getTime())));
    return db
      .select({
        id: modelPlacementSlots.id,
        startsAt: modelPlacementSlots.startsAt,
        endsAt: modelPlacementSlots.endsAt,
        priceKopecks: modelPlacementSlots.priceKopecks,
      })
      .from(modelPlacementSlots)
      .where(and(
        eq(modelPlacementSlots.modelProfileId, modelProfileId),
        lt(modelPlacementSlots.startsAt, maxEnd),
        gt(modelPlacementSlots.endsAt, minStart),
      ));
  }
}
