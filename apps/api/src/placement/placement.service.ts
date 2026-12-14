import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import {
  modelPlacementSlots,
  modelProfilePrograms,
  modelProfiles,
  modelPrograms,
  walletAccounts,
  type ModelPlacementSlot,
} from '@escort/db';
import { WalletService } from '../wallet/wallet.service';
import {
  MAX_DAYS_PER_PURCHASE,
  MAX_HOURS_PER_PURCHASE,
  PLACEMENT_DAY_PRICE_KOPECKS,
  PLACEMENT_HOUR_PRICE_KOPECKS,
  PREMIUM_MIN_PROGRAM_PRICE_KOPECKS,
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
  totalKopecks: number;
  balanceKopecks: number;
  enoughBalance: boolean;
}

export interface PlacementOverview extends PlacementQuote {
  profileId: string;
  verificationStatus: string;
  isPublished: boolean;
  dayPriceKopecks: number;
  hourPriceKopecks: number;
  maxDaysPerPurchase: number;
  maxHoursPerPurchase: number;
  isActiveNow: boolean;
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

  /** Базовая программа от 15 000 ₽ делает анкету Премиум — размещение ×2. */
  private async computeIsPremium(modelProfileId: string, db: any = this.db): Promise<boolean> {
    const rows = await db
      .select({ price: modelPrograms.price })
      .from(modelProfilePrograms)
      .innerJoin(modelPrograms, eq(modelProfilePrograms.programId, modelPrograms.id))
      .where(and(eq(modelProfilePrograms.modelId, modelProfileId), eq(modelPrograms.kind, 'program'), eq(modelPrograms.isActive, true)));
    return rows.some((row: { price: string | null }) => Math.round(Number(row.price ?? 0) * 100) >= PREMIUM_MIN_PROGRAM_PRICE_KOPECKS);
  }

  private unitPrice(kind: PlacementKind, isPremium: boolean): number {
    const base = kind === 'day' ? PLACEMENT_DAY_PRICE_KOPECKS : PLACEMENT_HOUR_PRICE_KOPECKS;
    return isPremium ? base * PREMIUM_PLACEMENT_MULTIPLIER : base;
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

  private async getBalance(userId: string, db: any = this.db): Promise<number> {
    const [account] = await db.select().from(walletAccounts).where(eq(walletAccounts.userId, userId));
    return account?.balanceKopecks ?? 0;
  }

  async getOverview(userId: string, db: any = this.db): Promise<PlacementOverview> {
    const profile = await this.requireProfile(userId, db);
    const now = new Date();
    const isPremium = await this.computeIsPremium(profile.id, db);
    const balanceKopecks = await this.getBalance(userId, db);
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
      hourPriceKopecks: this.unitPrice('hour', isPremium),
      maxDaysPerPurchase: MAX_DAYS_PER_PURCHASE,
      maxHoursPerPurchase: MAX_HOURS_PER_PURCHASE,
      requestedCount: 0,
      newSlotsCount: 0,
      alreadyPaidCount: 0,
      totalKopecks: 0,
      balanceKopecks,
      enoughBalance: true,
      isActiveNow: Boolean(activeSlot),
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

    const [isPremium, balanceKopecks, existing] = await Promise.all([
      this.computeIsPremium(profile.id),
      this.getBalance(userId),
      this.findExistingSlots(profile.id, requested),
    ]);
    const unitPriceKopecks = this.unitPrice(selection.kind, isPremium);
    const newSlotsCount = requested.length - existing.size;
    const totalKopecks = newSlotsCount * unitPriceKopecks;

    return {
      kind: selection.kind,
      isPremium,
      unitPriceKopecks,
      requestedCount: requested.length,
      newSlotsCount,
      alreadyPaidCount: existing.size,
      totalKopecks,
      balanceKopecks,
      enoughBalance: balanceKopecks >= totalKopecks,
    };
  }

  /**
   * Покупка выбранных дней/часов: списание с баланса и создание окон в одной транзакции.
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
      const existing = await this.findExistingSlots(profile.id, requested, tx);
      const fresh = requested.filter((slot) => !existing.has(slot.startsAt.getTime()));

      if (fresh.length > 0) {
        const totalKopecks = fresh.length * unitPriceKopecks;
        const unitLabel = selection.kind === 'day' ? 'сут.' : 'час.';
        const description = `Размещение анкеты${isPremium ? ' (Премиум ×2)' : ''}: ${fresh.length} ${unitLabel} × ${unitPriceKopecks / 100} ₽`;
        await this.walletService.debit({
          tx,
          userId,
          amountKopecks: totalKopecks,
          type: 'placement_charge',
          idempotencyKey: `placement:${profile.id}:${randomUUID()}`,
          description,
        });
        await tx.insert(modelPlacementSlots).values(
          fresh.map((slot) => ({
            modelProfileId: profile.id,
            userId,
            kind: selection.kind,
            startsAt: slot.startsAt,
            endsAt: slot.endsAt,
            priceKopecks: unitPriceKopecks,
          })),
        );
      }

      return this.getOverview(userId, tx);
    });
  }

  private async findExistingSlots(modelProfileId: string, slots: PlacementSlotInterval[], db: any = this.db): Promise<Set<number>> {
    const rows = await db
      .select({ startsAt: modelPlacementSlots.startsAt })
      .from(modelPlacementSlots)
      .where(and(
        eq(modelPlacementSlots.modelProfileId, modelProfileId),
        inArray(modelPlacementSlots.startsAt, slots.map((slot) => slot.startsAt)),
      ));
    return new Set(rows.map((row: { startsAt: Date | string }) => new Date(row.startsAt).getTime()));
  }
}
