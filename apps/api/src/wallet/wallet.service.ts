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

const FAILED_TBANK_STATUSES = new Set(['REJECTED', 'CANCELED', 'REVERSED', 'DEADLINE_EXPIRED']);
const REFUND_TBANK_STATUSES = new Set(['REFUNDED', 'PARTIAL_REFUNDED']);

function tbankPaymentId(value: unknown): string {
  if (typeof value === 'number' && (!Number.isSafeInteger(value) || value <= 0)) return '';
  const id = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return /^[1-9]\d{0,63}$/.test(id) ? id : '';
}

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
    refundReviewPending: boolean;
    recentTopups: WalletTopup[];
    transactions: WalletTransaction[];
  }> {
    const [account] = await this.db.select().from(walletAccounts).where(eq(walletAccounts.userId, userId));
    const recentTopups = await this.db
      .select()
      .from(walletTopups)
      .where(and(eq(walletTopups.userId, userId), eq(walletTopups.kind, 'topup')))
      .orderBy(desc(walletTopups.createdAt))
      .limit(5);
    const transactions = await this.db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.userId, userId))
      .orderBy(desc(walletTransactions.createdAt))
      .limit(50);
    const [refundPending] = await this.db.select().from(walletTopups).where(and(
      eq(walletTopups.userId, userId), eq(walletTopups.status, 'refund_pending'), eq(walletTopups.kind, 'topup'),
    )).limit(1);

    return {
      balanceKopecks: account?.balanceKopecks ?? 0,
      hourBalance: account?.hourBalance ?? 0,
      bonusGrid: WALLET_TOPUP_BONUSES,
      simulationEnabled: this.isSimulationEnabled(),
      refundReviewPending: Boolean(refundPending),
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

    const frontendUrl = (this.config.get<string>('FRONTEND_URL') || 'http://localhost:3001').replace(/\/+$/, '');
    return this.initDirectPayment({
      userId,
      kind: 'topup',
      amountKopecks: preset.amountKopecks,
      bonusKopecks: preset.bonusKopecks,
      description: () => `Пополнение баланса My Muse на ${formatRubles(preset.amountKopecks)} ₽`,
      successUrl: (id) => `${frontendUrl}/model/wallet?payment=success&topup=${id}`,
      failUrl: (id) => `${frontendUrl}/model/wallet?payment=fail&topup=${id}`,
    });
  }

  /**
   * Прямая оплата пакета размещения (3/7/30 дней) без зачисления рублёвого баланса.
   * Каждая выданная банком платёжная ссылка остаётся действующей до подтверждённого
   * результата банка. Новая заявка не отменяет предыдущую локально: её поздний
   * CONFIRMED должен выдать размещение либо сохранить конфликт для сверки возврата.
   */
  async createPlacementOrder(params: {
    userId: string;
    amountKopecks: number;
    metadata: Record<string, unknown>;
  }): Promise<{ orderId: string; paymentUrl?: string; simulationAvailable: boolean }> {
    const frontendUrl = (this.config.get<string>('FRONTEND_URL') || 'http://localhost:3001').replace(/\/+$/, '');
    const days = Number(params.metadata.packageDays ?? 0);
    const result = await this.initDirectPayment({
      userId: params.userId,
      kind: 'placement_package',
      amountKopecks: params.amountKopecks,
      bonusKopecks: 0,
      metadata: params.metadata,
      description: () => `Размещение анкеты My Muse на ${days} дн.`,
      successUrl: (id) => `${frontendUrl}/model/placement?payment=success&order=${id}`,
      failUrl: (id) => `${frontendUrl}/model/placement?payment=fail&order=${id}`,
    });
    return { orderId: result.topupId, paymentUrl: result.paymentUrl, simulationAvailable: result.simulationAvailable };
  }

  private placementPackageHandler?: (tx: any, topup: WalletTopup, paymentId: string) => Promise<void>;

  /** Регистрируется PlacementService при старте модуля, чтобы избежать циклической зависимости модулей. */
  registerPlacementPackageHandler(handler: (tx: any, topup: WalletTopup, paymentId: string) => Promise<void>): void {
    this.placementPackageHandler = handler;
  }

  /** The same account → profile lock order as package webhooks, before spending hours. */
  async lockPlacementAccount(tx: any, userId: string): Promise<void> {
    await this.lockAccount(tx, userId);
  }

  private async initDirectPayment(params: {
    userId: string;
    kind: 'topup' | 'placement_package';
    amountKopecks: number;
    bonusKopecks: number;
    metadata?: Record<string, unknown>;
    description: (id: string) => string;
    successUrl: (id: string) => string;
    failUrl: (id: string) => string;
  }): Promise<{ topupId: string; paymentUrl?: string; simulationAvailable: boolean }> {
    const { userId, kind, amountKopecks, bonusKopecks, metadata } = params;
    const orderId = `mm_${randomUUID().replace(/-/g, '')}`;
    const topup = await this.db.transaction(async (tx: any) => {
      await this.lockAccount(tx, userId);
      if (kind === 'topup') await this.assertNoRefundReview(tx, userId);
      const [created] = await tx.insert(walletTopups).values({
        userId,
        orderId,
        kind,
        amountKopecks,
        bonusKopecks,
        metadata: metadata ?? null,
        status: 'pending',
      })
      .returning();
      return created;
    });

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
    const notificationUrl = this.config.get<string>('TBANK_NOTIFICATION_URL');

    const payload: Record<string, string | number> = {
      TerminalKey: terminalKey,
      Amount: amountKopecks,
      OrderId: orderId,
      PayType: 'O',
      Description: params.description(topup.id),
      SuccessURL: params.successUrl(topup.id),
      FailURL: params.failUrl(topup.id),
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
        TerminalKey?: string;
        OrderId?: string;
        Amount?: number;
        Message?: string;
        Details?: string;
      };

      if (!response.ok || data.Success !== true || !data.PaymentURL) {
        this.logger.error(`T-Bank Init failed for order ${orderId}: ${data.Message ?? response.status} ${data.Details ?? ''}`);
        if (response.ok && data.Success === false) await this.markUnboundInitFailed(topup.id);
        throw new ServiceUnavailableException(data.Message || 'Не удалось создать платёж T-Bank');
      }

      const paymentId = tbankPaymentId(data.PaymentId);
      if (!paymentId || data.TerminalKey !== terminalKey || data.OrderId !== orderId || data.Amount !== amountKopecks) {
        this.logger.error(`T-Bank Init identity mismatch for order ${orderId}; reconciliation required`);
        throw new ServiceUnavailableException('Не удалось проверить платёж T-Bank');
      }
      await this.db.transaction(async (tx: any) => {
        const [current] = await tx.select().from(walletTopups).where(eq(walletTopups.id, topup.id)).for('update');
        // A webhook may arrive before Init returns. Never replace its bound payment or terminal state.
        this.assertPaymentBinding(current, paymentId);
        await tx.update(walletTopups).set({
          paymentUrl: data.PaymentURL,
          tbankPaymentId: paymentId,
          updatedAt: new Date(),
        }).where(eq(walletTopups.id, topup.id));
      });

      return { topupId: topup.id, paymentUrl: data.PaymentURL, simulationAvailable: false };
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      if (error instanceof BadRequestException) throw new ServiceUnavailableException('Не удалось проверить платёж T-Bank');
      this.logger.error(`T-Bank Init network error for order ${orderId}: ${(error as Error).message}`);
      // A timeout is an unknown Init outcome. Keep the order eligible for its eventual signed webhook.
      throw new ServiceUnavailableException('T-Bank временно недоступен, попробуйте позже');
    }
  }

  /** Signed notifications are bound to one terminal/order/payment and serialized with wallet debits. */
  async handleTbankNotification(body: TbankNotification): Promise<'OK'> {
    const password = this.config.get<string>('TBANK_PASSWORD');
    if (!password) throw new ServiceUnavailableException('T-Bank не настроен');
    if (!verifyTbankToken(body, password)) {
      this.logger.warn(`Rejected T-Bank notification with invalid token for order ${body.OrderId}`);
      throw new ForbiddenException('Invalid notification signature');
    }

    const terminalKey = this.config.get<string>('TBANK_TERMINAL_KEY');
    if (!terminalKey) throw new ServiceUnavailableException('T-Bank не настроен');
    if (body.TerminalKey !== terminalKey) throw new ForbiddenException('Invalid notification terminal');

    const orderId = typeof body.OrderId === 'string' ? body.OrderId : '';
    const paymentId = tbankPaymentId(body.PaymentId);
    if (!orderId || !paymentId || typeof body.Status !== 'string' || typeof body.Success !== 'boolean') {
      throw new BadRequestException('Некорректное уведомление T-Bank');
    }
    if (!Number.isSafeInteger(body.Amount) || Number(body.Amount) < 0) {
      throw new BadRequestException('Некорректная сумма уведомления');
    }
    const [topup] = await this.db.select().from(walletTopups).where(eq(walletTopups.orderId, orderId));
    if (!topup) throw new NotFoundException('Заявка на пополнение не найдена');

    const isRefund = REFUND_TBANK_STATUSES.has(body.Status);
    if ((!isRefund && body.Amount !== topup.amountKopecks) || Number(body.Amount) > topup.amountKopecks) {
      this.logger.warn(`T-Bank amount mismatch for ${orderId}: got ${body.Amount}, expected ${topup.amountKopecks}`);
      throw new BadRequestException('Сумма уведомления не совпадает с заявкой');
    }
    if ((isRefund || body.Status === 'CONFIRMED') && body.Success !== true) {
      throw new BadRequestException('Неуспешное уведомление об оплате или возврате');
    }

    const needsReconciliation = await this.db.transaction(async (tx: any) => {
      // Account first, then topup: the same lock order is used by confirmations and ruble debits.
      const account = await this.lockAccount(tx, topup.userId);
      const [current] = await tx.select().from(walletTopups).where(eq(walletTopups.id, topup.id)).for('update');
      this.assertPaymentBinding(current, paymentId);
      if (!current.tbankPaymentId) {
        await tx.update(walletTopups).set({ tbankPaymentId: paymentId, updatedAt: new Date() }).where(eq(walletTopups.id, current.id));
      }

      if (body.Status === 'PARTIAL_REFUNDED' && current.status !== 'refunded') {
        // The public notification/GetState contracts only call Amount "sum in kopecks".
        // They do not establish original vs per-refund vs remaining/cumulative amount.
        // Preserve the signed event durably without guessing a monetary debit, and ask for retries.
        if (current.kind !== 'placement_package') {
          await tx.insert(walletTransactions).values({
            userId: current.userId,
            type: 'adjustment',
            amountKopecks: 0,
            balanceAfterKopecks: account.balanceKopecks,
            topupId: current.id,
            idempotencyKey: `refund-review:${current.id}:${body.Token!.slice(0, 40).toLowerCase()}`,
            description: `Частичный возврат T-Bank требует сверки: PaymentId=${paymentId}, Amount=${body.Amount} коп. (поле банка)`,
          }).onConflictDoNothing();
        }
        await tx.update(walletTopups).set({ status: 'refund_pending', updatedAt: new Date() }).where(eq(walletTopups.id, current.id));
        return current.kind !== 'placement_package';
      }
      if (body.Status === 'REFUNDED') {
        if (current.kind === 'placement_package') {
          if (current.status !== 'refunded') {
            this.logger.warn(`Placement package order ${orderId} refunded in T-Bank — review granted slots manually`);
            await tx.update(walletTopups).set({ status: 'refunded', updatedAt: new Date() }).where(eq(walletTopups.id, current.id));
          }
        } else {
          await this.reverseLockedTopup(tx, current, account);
        }
      } else if (body.Status === 'CONFIRMED' && current.status === 'pending') {
        if (current.kind === 'placement_package') {
          if (!this.placementPackageHandler) throw new ServiceUnavailableException('Обработчик размещения не инициализирован');
          await this.placementPackageHandler(tx, current, paymentId);
        } else {
          await this.creditLockedTopup(tx, current, paymentId);
        }
      } else if (FAILED_TBANK_STATUSES.has(body.Status!) && current.status === 'pending') {
        await tx.update(walletTopups).set({ status: 'failed', updatedAt: new Date() }).where(eq(walletTopups.id, current.id));
      }
      return false;
    });
    if (needsReconciliation) {
      this.logger.error(`TBANK_REFUND_RECONCILIATION_REQUIRED order=${orderId} payment=${paymentId}; event saved, ruble spending frozen`);
      // Throw after commit: rolling back the transaction would lose the event and the spending freeze.
      throw new ServiceUnavailableException('Частичный возврат сохранён; требуется сверка T-Bank');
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

  /** Dev-эмуляция успешной оплаты пакета размещения (только при WALLET_SIMULATION_ENABLED=true). */
  async simulatePlacementOrder(userId: string, orderId: string): Promise<void> {
    if (!this.isSimulationEnabled()) throw new NotFoundException();
    const [order] = await this.db.select().from(walletTopups).where(eq(walletTopups.id, orderId));
    if (!order || order.userId !== userId || order.kind !== 'placement_package') throw new NotFoundException('Заявка не найдена');
    await this.confirmTopup(order.id, `dev_${randomUUID()}`);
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
    await this.lockAccount(tx, userId);
    await this.assertNoRefundReview(tx, userId);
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
    const [existing] = await this.db.select().from(walletTopups).where(eq(walletTopups.id, topupId));
    if (!existing) throw new NotFoundException('Заявка не найдена');
    await this.db.transaction(async (tx: any) => {
      await this.lockAccount(tx, existing.userId);
      const [topup] = await tx.select().from(walletTopups).where(eq(walletTopups.id, topupId)).for('update');
      if (!topup) throw new NotFoundException('Заявка не найдена');
      if (topup.status === 'succeeded') return;
      if (topup.status !== 'pending') throw new BadRequestException('Заявка уже отменена');
      if (topup.kind === 'placement_package') {
        if (!this.placementPackageHandler) throw new ServiceUnavailableException('Обработчик размещения не инициализирован');
        await this.placementPackageHandler(tx, topup, paymentId);
      } else {
        await this.creditLockedTopup(tx, topup, paymentId);
      }
    });
  }

  private async lockAccount(tx: any, userId: string): Promise<{ balanceKopecks: number }> {
    await tx.insert(walletAccounts).values({ userId, balanceKopecks: 0 }).onConflictDoNothing();
    const [account] = await tx.select().from(walletAccounts).where(eq(walletAccounts.userId, userId)).for('update');
    return account;
  }

  private async assertNoRefundReview(tx: any, userId: string): Promise<void> {
    const [refundPending] = await tx.select().from(walletTopups).where(and(
      eq(walletTopups.userId, userId), eq(walletTopups.status, 'refund_pending'), eq(walletTopups.kind, 'topup'),
    )).limit(1);
    if (refundPending) {
      throw new HttpException('Пополнение и расходование баланса приостановлены до сверки возврата T-Bank.', HttpStatus.CONFLICT);
    }
  }

  private assertPaymentBinding(topup: WalletTopup | undefined, paymentId: string): asserts topup is WalletTopup {
    if (!topup) throw new NotFoundException('Заявка не найдена');
    if (topup.tbankPaymentId && topup.tbankPaymentId !== paymentId) {
      this.logger.error(`T-Bank payment identity mismatch for order ${topup.orderId}`);
      throw new BadRequestException('Платёж уведомления не совпадает с заявкой');
    }
  }

  private async markUnboundInitFailed(topupId: string): Promise<void> {
    await this.db.transaction(async (tx: any) => {
      const [topup] = await tx.select().from(walletTopups).where(eq(walletTopups.id, topupId)).for('update');
      if (topup?.status === 'pending' && !topup.tbankPaymentId) {
        await tx.update(walletTopups).set({ status: 'failed', updatedAt: new Date() }).where(eq(walletTopups.id, topupId));
      }
    });
  }

  /** Caller holds the wallet account and topup row locks. */
  private async creditLockedTopup(tx: any, topup: WalletTopup, paymentId: string): Promise<void> {
    const total = topup.amountKopecks + topup.bonusKopecks;
    const [account] = await tx.update(walletAccounts)
      .set({ balanceKopecks: sql`${walletAccounts.balanceKopecks} + ${total}`, updatedAt: new Date() })
      .where(eq(walletAccounts.userId, topup.userId)).returning();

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
    await tx.update(walletTopups).set({
      status: 'succeeded', tbankPaymentId: paymentId,
      confirmedAt: new Date(), updatedAt: new Date(),
    }).where(eq(walletTopups.id, topup.id));
  }

  /**
   * Идемпотентный возврат уже зачисленного пополнения (REFUNDED в T-Bank):
   * списывает сумму + бонус (не ниже нуля, если часть уже потрачена) и закрывает заявку.
   */
  private async reverseLockedTopup(tx: any, topup: WalletTopup, account: { balanceKopecks: number }): Promise<void> {
    if (topup.status === 'refunded') return;
    // A refund can arrive before confirmation. Close it without crediting or touching other funds.
    if (topup.status === 'succeeded' || topup.confirmedAt) {
      const total = topup.amountKopecks + topup.bonusKopecks;
      const reversal = Math.min(account.balanceKopecks, total);
      const balanceAfter = account.balanceKopecks - reversal;
      await tx.update(walletAccounts).set({ balanceKopecks: balanceAfter, updatedAt: new Date() })
        .where(eq(walletAccounts.userId, topup.userId));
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
      this.logger.warn(`Reversed succeeded topup ${topup.orderId}: -${reversal} kopecks (expected ${total})`);
    }
    await tx.update(walletTopups).set({ status: 'refunded', updatedAt: new Date() }).where(eq(walletTopups.id, topup.id));
  }
}
