/**
 * Bookings - бронирования с state machine эскроу
 */

import { pgTable, uuid, varchar, decimal, integer, timestamp, text, jsonb, index } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { users } from './users';
import { modelProfiles } from './model-profiles';

/**
 * Снимок выбранной при бронировании позиции справочника (model_programs).
 * Хранится копией в bookings.programs: правки/удаление позиции в справочнике
 * не должны менять уже оформленную бронь (название и цена фиксируются на момент заявки).
 */
export type BookingProgramSnapshot = {
  id: string;
  slug: string;
  name: string;
  russianName: string | null;
  kind: 'program' | 'addon';
  category: string;
  /** decimal как строка (как везде в drizzle); NULL — «обсуждается лично», в сумму не входит. */
  price: string | null;
  priceFrom: boolean;
  priceLabel: string | null;
};

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    
    clientId: uuid('client_id').references(() => users.id, { onDelete: 'restrict' }),

    guestName: varchar('guest_name', { length: 100 }),
    guestPhone: varchar('guest_phone', { length: 30 }),
    guestEmail: varchar('guest_email', { length: 255 }),
    guestMessage: text('guest_message'),
    modelId: uuid('model_id').references(() => modelProfiles.id, { onDelete: 'cascade' }).notNull(),
    managerId: uuid('manager_id').references(() => users.id, { onDelete: 'set null' }),
    
    status: varchar('status', { length: 30 })
      .$type<'draft' | 'time_proposed' | 'pending_payment' | 'escrow_funded' | 'confirmed' | 'in_progress' | 'completed' | 'disputed' | 'declined' | 'cancelled' | 'refunded'>()
      .default('draft'),

    startTime: timestamp('start_time').notNull(),
    durationHours: integer('duration_hours').notNull(),
    locationType: varchar('location_type', { length: 20 }).$type<'incall' | 'outcall' | 'travel' | 'hotel' | 'dacha'>(),
    // locationEncrypted: pgBinary('location_encrypted'), // TODO: добавить позже
    specialRequests: text('special_requests'),

    /** Выбранные клиентом программы/допуслуги — снимки позиций справочника на момент заявки. */
    programs: jsonb('programs').$type<BookingProgramSnapshot[]>(),

    /** Предложенное исполнителем/менеджером время встречи (вместо запрошенного клиентом), статус time_proposed. */
    proposedStartTime: timestamp('proposed_start_time'),
    proposedByUserId: uuid('proposed_by_user_id').references(() => users.id, { onDelete: 'set null' }),

    totalAmount: decimal('total_amount', { precision: 12, scale: 2 }).notNull(),
    platformFee: decimal('platform_fee', { precision: 12, scale: 2 }),
    modelPayout: decimal('model_payout', { precision: 12, scale: 2 }),
    /** Доля менеджера модели (см. model_profiles.managerCommissionRate); NULL — менеджера нет/ставка 0. */
    managerPayout: decimal('manager_payout', { precision: 12, scale: 2 }),
    currency: varchar('currency', { length: 3 }).default('RUB'),

    /** Переиспользуется и для отказа (status=declined): кто и почему. */
    cancellationReason: text('cancellation_reason'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),

    /** Клиент попросил возврат после того, как деньги уже в эскроу (status=escrow_funded) — сам
     *  статус брони НЕ меняется, это только флаг для очереди staff (см. BookingsService.requestRefund).
     *  Обычная отмена (cancel()) для такой брони заблокирована — деньги уже собраны, нужен явный refund. */
    refundRequestedAt: timestamp('refund_requested_at'),
    refundRequestedReason: text('refund_requested_reason'),

    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    confirmedAt: timestamp('confirmed_at'),
    completedAt: timestamp('completed_at'),
    cancelledAt: timestamp('cancelled_at'),
  },
  (table) => ({
    clientIdx: index('booking_client_idx').on(table.clientId),
    modelIdx: index('booking_model_idx').on(table.modelId),
    managerIdx: index('booking_manager_idx').on(table.managerId),
    statusIdx: index('booking_status_idx').on(table.status),
    startTimeIdx: index('booking_start_time_idx').on(table.startTime),
    clientStatusIdx: index('booking_client_status_idx').on(table.clientId, table.status),
    modelStatusIdx: index('booking_model_status_idx').on(table.modelId, table.status),
  })
);

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  client: one(users, {
    fields: [bookings.clientId],
    references: [users.id],
    relationName: 'client_bookings',
  }),
  model: one(modelProfiles, {
    fields: [bookings.modelId],
    references: [modelProfiles.id],
  }),
  manager: one(users, {
    fields: [bookings.managerId],
    references: [users.id],
    relationName: 'manager_bookings',
  }),
  escrow: one(escrowTransactions),
  auditLogs: many(bookingAuditLogs),
}));

// Type exports
export type Booking = typeof bookings.$inferSelect;
export type NewBooking = typeof bookings.$inferInsert;

// Forward imports
import { escrowTransactions } from './escrow';
import { bookingAuditLogs } from './audit';
