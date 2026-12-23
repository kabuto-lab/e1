import { pgTable, uuid, varchar, text, boolean, timestamp, uniqueIndex, index, jsonb } from 'drizzle-orm/pg-core';
import { users } from './users';

/**
 * Блок статьи (упорядоченный массив в articles.blocks):
 * абзац / подзаголовок / цитата — текст; фотография — url + alt + подпись.
 * Старые статьи без blocks рендерятся из content (пlain text).
 */
export type ArticleBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'quote'; text: string }
  | { type: 'image'; imageUrl: string; alt?: string; caption?: string };

/**
 * Статьи сайта (раздел «Статьи» в подвале): карточка — обложка, заголовок и подзаголовок;
 * страница статьи — обложка, заголовок и блоки (либо текст content для старых статей).
 * Управляются из админки (/dashboard/articles).
 */
export const articles = pgTable(
  'articles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: varchar('slug', { length: 255 }).notNull(),
    title: varchar('title', { length: 255 }).notNull(),
    subtitle: text('subtitle'),
    content: text('content').notNull(),
    blocks: jsonb('blocks').$type<ArticleBlock[]>(),
    imageUrl: text('image_url'),
    isPublished: boolean('is_published').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    slugUniq: uniqueIndex('articles_slug_uniq').on(t.slug),
    publishedIdx: index('articles_published_idx').on(t.isPublished, t.publishedAt),
  }),
);

export type Article = typeof articles.$inferSelect;
export type NewArticle = typeof articles.$inferInsert;
