import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { and, asc, eq, gt, inArray, lt } from 'drizzle-orm';
import {
  modelPlacementSlots,
  modelProfiles,
  walletAccounts,
  type ModelPlacementSlot,
} from '@escort/db';
import { WalletService } from '../wallet/wallet.service';
import {
  HOUR_PACKAGE_HOURS,
  HOUR_PACKAGE_PRICE_KOPECKS,
  HOUR_UNIT_VALUE_KOPECKS,
  MAX_DAYS_PER_PURCHASE,
  MAX_HOURS_PER_PURCHASE,
  PLACEMENT_DAY_PRICE_KOPECKS,
  PREMIUM_MIN_HOURLY_RATE_KOPECKS,
  PREMIUM_PLACEMENT_MULTIPLIER,
} from './placement.constants';
import { buildDaySlots, buildHourSlots, type PlacementSlotInterval } from './placement.slots';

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
  isActiveNow: boolean;
  permanentPlacement: boolean;
  activeSlotEndsAt: Date | null;
  paidThroughAt: Date | null;
  upcomingSlots: ModelPlacementSlot[];
}

@Injectable()
export class PlacementService {
  constructor(
    @Inject('DRIZZLE') private readonly db: any,
    private readonly walletService: WalletService,
  ) {}

  /** Ставка от 15 000 ₽ в час делает анкету Премиум — размещение ×2 (цена программ и ночи не влияют). */
  private async computeIsPremium(modelProfileId: string, db: any = this.db): Promise<boolean> {
    const [profile] = await db
      .select({ rateHourly: modelProfiles.rateHourly })
      .from(modelProfiles)
      .where(eq(modelProfiles.id, modelProfileId))
      .limit(1);
    return Math.round(Number(profile?.rateHourly ?? 0) * 100) >= PREMIUM_MIN_HOURLY_RATE_KOPECKS;
  }

  /** Цена суток в копейках; для часа — условная стоимость 1 часа банка (нужна для зачёта при покупке суток). */
  private unitPrice(kind: PlacementKind, isPremium: boolean): number {
    const base = kind === 'day' ? PLACEMENT_DAY_PRICE_KOPECKS : HOUR_UNIT_VALUE_KOPECKS;
    return isPremium ? base * PREMIUM_PLACEMENT_MULTIPLIER : base;
  }

  /** Сколько часов банка расходуется на 1 час показа: 1 обычный / 2 Премиум. */
  private hoursPerSlot(isPremium: boolean): number {
    return isPremium ? PREMIUM_PLACEMENT_MULTIPLIER : 1;
  }

  private resolveRequestedSlots(selection: PlacementSelection, now: Date): PlacementSlotInterval[] {
    if (selection.kind === 'day') {
      if (!selection.dates?.length) throw new BadRequestException('Выберите хотя бы один день показа');
      return buildDaySlots(selection.dates, now);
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

    const activeSlot = upcomingSlots.find((slot) => new Date(slot.startsAt) <= now && new Date(slot.endsAt) > now);
    const lastSlot = upcomingSlots[upcomingSlots.length - 1];

    return {
      profileId: profile.id,
      verificationStatus: profile.verificationStatus ?? 'pending',
      isPublished: profile.isPublished ?? false,
      kind: 'day',
      isPremium,
      unitPriceKopecks: this.unitPrice('day', isPremium),
      dayPriceKopecks: this.unitPrice('day', isPremium),
      hourPackageHours: HOUR_PACKAGE_HOURS,
      hourPackagePriceKopecks: HOUR_PACKAGE_PRICE_KOPECKS,
      maxDaysPerPurchase: MAX_DAYS_PER_PURCHASE,
      maxHoursPerPurchase: MAX_HOURS_PER_PURCHASE,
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
    if (!requested.length) throw new BadRequestException('Все выбранные даты или часы уже прошли');

    const [isPremium, wallet, existing] = await Promise.all([
      this.computeIsPremium(profile.id),
      this.getBalance(userId),
      this.findOverlappingSlots(profile.id, requested),
    ]);
    const unitPriceKopecks = this.unitPrice(selection.kind, isPremium);
    const priced = priceRequestedSlots(requested, existing, unitPriceKopecks);
    const totalHours = selection.kind === 'hour' ? priced.newSlotsCount * this.hoursPerSlot(isPremium) : 0;
    const totalKopecks = selection.kind === 'day' ? priced.totalKopecks : 0;

    return {
      kind: selection.kind,
      isPremium,
      unitPriceKopecks,
      requestedCount: requested.length,
      newSlotsCount: priced.newSlotsCount,
      alreadyPaidCount: priced.alreadyPaidCount,
      creditKopecks: selection.kind === 'day' ? priced.creditKopecks : 0,
      totalKopecks,
      totalHours,
      balanceKopecks: wallet.balanceKopecks,
      hourBalance: wallet.hourBalance,
      enoughBalance: selection.kind === 'day' ? wallet.balanceKopecks >= totalKopecks : true,
      enoughHours: selection.kind === 'hour' ? wallet.hourBalance >= totalHours : true,
    };
  }

  /** Покупка пакета 24 часа за 500 ₽ с рублёвого баланса. Часы попадают в банк и тратятся на любые даты. */
  async purchaseHourPackage(userId: string): Promise<PlacementOverview> {
    await this.walletService.purchaseHourPackage(userId, HOUR_PACKAGE_HOURS, HOUR_PACKAGE_PRICE_KOPECKS);
    return this.getOverview(userId);
  }

  /**
   * Покупка выбранных дней (с баланса в ₽) или часов (из банка часов) в одной транзакции.
   * Блокировка строки анкеты сериализует параллельные покупки одной модели.
   */
  async purchase(userId: string, selection: PlacementSelection): Promise<PlacementOverview> {
    const now = new Date();
    return this.db.transaction(async (tx: any) => {
      const [profile] = await tx.select().from(modelProfiles).where(eq(modelProfiles.userId, userId)).for('update').limit(1);
      if (!profile) throw new NotFoundException('Анкета модели не найдена');
      if (profile.verificationStatus !== 'verified') {
        throw new BadRequestException('Сначала пройдите верификацию анкеты — платное размещение доступно только верифицированным моделям');
      }
      if (!profile.isPublished) {
        throw new BadRequestException('Опубликуйте анкету перед покупкой размещения — иначе она не будет видна в каталоге');
      }

      const requested = this.resolveRequestedSlots(selection, now);
      if (!requested.length) throw new BadRequestException('Все выбранные даты или часы уже прошли');

      const isPremium = await this.computeIsPremium(profile.id, tx);
      const unitPriceKopecks = this.unitPrice(selection.kind, isPremium);
      const existing = await this.findOverlappingSlots(profile.id, requested, tx);
      const { perSlot, newSlotsCount, totalKopecks } = priceRequestedSlots(requested, existing, unitPriceKopecks);
      const fresh = perSlot.filter((p) => !p.covered);

      if (selection.kind === 'day' && fresh.length > 0 && totalKopecks > 0) {
        const description = `Размещение анкеты${isPremium ? ' (Премиум ×2)' : ''}: ${newSlotsCount} сут. × ${unitPriceKopecks / 100} ₽`;
        await this.walletService.debit({
          tx,
          userId,
          amountKopecks: totalKopecks,
          type: 'placement_charge',
          idempotencyKey: `placement:${profile.id}:${randomUUID()}`,
          description,
        });
      }

      if (selection.kind === 'hour' && fresh.length > 0) {
        const totalHours = fresh.length * this.hoursPerSlot(isPremium);
        await this.walletService.debitHours({
          tx,
          userId,
          hours: totalHours,
          idempotencyKey: `placement-hours:${profile.id}:${randomUUID()}`,
          description: `Почасовое размещение из банка${isPremium ? ' (Премиум ×2)' : ''}: −${totalHours} ч (${newSlotsCount} ч показа)`,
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
