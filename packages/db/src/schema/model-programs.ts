import { pgTable, uuid, varchar, decimal, integer, jsonb, boolean, timestamp, index, uniqueIndex, primaryKey, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { modelProfiles } from './model-profiles';

export type ModelProgramKind = 'program' | 'addon';
export type ModelProgramCategory =
  | 'hourly'
  | '90_minutes'
  | '120_minutes'
  | 'vip'
  | 'consumption'
  | 'all_inclusive'
  | 'additional'
  | 'travel';

export type ModelProgramSection = {
  title: string;
  durationMinutes?: number;
  items: string[];
};

/**
 * Справочник программ и собственные позиции моделей.
 * ownerModelId IS NULL — общий шаблон (админка); ownerModelId NOT NULL — собственная позиция
 * модели или её кастомизация шаблона (sourceProgramId), например «Выезд» или «Тёплая встреча».
 */
export const modelPrograms = pgTable(
  'model_programs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: varchar('slug', { length: 100 }).notNull(),
    kind: varchar('kind', { length: 20 }).$type<ModelProgramKind>().notNull().default('program'),
    category: varchar('category', { length: 40 }).$type<ModelProgramCategory>().notNull(),
    ownerModelId: uuid('owner_model_id').references(() => modelProfiles.id, { onDelete: 'cascade' }),
    sourceProgramId: uuid('source_program_id').references((): AnyPgColumn => modelPrograms.id, { onDelete: 'set null' }),
    name: varchar('name', { length: 150 }).notNull(),
    russianName: varchar('russian_name', { length: 150 }),
    description: varchar('description', { length: 2000 }),
    price: decimal('price', { precision: 10, scale: 2 }),
    priceFrom: boolean('price_from').notNull().default(false),
    /** Для нестандартных условий: «Обсуждается лично», «от 2 часов или от 20 000 ₽» и т.п. */
    priceLabel: varchar('price_label', { length: 255 }),
    durationMinutes: integer('duration_minutes'),
    mastersCount: integer('masters_count'),
    sections: jsonb('sections').$type<ModelProgramSection[]>(),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    slugIdx: uniqueIndex('model_programs_slug_unique').on(table.slug),
    activeSortIdx: index('model_programs_active_sort_idx').on(table.isActive, table.sortOrder),
  }),
);

/** Выбранные моделью позиции справочника. */
export const modelProfilePrograms = pgTable(
  'model_profile_programs',
  {
    modelId: uuid('model_id').notNull().references(() => modelProfiles.id, { onDelete: 'cascade' }),
    programId: uuid('program_id').notNull().references(() => modelPrograms.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.modelId, table.programId] }),
    programIdx: index('model_profile_programs_program_idx').on(table.programId),
  }),
);

export type ModelProgram = typeof modelPrograms.$inferSelect;
export type NewModelProgram = typeof modelPrograms.$inferInsert;
export type ModelProfileProgram = typeof modelProfilePrograms.$inferSelect;
export type NewModelProfileProgram = typeof modelProfilePrograms.$inferInsert;
