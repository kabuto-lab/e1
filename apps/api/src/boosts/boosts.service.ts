import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { and, asc, desc, eq, gt, inArray, lte } from 'drizzle-orm';
import {
  modelBoosts,
  modelPlacementSlots,
  modelProfiles,
  walletAccounts,
  type BoostDurationHours,
  type BoostTier,
  type ModelBoost,
} from '@escort/db';
import { WalletService } from '../wallet/wallet.service';
import {
  BOOST_DURATIONS,
  BOOST_PRICES_KOPECKS,
  BOOST_TIER_LABELS,
  BOOST_TIERS,
  HOUR_MS,
  getBoostPriceKopecks,
} from './boosts.constants';

export interface BoostPurchaseSelection {
  tier: BoostTier;
  hours: BoostDurationHours;
}

export interface BoostOverview {
  profileId: string;
  balanceKopecks: number;
  placementActive: boolean;
  placementEndsAt: Date | null;
  permanentPlacement: boolean;
  priceGrid: typeof BOOST_PRICES_KOPECKS;
  activeBoosts: ModelBoost[];
  historyBoosts: ModelBoost[];
}

export interface BoostPurchaseResult {
  boost: ModelBoost;
  /** true, если пакет обрезан по концу оплаченного размещения. */
  clampedToPlacement: boolean;
  overview: BoostOverview;
}

/**
 * Конец непрерывного оплаченного окна размещения, начиная с текущего момента.
 * Учитывает только слоты, идущие подряд без разрыва от активного сейчас:
 * если размещение оплачено до 18:00, а следующий слот начинается завтра в 10:00,
 * буст, купленный в 15:00, не должен «гореть» ночью, когда анкета скрыта.
 */
export function computePlacementCoverageEnd(
  slots: Array<{ startsAt: Date | string; endsAt: Date | string }>,
  now: Date,
): Date | null {
  const nowMs = now.getTime();
  const sorted = [...slots]
    .map((s) => ({ start: new Date(s.startsAt).getTime(), end: new Date(s.endsAt).getTime() }))
    .filter((s) => s.end > nowMs)
    .sort((a, b) => a.start - b.start);

  let coverageEnd = nowMs;
  let started = false;
  for (const slot of sorted) {
    if (!started) {
      if (slot.start > nowMs) break; // активного сейчас слота нет
      coverageEnd = slot.end;
      started = true;
    } else if (slot.start <= coverageEnd) {
      coverageEnd = Math.max(coverageEnd, slot.end);
    } else {
      break;
    }
  }
  return started ? new Date(coverageEnd) : null;
}

@Injectable()
export class BoostsService {
  constructor(
    @Inject('DRIZZLE') private readonly db: any,
    private readonly walletService: WalletService,
  ) {}

  private async requireProfile(userId: string, db: any = this.db, lock = false) {
    let qb = db.select().from(modelProfiles).where(eq(modelProfiles.userId, userId));
    if (lock) qb = qb.for('update');
    const [profile] = await qb.limit(1);
    if (!profile) throw new NotFoundException('Анкета модели не найдена');
    return profile;
  }

  private async getBalance(userId: string, db: any = this.db): Promise<number> {
    const [account] = await db.select().from(walletAccounts).where(eq(walletAccounts.userId, userId));
    return account?.balanceKopecks ?? 0;
  }

  private async getFuturePlacementSlots(profileId: string, now: Date, db: any = this.db) {
    return db
      .select({ startsAt: modelPlacementSlots.startsAt, endsAt: modelPlacementSlots.endsAt })
      .from(modelPlacementSlots)
      .where(and(eq(modelPlacementSlots.modelProfileId, profileId), gt(modelPlacementSlots.endsAt, now)))
      .orderBy(asc(modelPlacementSlots.startsAt))
      .limit(500);
  }

  async getOverview(userId: string, db: any = this.db): Promise<BoostOverview> {
    const now = new Date();
    const profile = await this.requireProfile(userId, db);
    const [slots, balanceKopecks, recentBoosts] = await Promise.all([
      this.getFuturePlacementSlots(profile.id, now, db),
      this.getBalance(userId, db),
      db
        .select()
        .from(modelBoosts)
        .where(eq(modelBoosts.modelProfileId, profile.id))
        .orderBy(desc(modelBoosts.createdAt))
        .limit(20),
    ]);

    return {
      profileId: profile.id,
      balanceKopecks,
      placementActive: Boolean(profile.permanentPlacement) || computePlacementCoverageEnd(slots, now) !== null,
      placementEndsAt: profile.permanentPlacement ? null : computePlacementCoverageEnd(slots, now),
      permanentPlacement: Boolean(profile.permanentPlacement),
      priceGrid: BOOST_PRICES_KOPECKS,
      activeBoosts: recentBoosts.filter((b: ModelBoost) => new Date(b.startsAt) <= now && new Date(b.endsAt) > now),
      historyBoosts: recentBoosts,
    };
  }

  /**
   * Покупка пакета продвижения: только для верифицированной опубликованной анкеты
   * и только если пакет целиком помещается в оплаченное непрерывное окно показа.
   * Блокировка строки анкеты сериализует параллельные покупки размещения и бустов одной модели.
   */
  async purchase(userId: string, selection: BoostPurchaseSelection): Promise<BoostPurchaseResult> {
    if (!BOOST_TIERS.includes(selection.tier) || !BOOST_DURATIONS.includes(selection.hours)) {
      throw new BadRequestException('Некорректный тариф или длительность продвижения');
    }

    const now = new Date();
    const priceKopecks = getBoostPriceKopecks(selection.tier, selection.hours);

    return this.db.transaction(async (tx: any) => {
      const profile = await this.requireProfile(userId, tx, true);
      if (profile.verificationStatus !== 'verified' || !profile.isPublished) {
        throw new BadRequestException('Продвижение доступно только для верифицированной и опубликованной анкеты');
      }
      const slots = await this.getFuturePlacementSlots(profile.id, now, tx);
      const coverageEnd = profile.permanentPlacement ? null : computePlacementCoverageEnd(slots, now);
      if (!profile.permanentPlacement && !coverageEnd) {
        throw new BadRequestException('Сначала оплатите размещение анкеты — продвижение доступно только при активном показе');
      }

      // Параллельные одинаковые бусты сгорают впустую, а catalog уже входит в активный home.
      const activeBoosts: ModelBoost[] = await tx
        .select()
        .from(modelBoosts)
        .where(and(
          eq(modelBoosts.modelProfileId, profile.id),
          lte(modelBoosts.startsAt, now),
          gt(modelBoosts.endsAt, now),
        ));
      const sameTierActive = activeBoosts.find((b) => b.tier === selection.tier);
      if (sameTierActive) {
        const until = new Date(sameTierActive.endsAt).toLocaleString('ru-RU', {
          timeZone: 'Europe/Moscow',
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        });
        throw new BadRequestException(`Тариф «${BOOST_TIER_LABELS[selection.tier]}» уже активен до ${until} МСК — дождитесь окончания текущего пакета`);
      }
      if (selection.tier === 'catalog' && activeBoosts.some((b) => b.tier === 'home')) {
        throw new BadRequestException('У вас уже активно продвижение «Главная + частные» — оно включает приоритет в каталоге');
      }

      const desiredEndMs = now.getTime() + selection.hours * HOUR_MS;
      if (coverageEnd && desiredEndMs > coverageEnd.getTime()) {
        throw new BadRequestException(
          'Выбранный пакет длиннее оплаченного периода показа — сначала продлите размещение на весь срок буста',
        );
      }
      const endsAt = new Date(desiredEndMs);
      const clampedToPlacement = false;
      const description = `Продвижение «${BOOST_TIER_LABELS[selection.tier]}» на ${selection.hours} ч — ${priceKopecks / 100} ₽`;

      await this.walletService.debit({
        tx,
        userId,
        amountKopecks: priceKopecks,
        type: 'boost_charge',
        idempotencyKey: `boost:${profile.id}:${randomUUID()}`,
        description,
      });

      const [boost] = await tx
        .insert(modelBoosts)
        .values({
          modelProfileId: profile.id,
          userId,
          tier: selection.tier,
          durationHours: selection.hours,
          startsAt: now,
          endsAt,
          priceKopecks,
        })
        .returning();

      return {
        boost,
        clampedToPlacement,
        overview: await this.getOverview(userId, tx),
      };
    });
  }

  /** Активные бусты для списка анкет каталога одним запросом (без N+1): 'home' приоритетнее 'catalog'. */
  async getActiveTiers(modelIds: string[], now: Date = new Date()): Promise<Record<string, BoostTier>> {
    if (modelIds.length === 0) return {};
    const rows: Array<{ modelProfileId: string; tier: BoostTier }> = await this.db
      .select({ modelProfileId: modelBoosts.modelProfileId, tier: modelBoosts.tier })
      .from(modelBoosts)
      .where(and(
        inArray(modelBoosts.modelProfileId, modelIds),
        lte(modelBoosts.startsAt, now),
        gt(modelBoosts.endsAt, now),
      ));
    return rows.reduce<Record<string, BoostTier>>((acc, row) => {
      if (row.tier === 'home' || !acc[row.modelProfileId]) acc[row.modelProfileId] = row.tier;
      return acc;
    }, {});
  }
}
