import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

/** Guest support has its own identity and never grants access to profile chats. */
export const supportThreads = pgTable('support_threads', {
  id: uuid('id').defaultRandom().primaryKey(),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  visitorName: varchar('visitor_name', { length: 80 }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  token: uniqueIndex('support_threads_token_hash_uq').on(t.tokenHash),
  expiry: index('support_threads_expiry_idx').on(t.expiresAt),
  activity: index('support_threads_activity_idx').on(t.updatedAt, t.id),
}));

export const supportMessages = pgTable('support_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  threadId: uuid('thread_id').notNull().references(() => supportThreads.id, { onDelete: 'cascade' }),
  sender: varchar('sender', { length: 16 }).notNull(),
  content: text('content').notNull(),
  clientMessageId: uuid('client_message_id'),
  deliveryStatus: varchar('delivery_status', { length: 16 }).default('pending').notNull(),
  telegramBotId: varchar('telegram_bot_id', { length: 32 }),
  telegramChatId: varchar('telegram_chat_id', { length: 32 }),
  telegramMessageId: integer('telegram_message_id'),
  telegramUpdateId: varchar('telegram_update_id', { length: 32 }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  operatorReadAt: timestamp('operator_read_at', { withTimezone: true }),
}, (t) => ({
  thread: index('support_messages_thread_created_idx').on(t.threadId, t.createdAt),
  unread: index('support_messages_unread_idx').on(t.threadId, t.id).where(sql`${t.sender} = 'visitor' AND ${t.operatorReadAt} IS NULL`),
  client: uniqueIndex('support_messages_client_uq').on(t.threadId, t.clientMessageId),
  update: uniqueIndex('support_messages_telegram_update_uq').on(t.telegramBotId, t.telegramUpdateId),
  notification: uniqueIndex('support_messages_notification_idx').on(t.telegramBotId, t.telegramChatId, t.telegramMessageId),
  senderCheck: check('support_messages_sender_check', sql`${t.sender} IN ('visitor', 'operator')`),
  contentCheck: check('support_messages_content_check', sql`char_length(${t.content}) BETWEEN 1 AND 2000`),
  deliveryCheck: check('support_messages_delivery_check', sql`${t.deliveryStatus} IN ('pending', 'sending', 'sent', 'failed', 'unknown', 'none')`),
}));

/** Exactly one operator; a hashed, expiring admin-issued link authorizes binding. */
export const supportOperator = pgTable('support_operator', {
  id: integer('id').primaryKey(),
  expectedUsername: varchar('expected_username', { length: 64 }).notNull(),
  telegramUserId: varchar('telegram_user_id', { length: 32 }),
  boundAt: timestamp('bound_at', { withTimezone: true }),
  linkTokenHash: varchar('link_token_hash', { length: 64 }),
  linkExpiresAt: timestamp('link_expires_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({ singleton: check('support_operator_singleton_check', sql`${t.id} = 1`) }));

export type SupportThread = typeof supportThreads.$inferSelect;
export type SupportMessage = typeof supportMessages.$inferSelect;
export type SupportOperator = typeof supportOperator.$inferSelect;
