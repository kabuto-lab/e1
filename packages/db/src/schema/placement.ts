/**
 * Оплаченные окна показа анкеты в каталоге (E2).
 * Модель заранее выбирает календарные сутки (00:00–24:00 MSK) или часы и оплачивает их с баланса.
 * Анкета видна в каталоге, пока существует слот с starts_at <= now() < ends_at:
 * когда оплаченное окно заканчивается, анкета автоматически скрывается без ухода баланса в минус.
 */

import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users';
import { modelProfiles } from './model-profiles';

export type PlacementSlotKind = 'day' | 'hour';

export const modelPlacementSlots = pgTable(
  'model_placement_slots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    modelProfileId: uuid('model_profile_id')
      .notNull()
      .references(() => modelProfiles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 10 }).$type<PlacementSlotKind>().notNull(),
    /** Начало окна (UTC; для суток — 00:00 Europe/Moscow). */
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    /** Конец окна (не включительно). */
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    /** Фактически списанная цена слота в копейках (с учётом Премиум ×2). */
    priceKopecks: integer('price_kopecks').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    profileStartUniq: uniqueIndex('model_placement_slots_profile_start_uniq').on(t.modelProfileId, t.startsAt),
    activeLookupIdx: index('model_placement_slots_active_lookup_idx').on(t.modelProfileId, t.endsAt),
    userCreatedIdx: index('model_placement_slots_user_created_idx').on(t.userId, t.createdAt),
    positivePrice: check('model_placement_slots_positive_price', sql`${t.priceKopecks} >= 0`),
    kindCheck: check('model_placement_slots_kind_check', sql`${t.kind} IN ('day', 'hour')`),
    intervalCheck: check('model_placement_slots_interval_check', sql`${t.endsAt} > ${t.startsAt}`),
  }),
);

export type ModelPlacementSlot = typeof modelPlacementSlots.$inferSelect;
export type NewModelPlacementSlot = typeof modelPlacementSlots.$inferInsert;
