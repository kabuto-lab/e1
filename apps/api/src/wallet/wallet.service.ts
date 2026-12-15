import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  modelProfiles,
  walletAccounts,
  walletTopups,
  walletTransactions,
  type WalletTopup,
  type WalletTransaction,
} from '@escort/db';
import { createTbankToken, verifyTbankToken } from './tbank-token';
import { findTopupPreset, isWalletSimulationEnabled, WALLET_TOPUP_BONUSES } from './wallet.constants';

export interface TbankNotification {
  TerminalKey?: string;
  OrderId?: string;
  Success?: boolean;
  Status?: string;
  PaymentId?: number | string;
  ErrorCode?: string;
  Amount?: number;
  Token?: string;
  [key: string]: unknown;
}

const FAILED_TBANK_STATUSES = new Set(['REJECTED', 'CANCELED', 'DEADLINE_EXPIRED']);
const REFUND_TBANK_STATUSES = new Set(['REFUNDED', 'PARTIAL_REFUNDED']);

export function formatRubles(kopecks: number): string {
  return Math.round(kopecks / 100).toLocaleString('ru-RU');
}

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);

  constructor(
    @Inject('DRIZZLE') private readonly db: any,
    private readonly config: ConfigService,
  ) {}

  isSimulationEnabled(): boolean {
    return isWalletSimulationEnabled(this.config.get<string>('NODE_ENV'), this.config.get<string>('WALLET_SIMULATION_ENABLED'));
  }

  async getWallet(userId: string): Promise<{
    balanceKopecks: number;
    hourBalance: number;
    bonusGrid: typeof WALLET_TOPUP_BONUSES;
    simulationEnabled: boolean;
    recentTopups: WalletTopup[];
    transactions: WalletTransaction[];
  }> {
    const [account] = await this.db.select().from(walletAccounts).where(eq(walletAccounts.userId, userId));
    const recentTopups = await this.db
      .select()
      .from(walletTopups)
      .where(eq(walletTopups.userId, userId))
      .orderBy(desc(walletTopups.createdAt))
      .limit(5);
    const transactions = await this.db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.userId, userId))
      .orderBy(desc(walletTransactions.createdAt))
      .limit(50);

    return {
      balanceKopecks: account?.balanceKopecks ?? 0,
      hourBalance: account?.hourBalance ?? 0,
      bonusGrid: WALLET_TOPUP_BONUSES,
      simulationEnabled: this.isSimulationEnabled(),
      recentTopups,
      transactions,
    };
  }

  async createTopup(userId: string, amountKopecks: number): Promise<{
    topupId: string;
    paymentUrl?: string;
    simulationAvailable: boolean;
  }> {
    const preset = findTopupPreset(amountKopecks);
    if (!preset) throw new BadRequestException('Выберите сумму пополнения из предложенных вариантов');

    const orderId = `mm_${randomUUID().replace(/-/g, '')}`;
    const [topup] = await this.db
      .insert(walletTopups)
      .values({
        userId,
        orderId,
        amountKopecks: preset.amountKopecks,
        bonusKopecks: preset.bonusKopecks,
        status: 'pending',
      })
      .returning();

    const terminalKey = this.config.get<string>('TBANK_TERMINAL_KEY');
    const password = this.config.get<string>('TBANK_PASSWORD');

    if (!terminalKey || !password) {
      if (this.isSimulationEnabled()) {
        return { topupId: topup.id, simulationAvailable: true };
      }
      await this.db.update(walletTopups).set({ status: 'failed', updatedAt: new Date() }).where(eq(walletTopups.id, topup.id));
      throw new ServiceUnavailableException('Оплата через T-Bank пока не настроена');
    }

    const apiBase = (this.config.get<string>('TBANK_API_BASE_URL') || 'https://securepay.tbank.ru/v2').replace(/\/+$/, '');
    const frontendUrl = (this.config.get<string>('FRONTEND_URL') || 'http://localhost:3001').replace(/\/+$/, '');
    const notificationUrl = this.config.get<string>('TBANK_NOTIFICATION_URL');

    const payload: Record<string, string | number> = {
      TerminalKey: terminalKey,
      Amount: preset.amountKopecks,
      OrderId: orderId,
      Description: `Пополнение баланса My Muse на ${formatRubles(preset.amountKopecks)} ₽`,
      SuccessURL: `${frontendUrl}/model/wallet?payment=success`,
      FailURL: `${frontendUrl}/model/wallet?payment=fail`,
    };
    if (notificationUrl) payload.NotificationURL = notificationUrl;
    const token = createTbankToken(payload, password);

    try {
      const response = await fetch(`${apiBase}/Init`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, Token: token }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = (await response.json().catch(() => ({}))) as {
        Success?: boolean;
        PaymentURL?: string;
        PaymentId?: number | string;
        Message?: string;
        Details?: string;
      };

      if (!response.ok || !data.Success || !data.PaymentURL) {
        this.logger.error(`T-Bank Init failed for order ${orderId}: ${data.Message ?? response.status} ${data.Details ?? ''}`);
        await this.db.update(walletTopups).set({ status: 'failed', updatedAt: new Date() }).where(eq(walletTopups.id, topup.id));
        throw new ServiceUnavailableException(data.Message || 'Не удалось создать платёж T-Bank');
      }

      await this.db
        .update(walletTopups)
        .set({
          paymentUrl: data.PaymentURL,
          tbankPaymentId: data.PaymentId != null ? String(data.PaymentId) : null,
          updatedAt: new Date(),
        })
        .where(eq(walletTopups.id, topup.id));

      return { topupId: topup.id, paymentUrl: data.PaymentURL, simulationAvailable: false };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error(`T-Bank Init network error for order ${orderId}: ${(error as Error).message}`);
      await this.db.update(walletTopups).set({ status: 'failed', updatedAt: new Date() }).where(eq(walletTopups.id, topup.id));
      throw new ServiceUnavailableException('T-Bank временно недоступен, попробуйте позже');
    }
  }

  /** Публичный webhook T-Bank: проверяет подпись, сумму и зачисляет средства ровно один раз. */
  async handleTbankNotification(body: TbankNotification): Promise<'OK'> {
    const password = this.config.get<string>('TBANK_PASSWORD');
    if (!password) throw new ServiceUnavailableException('T-Bank не настроен');
    if (!verifyTbankToken(body, password)) {
      this.logger.warn(`Rejected T-Bank notification with invalid token for order ${body.OrderId}`);
      throw new ForbiddenException('Invalid notification signature');
    }

    const orderId = typeof body.OrderId === 'string' ? body.OrderId : '';
    const [topup] = await this.db.select().from(walletTopups).where(eq(walletTopups.orderId, orderId));
    if (!topup) throw new NotFoundException('Заявка на пополнение не найдена');

    if (body.Amount != null && Number(body.Amount) !== topup.amountKopecks) {
      this.logger.warn(`T-Bank amount mismatch for ${orderId}: got ${body.Amount}, expected ${topup.amountKopecks}`);
      throw new BadRequestException('Сумма уведомления не совпадает с заявкой');
    }

    const paymentId = body.PaymentId != null ? String(body.PaymentId) : '';
    if (body.Success === true && body.Status === 'CONFIRMED') {
      await this.confirmTopup(topup.id, paymentId);
    } else if (body.Status && REFUND_TBANK_STATUSES.has(body.Status)) {
      if (topup.status === 'pending') {
        await this.db
          .update(walletTopups)
          .set({ status: 'failed', tbankPaymentId: paymentId || topup.tbankPaymentId, updatedAt: new Date() })
          .where(eq(walletTopups.id, topup.id));
      } else if (topup.status === 'succeeded') {
        await this.reverseConfirmedTopup(topup.id, paymentId);
      }
    } else if (body.Status && FAILED_TBANK_STATUSES.has(body.Status) && topup.status === 'pending') {
      await this.db
        .update(walletTopups)
        .set({ status: 'failed', tbankPaymentId: paymentId || topup.tbankPaymentId, updatedAt: new Date() })
        .where(eq(walletTopups.id, topup.id));
    }

    return 'OK';
  }

  async simulateTopup(userId: string, topupId: string) {
    if (!this.isSimulationEnabled()) throw new NotFoundException();
    const [topup] = await this.db.select().from(walletTopups).where(eq(walletTopups.id, topupId));
    if (!topup || topup.userId !== userId) throw new NotFoundException('Заявка не найдена');
    await this.confirmTopup(topup.id, `dev_${randomUUID()}`);
    return this.getWallet(userId);
  }

  /**
   * Атомарное списание с баланса внутри транзакции вызывающего сервиса.
   * Условие balance_kopecks >= amount гарантирует отсутствие минуса даже при параллельных списаниях.
   */
  async debit(params: {
    tx: any;
    userId: string;
    amountKopecks: number;
    type: 'placement_charge' | 'hour_package_purchase' | 'boost_charge';
    idempotencyKey: string;
    description: string;
    /** Если за рублёвую операцию начисляются часы банка (пакет 24 ч) — пишем hour_delta в журнал. */
    hourDelta?: number;
  }): Promise<{ balanceAfterKopecks: number }> {
    const { tx, userId, amountKopecks, type, idempotencyKey, description, hourDelta = 0 } = params;
    if (!Number.isInteger(amountKopecks) || amountKopecks <= 0) {
      throw new BadRequestException('Сумма списания должна быть положительной');
    }
    await tx.insert(walletAccounts).values({ userId, balanceKopecks: 0 }).onConflictDoNothing();
    const [account] = await tx
      .update(walletAccounts)
      .set({
        balanceKopecks: sql`${walletAccounts.balanceKopecks} - ${amountKopecks}`,
        hourBalance: sql`${walletAccounts.hourBalance} + ${hourDelta}`,
        updatedAt: new Date(),
      })
      .where(and(
        eq(walletAccounts.userId, userId),
        sql`${walletAccounts.balanceKopecks} >= ${amountKopecks}`,
        sql`${walletAccounts.hourBalance} + ${hourDelta} >= 0`,
      ))
      .returning();

    if (!account) {
      throw new HttpException('Недостаточно средств на балансе. Пополните баланс, чтобы оплатить размещение.', HttpStatus.PAYMENT_REQUIRED);
    }

    await tx.insert(walletTransactions).values({
      userId,
      type,
      amountKopecks: -amountKopecks,
      balanceAfterKopecks: account.balanceKopecks,
      hourDelta,
      idempotencyKey,
      description,
    });

    return { balanceAfterKopecks: account.balanceKopecks };
  }

  /**
   * Покупка пакета банка часов (24 часа за 500 ₽) с рублёвого баланса модели.
   * Часы не сгорают и распределяются по любым будущим датам в разделе «Размещение».
   */
  async purchaseHourPackage(userId: string, packageHours: number, packagePriceKopecks: number): Promise<void> {
    if (!Number.isInteger(packageHours) || packageHours <= 0 || !Number.isInteger(packagePriceKopecks) || packagePriceKopecks <= 0) {
      throw new BadRequestException('Некорректные параметры пакета часов');
    }
    await this.db.transaction(async (tx: any) => {
      const [existingProfile] = await tx.select({ id: modelProfiles.id }).from(modelProfiles).where(eq(modelProfiles.userId, userId)).limit(1);
      if (!existingProfile) throw new NotFoundException('Анкета модели не найдена');
      await this.debit({
        tx,
        userId,
        amountKopecks: packagePriceKopecks,
        type: 'hour_package_purchase',
        idempotencyKey: `hour-package:${userId}:${randomUUID()}`,
        description: `Покупка пакета ${packageHours} часов размещения за ${formatRubles(packagePriceKopecks)} ₽`,
        hourDelta: packageHours,
      });
    });
  }

  /**
   * Атомарное списание часов из банка на почасовое размещение.
   * Рублёвый баланс не двигается (amountKopecks = 0), в журнал пишется отрицательный hour_delta.
   */
  async debitHours(params: {
    tx: any;
    userId: string;
    hours: number;
    idempotencyKey: string;
    description: string;
  }): Promise<{ hourBalanceAfter: number }> {
    const { tx, userId, hours, idempotencyKey, description } = params;
    if (!Number.isInteger(hours) || hours <= 0) {
      throw new BadRequestException('Количество списываемых часов должно быть положительным целым');
    }
    await tx.insert(walletAccounts).values({ userId, balanceKopecks: 0 }).onConflictDoNothing();
    const [account] = await tx
      .update(walletAccounts)
      .set({ hourBalance: sql`${walletAccounts.hourBalance} - ${hours}`, updatedAt: new Date() })
      .where(and(eq(walletAccounts.userId, userId), sql`${walletAccounts.hourBalance} >= ${hours}`))
      .returning();

    if (!account) {
      throw new HttpException('Недостаточно часов в банке. Купите пакет 24 часа за 500 ₽, чтобы разместить анкету по часам.', HttpStatus.PAYMENT_REQUIRED);
    }

    await tx.insert(walletTransactions).values({
      userId,
      type: 'hour_allocation',
      amountKopecks: 0,
      balanceAfterKopecks: account.balanceKopecks,
      hourDelta: -hours,
      idempotencyKey,
      description,
    });

    return { hourBalanceAfter: account.hourBalance };
  }

  /** Идемпотентное зачисление: блокирует строку заявки, обновляет баланс и пишет topup + bonus в журнал. */
  private async confirmTopup(topupId: string, paymentId: string): Promise<void> {
    await this.db.transaction(async (tx: any) => {
      const [topup] = await tx.select().from(walletTopups).where(eq(walletTopups.id, topupId)).for('update');
      if (!topup) throw new NotFoundException('Заявка не найдена');
      if (topup.status === 'succeeded') return;
      if (topup.status !== 'pending') throw new BadRequestException('Заявка уже отменена');

      const total = topup.amountKopecks + topup.bonusKopecks;
      await tx.insert(walletAccounts).values({ userId: topup.userId, balanceKopecks: 0 }).onConflictDoNothing();
      const [account] = await tx
        .update(walletAccounts)
        .set({ balanceKopecks: sql`${walletAccounts.balanceKopecks} + ${total}`, updatedAt: new Date() })
        .where(eq(walletAccounts.userId, topup.userId))
        .returning();

      await tx.insert(walletTransactions).values({
        userId: topup.userId,
        type: 'topup',
        amountKopecks: topup.amountKopecks,
        balanceAfterKopecks: account.balanceKopecks - topup.bonusKopecks,
        topupId: topup.id,
        idempotencyKey: `topup:${topup.id}`,
        description: `Пополнение баланса на ${formatRubles(topup.amountKopecks)} ₽`,
      });

      if (topup.bonusKopecks > 0) {
        await tx.insert(walletTransactions).values({
          userId: topup.userId,
          type: 'bonus',
          amountKopecks: topup.bonusKopecks,
          balanceAfterKopecks: account.balanceKopecks,
          topupId: topup.id,
          idempotencyKey: `bonus:${topup.id}`,
          description: `Бонус за пополнение +${formatRubles(topup.bonusKopecks)} ₽`,
        });
      }

      await tx
        .update(walletTopups)
        .set({
          status: 'succeeded',
          tbankPaymentId: paymentId || topup.tbankPaymentId,
          confirmedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(walletTopups.id, topup.id));
    });
  }

  /**
   * Идемпотентный возврат уже зачисленного пополнения (REFUNDED в T-Bank):
   * списывает сумму + бонус (не ниже нуля, если часть уже потрачена) и закрывает заявку.
   */
  private async reverseConfirmedTopup(topupId: string, paymentId: string): Promise<void> {
    await this.db.transaction(async (tx: any) => {
      const [topup] = await tx.select().from(walletTopups).where(eq(walletTopups.id, topupId)).for('update');
      if (!topup || topup.status !== 'succeeded') return;

      const [account] = await tx.select().from(walletAccounts).where(eq(walletAccounts.userId, topup.userId)).for('update');
      const total = topup.amountKopecks + topup.bonusKopecks;
      const current = account?.balanceKopecks ?? 0;
      const reversal = Math.min(current, total);
      const balanceAfter = current - reversal;

      if (account) {
        await tx
          .update(walletAccounts)
          .set({ balanceKopecks: balanceAfter, updatedAt: new Date() })
          .where(eq(walletAccounts.userId, topup.userId));
      }
      await tx.insert(walletTransactions).values({
        userId: topup.userId,
        type: 'adjustment',
        amountKopecks: -reversal,
        balanceAfterKopecks: balanceAfter,
        topupId: topup.id,
        idempotencyKey: `refund:${topup.id}`,
        description:
          `Возврат пополнения ${formatRubles(topup.amountKopecks)} ₽` +
          (topup.bonusKopecks > 0 ? ` и бонуса ${formatRubles(topup.bonusKopecks)} ₽` : '') +
          (reversal < total ? ` (списано ${formatRubles(reversal)} ₽ — часть уже использована)` : ''),
      });
      await tx
        .update(walletTopups)
        .set({ status: 'refunded', tbankPaymentId: paymentId || topup.tbankPaymentId, updatedAt: new Date() })
        .where(eq(walletTopups.id, topup.id));
      this.logger.warn(`Reversed succeeded topup ${topup.orderId}: -${reversal} kopecks (expected ${total})`);
    });
  }
}
