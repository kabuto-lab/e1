import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { supportMessages, supportOperator, supportThreads, type SupportMessage, type SupportOperator, type SupportThread } from '@escort/db';

@Injectable()
export class SupportChatStore {
  constructor(@Inject('DRIZZLE') private readonly db: any) {}

  async operator(): Promise<SupportOperator | null> {
    const [row] = await this.db.select().from(supportOperator).where(eq(supportOperator.id, 1)).limit(1);
    return row ?? null;
  }

  async thread(tokenHash: string): Promise<SupportThread | null> {
    const [row] = await this.db.select().from(supportThreads)
      .where(and(eq(supportThreads.tokenHash, tokenHash), gt(supportThreads.expiresAt, new Date()))).limit(1);
    return row ?? null;
  }

  async createThread(tokenHash: string, expiresAt: Date): Promise<SupportThread> {
    const [row] = await this.db.insert(supportThreads).values({ tokenHash, expiresAt }).returning();
    return row;
  }

  async extendThread(id: string, expiresAt: Date): Promise<void> {
    await this.db.update(supportThreads).set({ expiresAt, updatedAt: new Date() }).where(eq(supportThreads.id, id));
  }

  async messages(threadId: string): Promise<SupportMessage[]> {
    const rows = await this.db.select().from(supportMessages).where(eq(supportMessages.threadId, threadId))
      .orderBy(desc(supportMessages.createdAt), desc(supportMessages.id)).limit(100);
    return rows.reverse();
  }

  async visitorMessage(threadId: string, clientMessageId: string, content: string): Promise<SupportMessage> {
    const [created] = await this.db.insert(supportMessages).values({ threadId, clientMessageId, content, sender: 'visitor' })
      .onConflictDoNothing({ target: [supportMessages.threadId, supportMessages.clientMessageId] }).returning();
    if (created) return created;
    const [existing] = await this.db.select().from(supportMessages)
      .where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.clientMessageId, clientMessageId))).limit(1);
    return existing;
  }

  /** The claim is committed before the external call. Sending is never reclaimed. */
  async claimDelivery(id: string, botId: string, chatId: string): Promise<boolean> {
    const rows = await this.db.update(supportMessages)
      .set({ deliveryStatus: 'sending', telegramBotId: botId, telegramChatId: chatId })
      .where(and(eq(supportMessages.id, id), eq(supportMessages.deliveryStatus, 'pending'), sql`EXISTS (
        SELECT 1 FROM support_operator o WHERE o.id = 1 AND o.expected_username = 'love_manager_msk'
          AND o.telegram_user_id = ${chatId} AND o.bound_at IS NOT NULL
      )`)).returning({ id: supportMessages.id });
    return rows.length === 1;
  }

  async finishDelivery(id: string, deliveryStatus: 'sent' | 'failed' | 'unknown', telegramMessageId?: number): Promise<void> {
    await this.db.update(supportMessages).set({ deliveryStatus, ...(telegramMessageId ? { telegramMessageId } : {}) })
      .where(and(eq(supportMessages.id, id), eq(supportMessages.deliveryStatus, 'sending')));
  }

  async message(id: string): Promise<SupportMessage> {
    const [row] = await this.db.select().from(supportMessages).where(eq(supportMessages.id, id)).limit(1);
    return row;
  }

  async issueLink(hash: string, expiresAt: Date): Promise<void> {
    await this.db.insert(supportOperator).values({ id: 1, expectedUsername: 'love_manager_msk', linkTokenHash: hash, linkExpiresAt: expiresAt })
      .onConflictDoUpdate({ target: supportOperator.id, set: { expectedUsername: 'love_manager_msk', linkTokenHash: hash, linkExpiresAt: expiresAt, updatedAt: new Date() } });
  }

  async consumeLink(hash: string, userId: string): Promise<boolean> {
    const rows = await this.db.update(supportOperator).set({
      telegramUserId: userId, boundAt: new Date(), linkTokenHash: null, linkExpiresAt: null, updatedAt: new Date(),
    }).where(and(eq(supportOperator.id, 1), eq(supportOperator.expectedUsername, 'love_manager_msk'),
      eq(supportOperator.linkTokenHash, hash), gt(supportOperator.linkExpiresAt, new Date()))).returning({ id: supportOperator.id });
    return rows.length === 1;
  }

  async notification(botId: string, chatId: string, messageId: number): Promise<SupportMessage | null> {
    const [row] = await this.db.select().from(supportMessages).where(and(
      eq(supportMessages.telegramBotId, botId), eq(supportMessages.telegramChatId, chatId),
      eq(supportMessages.telegramMessageId, messageId), eq(supportMessages.sender, 'visitor'),
    )).limit(1);
    return row ?? null;
  }

  /** Recheck numeric operator identity and expiry atomically with the reply insert. */
  async operatorReply(threadId: string, chatId: string, botId: string, updateId: string, content: string): Promise<boolean> {
    const rows = await this.db.execute(sql`
      INSERT INTO support_messages (thread_id, sender, content, delivery_status, telegram_bot_id, telegram_chat_id, telegram_update_id)
      SELECT t.id, 'operator', ${content}, 'none', ${botId}, ${chatId}, ${updateId}
      FROM support_threads t CROSS JOIN support_operator o
      WHERE t.id = ${threadId}::uuid AND t.expires_at > now() AND o.id = 1
        AND o.expected_username = 'love_manager_msk' AND o.telegram_user_id = ${chatId} AND o.bound_at IS NOT NULL
      ON CONFLICT (telegram_bot_id, telegram_update_id) DO NOTHING RETURNING id
    `);
    if (rows.length === 1) return true;
    const [existing] = await this.db.select().from(supportMessages).where(and(
      eq(supportMessages.telegramBotId, botId), eq(supportMessages.telegramUpdateId, updateId),
    )).limit(1);
    if (existing?.sender === 'operator' && existing.threadId === threadId && existing.telegramChatId === chatId && existing.content === content) return false;
    throw new BadRequestException('Не удалось передать ответ. Диалог мог истечь или оператор изменился.');
  }
}
