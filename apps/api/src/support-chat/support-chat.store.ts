import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { supportMessages, supportOperator, supportThreads, type SupportMessage, type SupportOperator, type SupportThread } from '@escort/db';
import { type OperatorIdentity, SUPPORT_OPERATOR_USERNAME } from './support-operator-auth';

@Injectable()
export class SupportChatStore {
  constructor(@Inject('DRIZZLE') private readonly db: any) {}

  async operator(): Promise<SupportOperator | null> {
    const [row] = await this.db.select().from(supportOperator).where(eq(supportOperator.id, 1)).limit(1);
    return row ?? null;
  }

  async ready(): Promise<boolean> {
    // Touch additive columns even on an empty database; a half-migrated API must fail closed.
    await this.db.select({ name: supportThreads.visitorName }).from(supportThreads).limit(0);
    await this.db.select({ read: supportMessages.operatorReadAt }).from(supportMessages).limit(0);
    return true;
  }

  async thread(tokenHash: string): Promise<SupportThread | null> {
    const [row] = await this.db.select().from(supportThreads)
      .where(and(eq(supportThreads.tokenHash, tokenHash), gt(supportThreads.expiresAt, new Date()))).limit(1);
    return row ?? null;
  }

  async createThread(tokenHash: string, expiresAt: Date, visitorName?: string): Promise<SupportThread> {
    const [row] = await this.db.insert(supportThreads).values({ tokenHash, expiresAt, visitorName }).returning();
    return row;
  }

  async extendThread(id: string, expiresAt: Date, visitorName?: string): Promise<void> {
    await this.db.update(supportThreads).set({ expiresAt, ...(visitorName === undefined ? {} : { visitorName }) }).where(eq(supportThreads.id, id));
  }

  async messages(threadId: string): Promise<SupportMessage[]> {
    const rows = await this.db.select().from(supportMessages).where(eq(supportMessages.threadId, threadId))
      .orderBy(desc(supportMessages.createdAt), desc(supportMessages.id)).limit(100);
    return rows.reverse();
  }

  async visitorMessage(threadId: string, clientMessageId: string, content: string): Promise<SupportMessage> {
    return this.db.transaction(async (tx: any) => {
    const threads = await tx.execute(sql`SELECT id FROM support_threads WHERE id = ${threadId}::uuid AND expires_at > clock_timestamp() FOR UPDATE`);
    if (!threads.length) throw new UnauthorizedException('Сессия чата истекла.');
    const [created] = await tx.insert(supportMessages).values({ threadId, clientMessageId, content, sender: 'visitor', createdAt: sql`clock_timestamp()` })
      .onConflictDoNothing({ target: [supportMessages.threadId, supportMessages.clientMessageId] }).returning();
    if (created) {
      await tx.update(supportThreads).set({ updatedAt: sql`(SELECT created_at FROM support_messages WHERE id = ${created.id}::uuid)` }).where(eq(supportThreads.id, threadId));
      return created;
    }
    const [existing] = await tx.select().from(supportMessages)
      .where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.clientMessageId, clientMessageId))).limit(1);
    return existing;
    });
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
      // Existing bound_at is the token revision, monotonically changed even for immediate same-user rebinds.
      telegramUserId: userId, boundAt: sql`greatest(clock_timestamp(), coalesce(${supportOperator.boundAt}, 'epoch'::timestamptz) + interval '1 millisecond')`, linkTokenHash: null, linkExpiresAt: null, updatedAt: new Date(),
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
    return this.db.transaction(async (tx: any) => {
    const operators = await tx.execute(sql`SELECT id FROM support_operator WHERE id = 1 AND expected_username = ${SUPPORT_OPERATOR_USERNAME}
      AND telegram_user_id = ${chatId} AND bound_at IS NOT NULL FOR SHARE`);
    if (!operators.length) throw new BadRequestException('Оператор изменился.');
    const threads = await tx.execute(sql`SELECT id FROM support_threads WHERE id = ${threadId}::uuid AND expires_at > clock_timestamp() FOR UPDATE`);
    if (!threads.length) throw new BadRequestException('Диалог истёк.');
    const rows = await tx.execute(sql`
      INSERT INTO support_messages (thread_id, sender, content, delivery_status, telegram_bot_id, telegram_chat_id, telegram_update_id, created_at)
      SELECT t.id, 'operator', ${content}, 'none', ${botId}, ${chatId}, ${updateId}, clock_timestamp()
      FROM support_threads t CROSS JOIN support_operator o
      WHERE t.id = ${threadId}::uuid AND t.expires_at > clock_timestamp() AND o.id = 1
        AND o.expected_username = 'love_manager_msk' AND o.telegram_user_id = ${chatId} AND o.bound_at IS NOT NULL
      ON CONFLICT (telegram_bot_id, telegram_update_id) DO NOTHING RETURNING id
    `);
    if (rows.length === 1) {
      await tx.update(supportThreads).set({ updatedAt: sql`clock_timestamp()` }).where(eq(supportThreads.id, threadId));
      return true;
    }
    const [existing] = await tx.select().from(supportMessages).where(and(
      eq(supportMessages.telegramBotId, botId), eq(supportMessages.telegramUpdateId, updateId),
    )).limit(1);
    if (existing?.sender === 'operator' && existing.threadId === threadId && existing.telegramChatId === chatId && existing.content === content) return false;
    throw new BadRequestException('Не удалось передать ответ. Диалог мог истечь или оператор изменился.');
    });
  }

  private summaryColumns() {
    return sql`t.id, t.visitor_name AS "visitorName", t.updated_at AS "updatedAt", t.updated_at::text AS "activityCursor",
      (SELECT count(*)::int FROM support_messages u WHERE u.thread_id = t.id AND u.sender = 'visitor' AND u.operator_read_at IS NULL) AS "unreadCount",
      (SELECT json_build_object('id', m.id, 'clientMessageId', m.client_message_id, 'sender', m.sender,
        'content', left(m.content, 240), 'createdAt', m.created_at, 'deliveryStatus', m.delivery_status)
        FROM support_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS "lastMessage"`;
  }

  async listThreads(limit: number, cursor?: { at: string; id: string }, query?: string) {
    // Escape SQL LIKE metacharacters; all values are bound parameters.
    const search = query ? '%' + query.replace(/[\\%_]/g, '\\$&') + '%' : null;
    return this.db.execute(sql`SELECT ${this.summaryColumns()} FROM support_threads t
      WHERE t.expires_at > clock_timestamp()
        AND EXISTS (SELECT 1 FROM support_messages conversation WHERE conversation.thread_id = t.id)
        ${cursor ? sql`AND (t.updated_at, t.id) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)` : sql``}
        ${search ? sql`AND coalesce(t.visitor_name, 'Гость ' || left(t.id::text, 8)) ILIKE ${search} ESCAPE '\\'` : sql``}
      ORDER BY t.updated_at DESC, t.id DESC LIMIT ${limit + 1}`);
  }

  async operatorThread(id: string) {
    const rows = await this.db.execute(sql`SELECT ${this.summaryColumns()} FROM support_threads t WHERE t.id = ${id}::uuid AND t.expires_at > clock_timestamp()`);
    return rows[0] ?? null;
  }

  async operatorMessages(threadId: string, limit: number, before?: string) {
    if (before) {
      const [row] = await this.db.select().from(supportMessages).where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.id, before))).limit(1);
      if (!row) throw new BadRequestException('Некорректная страница сообщений.');
    }
    return this.db.select().from(supportMessages).where(and(eq(supportMessages.threadId, threadId), before
      ? sql`(${supportMessages.createdAt}, ${supportMessages.id}) < (SELECT created_at, id FROM support_messages WHERE id = ${before}::uuid AND thread_id = ${threadId}::uuid)` : undefined))
      .orderBy(desc(supportMessages.createdAt), desc(supportMessages.id)).limit(limit + 1);
  }

  private async lockOperator(tx: any, identity: OperatorIdentity) {
    const rows = await tx.execute(sql`SELECT id FROM support_operator WHERE id = 1 AND expected_username = ${SUPPORT_OPERATOR_USERNAME}
      AND telegram_user_id = ${identity.sub} AND bound_at IS NOT NULL
      AND floor(extract(epoch FROM bound_at) * 1000)::bigint::text = ${identity.revision} FOR SHARE`);
    if (!rows.length || identity.exp * 1000 <= Date.now()) throw new UnauthorizedException('Доступ оператора истёк.');
  }

  private async lockThread(tx: any, id: string) {
    const rows = await tx.execute(sql`SELECT id FROM support_threads WHERE id = ${id}::uuid AND expires_at > clock_timestamp() FOR UPDATE`);
    if (!rows.length) throw new NotFoundException('Диалог не найден или истёк.');
  }

  private async assertLiveWrite(tx: any, identity: OperatorIdentity, threadId: string) {
    const [state] = await tx.execute(sql`SELECT clock_timestamp() < ${new Date(identity.exp * 1000).toISOString()}::timestamptz AS active,
      EXISTS (SELECT 1 FROM support_threads WHERE id = ${threadId}::uuid AND expires_at > clock_timestamp()) AS valid`);
    if (!state?.active) throw new UnauthorizedException('Доступ оператора истёк.');
    if (!state.valid) throw new NotFoundException('Диалог не найден или истёк.');
  }

  async unreadTotal(): Promise<number> {
    const rows = await this.db.execute(sql`SELECT count(*)::int AS count FROM support_messages WHERE sender = 'visitor' AND operator_read_at IS NULL`);
    return Number(rows[0]?.count ?? 0);
  }

  async sendOperatorMessage(identity: OperatorIdentity, threadId: string, clientMessageId: string, content: string, opts?: { skipOperatorLock?: boolean }): Promise<SupportMessage> {
    return this.db.transaction(async (tx: any) => {
      if (!opts?.skipOperatorLock) await this.lockOperator(tx, identity);
      await this.lockThread(tx, threadId);
      const createdRows = await tx.execute(sql`INSERT INTO support_messages (thread_id, client_message_id, content, sender, delivery_status, created_at)
        SELECT ${threadId}::uuid, ${clientMessageId}::uuid, ${content}, 'operator', 'none', clock_timestamp()
        WHERE clock_timestamp() < ${new Date(identity.exp * 1000).toISOString()}::timestamptz
          AND EXISTS (SELECT 1 FROM support_threads WHERE id = ${threadId}::uuid AND expires_at > clock_timestamp())
        ON CONFLICT (thread_id, client_message_id) DO NOTHING RETURNING id`);
      await this.assertLiveWrite(tx, identity, threadId);
      if (createdRows.length) {
        const [created] = await tx.select().from(supportMessages).where(eq(supportMessages.id, createdRows[0].id)).limit(1);
        await tx.update(supportThreads).set({ updatedAt: sql`(SELECT created_at FROM support_messages WHERE id = ${created.id}::uuid)` }).where(eq(supportThreads.id, threadId));
        return created;
      }
      const [existing] = await tx.select().from(supportMessages).where(and(eq(supportMessages.threadId, threadId), eq(supportMessages.clientMessageId, clientMessageId))).limit(1);
      if (existing?.sender !== 'operator' || existing.content !== content) throw new ConflictException('Этот идентификатор уже использован для другого сообщения.');
      return existing;
    });
  }

  async readOperatorMessages(identity: OperatorIdentity, threadId: string, ids: string[], opts?: { skipOperatorLock?: boolean }): Promise<number> {
    return this.db.transaction(async (tx: any) => {
      if (!opts?.skipOperatorLock) await this.lockOperator(tx, identity);
      await this.lockThread(tx, threadId);
      if (ids.length) await tx.execute(sql`UPDATE support_messages SET operator_read_at = clock_timestamp()
        WHERE thread_id = ${threadId}::uuid AND sender = 'visitor' AND operator_read_at IS NULL
          AND id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)}) AND clock_timestamp() < ${new Date(identity.exp * 1000).toISOString()}::timestamptz`);
      await this.assertLiveWrite(tx, identity, threadId);
      const rows = await tx.execute(sql`SELECT count(*)::int AS count FROM support_messages WHERE thread_id = ${threadId}::uuid AND sender = 'visitor' AND operator_read_at IS NULL`);
      return rows[0].count;
    });
  }
}
