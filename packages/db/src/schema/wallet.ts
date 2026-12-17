/**
 * Баланс модели и журнал операций (E1).
 * Все суммы хранятся в копейках (integer) — как в API T-Bank, без потерь точности.
 */

import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users';

export type WalletTopupKind = 'topup' | 'placement_package';
export type WalletTopupStatus = 'pending' | 'succeeded' | 'failed' | 'refunded' | 'refund_pending';
export type WalletTransactionType =
  | 'topup'
  | 'bonus'
  | 'placement_charge'
  | 'placement_package_charge'
  | 'hour_package_purchase'
  | 'hour_allocation'
  | 'boost_charge'
  | 'adjustment';

/** Текущий баланс пользователя (модели): рубли в копейках + банк часов размещения. Списания не уходят в минус (CHECK >= 0). */
export const walletAccounts = pgTable(
  'wallet_accounts',
  {
    userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    balanceKopecks: integer('balance_kopecks').notNull().default(0),
    /** Банк часов размещения (1 час показа = 1 час банка; для Премиум ×2 = 2 часа банка). */
    hourBalance: integer('hour_balance').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => ({
    nonNegativeBalance: check('wallet_accounts_balance_non_negative', sql`${t.balanceKopecks} >= 0`),
    nonNegativeHourBalance: check('wallet_accounts_hour_balance_non_negative', sql`${t.hourBalance} >= 0`),
  }),
);

/** Заявки на пополнение через T-Bank (одностадийный платёж). */
export const walletTopups = pgTable(
  'wallet_topups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    /** Уникальный OrderId, передаваемый в T-Bank Init и webhook. */
    orderId: varchar('order_id', { length: 64 }).notNull(),
    /** 'topup' — пополнение рублёвого баланса; 'placement_package' — прямая оплата пакета дней размещения (3/7/30 дней). */
    kind: varchar('kind', { length: 20 }).$type<WalletTopupKind>().notNull().default('topup'),
    amountKopecks: integer('amount_kopecks').notNull(),
    bonusKopecks: integer('bonus_kopecks').notNull().default(0),
    /** Для placement_package: { packageDays: 3 | 7 | 30, dates: string[], conflictDates?: string[] }. */
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    status: varchar('status', { length: 20 }).$type<WalletTopupStatus>().notNull().default('pending'),
    tbankPaymentId: varchar('tbank_payment_id', { length: 64 }),
    paymentUrl: text('payment_url'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    confirmedAt: timestamp('confirmed_at'),
  },
  (t) => ({
    orderUniq: uniqueIndex('wallet_topups_order_uniq').on(t.orderId),
    tbankPaymentUniq: uniqueIndex('wallet_topups_tbank_payment_uniq').on(t.tbankPaymentId),
    userIdx: index('wallet_topups_user_created_idx').on(t.userId, t.createdAt),
    positiveAmount: check('wallet_topups_positive_amount', sql`${t.amountKopecks} > 0 AND ${t.bonusKopecks} >= 0`),
  }),
);

/** Append-only журнал движений баланса. Идемпотентность — по idempotencyKey. */
export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    type: varchar('type', { length: 30 }).$type<WalletTransactionType>().notNull(),
    /** Со знаком: +пополнение/бонус, −списание за размещение/буст. */
    amountKopecks: integer('amount_kopecks').notNull(),
    balanceAfterKopecks: integer('balance_after_kopecks').notNull(),
    /** Изменение банка часов: +24 при покупке пакета, −N при списании на часы размещения. */
    hourDelta: integer('hour_delta').notNull().default(0),
    topupId: uuid('topup_id').references(() => walletTopups.id, { onDelete: 'set null' }),
    idempotencyKey: varchar('idempotency_key', { length: 100 }).notNull(),
    description: varchar('description', { length: 255 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => ({
    idempotencyUniq: uniqueIndex('wallet_transactions_idempotency_uniq').on(t.idempotencyKey),
    userCreatedIdx: index('wallet_transactions_user_created_idx').on(t.userId, t.createdAt),
  }),
);

export type WalletAccount = typeof walletAccounts.$inferSelect;
export type WalletTopup = typeof walletTopups.$inferSelect;
export type WalletTransaction = typeof walletTransactions.$inferSelect;
