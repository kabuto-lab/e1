/**
 * Пакеты продвижения анкеты (E3).
 * Покупаются с баланса только при активном оплаченном размещении (E2).
 * «catalog» — приоритет в выдаче каталога; «home» — приоритет в каталоге + блок на главной.
 * Окно буста обрезается по концу оплаченного окна размещения (ends_at).
 */

import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users';
import { modelProfiles } from './model-profiles';

export type BoostTier = 'catalog' | 'home';
export type BoostDurationHours = 3 | 6 | 12;

export const modelBoosts = pgTable(
  'model_boosts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    modelProfileId: uuid('model_profile_id')
      .notNull()
      .references(() => modelProfiles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tier: varchar('tier', { length: 20 }).$type<BoostTier>().notNull(),
    durationHours: integer('duration_hours').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    priceKopecks: integer('price_kopecks').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    activeLookupIdx: index('model_boosts_active_lookup_idx').on(t.modelProfileId, t.endsAt),
    homeLookupIdx: index('model_boosts_home_lookup_idx').on(t.tier, t.endsAt),
    userCreatedIdx: index('model_boosts_user_created_idx').on(t.userId, t.createdAt),
    tierCheck: check('model_boosts_tier_check', sql`${t.tier} IN ('catalog', 'home')`),
    durationCheck: check('model_boosts_duration_check', sql`${t.durationHours} IN (3, 6, 12)`),
    positivePrice: check('model_boosts_positive_price', sql`${t.priceKopecks} > 0`),
    intervalCheck: check('model_boosts_interval_check', sql`${t.endsAt} > ${t.startsAt}`),
  }),
);

export type ModelBoost = typeof modelBoosts.$inferSelect;
export type NewModelBoost = typeof modelBoosts.$inferInsert;
