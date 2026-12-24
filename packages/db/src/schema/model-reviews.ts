import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { modelProfiles } from './model-profiles';
import { users } from './users';

export type ModelReviewStatus = 'pending' | 'approved' | 'rejected';

/**
 * Текстовые отзывы на анкету модели.
 * Принимаются без авторизации со статусом pending; на публичной странице
 * показываются только одобренные модератором (approved).
 */
export const modelReviews = pgTable(
  'model_reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    modelId: uuid('model_id')
      .notNull()
      .references(() => modelProfiles.id, { onDelete: 'cascade' }),
    authorName: varchar('author_name', { length: 60 }).notNull().default('Аноним'),
    text: text('text').notNull(),
    /** Оценка 1–5; NULL только у отзывов, оставленных до введения рейтинга. */
    rating: integer('rating'),
    status: varchar('status', { length: 20 }).$type<ModelReviewStatus>().notNull().default('pending'),
    moderationReason: varchar('moderation_reason', { length: 500 }),
    moderatedBy: uuid('moderated_by').references(() => users.id, { onDelete: 'set null' }),
    moderatedAt: timestamp('moderated_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    modelStatusIdx: index('model_reviews_model_status_idx').on(t.modelId, t.status, t.createdAt),
    statusIdx: index('model_reviews_status_idx').on(t.status),
    statusCheck: check('model_reviews_status_check', sql`${t.status} IN ('pending', 'approved', 'rejected')`),
    ratingCheck: check('model_reviews_rating_check', sql`${t.rating} IS NULL OR (${t.rating} >= 1 AND ${t.rating} <= 5)`),
  }),
);

export const modelReviewsRelations = relations(modelReviews, ({ one }) => ({
  model: one(modelProfiles, {
    fields: [modelReviews.modelId],
    references: [modelProfiles.id],
  }),
}));

export type ModelReview = typeof modelReviews.$inferSelect;
export type NewModelReview = typeof modelReviews.$inferInsert;
