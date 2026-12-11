import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import type { SupportMessage, SupportOperator } from '@escort/db';
import { requestTelegramApi } from '../notifications/telegram-http.util';
import { SupportChatStore } from './support-chat.store';
import { issueSupportOperatorToken, type OperatorIdentity, SUPPORT_OPERATOR_URL, SUPPORT_OPERATOR_USERNAME, verifySupportInitData, verifySupportOperatorToken } from './support-operator-auth';

export const SUPPORT_SESSION_SECONDS = 30 * 24 * 60 * 60;
const TOKEN = /^[a-f0-9]{48}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const DECIMAL_ID = /^[1-9][0-9]{0,19}$/;
const LINK_PREFIX = 'support_';

export type PublicSupportMessage = {
  id: string; clientMessageId: string | null; sender: 'visitor' | 'operator'; text: string; createdAt: string;
  deliveryStatus: 'pending' | 'sent' | 'failed' | 'unknown' | 'none';
};
export type SupportActor = { telegramUserId: string; chatId: string; username?: string };

export function supportMessageContent(clientMessageId: unknown, text: unknown): string {
  const content = typeof text === 'string' ? text.trim() : '';
  if (typeof clientMessageId !== 'string' || !UUID.test(clientMessageId) || !content || content.length > 2000
      || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content)) throw new BadRequestException('Введите сообщение длиной от 1 до 2000 символов.');
  return content;
}

function visitorName(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(value)) throw new BadRequestException('Введите имя длиной от 1 до 80 символов.');
  return value.trim();
}

function summary(row: any) {
  return { id: row.id, visitorName: row.visitorName ?? null, displayName: row.visitorName || `Гость ${row.id.slice(0, 8)}`,
    lastMessage: row.lastMessage ? publicSupportMessage(row.lastMessage) : null, updatedAt: new Date(row.updatedAt).toISOString(), unreadCount: Number(row.unreadCount) };
}

function pageLimit(value: unknown, fallback: number, max: number) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^[0-9]{1,6}$/.test(value)) throw new BadRequestException('Некорректный размер страницы.');
  return Math.max(1, Math.min(Number(value), max));
}

function validCursorDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 50) return false;
  const parts = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2})(?::(\d{2}))?)$/.exec(value);
  if (!parts) return false;
  const [, yearText, monthText, dayText, hour, minute, second, offsetHour, offsetMinute] = parts;
  const year = Number(yearText); const month = Number(monthText); const day = Number(dayText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1]
    && Number(hour) < 24 && Number(minute) < 60 && Number(second) < 60
    && Number(offsetHour ?? '0') <= 14 && Number(offsetMinute ?? '0') < 60
    && (Number(offsetHour ?? '0') !== 14 || Number(offsetMinute ?? '0') === 0) && Number.isFinite(Date.parse(value));
}

export function supportTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function publicSupportMessage(row: SupportMessage): PublicSupportMessage {
  return {
    id: row.id, clientMessageId: row.clientMessageId, sender: row.sender as 'visitor' | 'operator',
    text: row.content, createdAt: new Date(row.createdAt).toISOString(),
    deliveryStatus: row.deliveryStatus === 'sending' ? 'unknown' : row.deliveryStatus as PublicSupportMessage['deliveryStatus'],
  };
}

@Injectable()
export class SupportChatService {
  private readonly logger = new Logger(SupportChatService.name);
  private schemaWarningLogged = false;
  constructor(private readonly store: SupportChatStore, private readonly config: ConfigService) {}

  private botToken(): string | null {
    const value = this.config.get<string>('TELEGRAM_BOT_TOKEN');
    return value && /^\d{5,20}:[A-Za-z0-9_-]+$/.test(value) ? value : null;
  }
  private botId(): string { return this.botToken()!.split(':', 1)[0]; }
  private async operator(): Promise<SupportOperator | null> {
    try { return await this.store.operator(); }
    catch {
      if (!this.schemaWarningLogged) { this.logger.warn('Support chat unavailable; check schema and database health.'); this.schemaWarningLogged = true; }
      return null;
    }
  }

  async getPublicStatus() {
    // Чат живёт на сайте независимо от Telegram-бота: достаточно целостности схемы БД.
    let healthy = false;
    try { healthy = await this.store.ready(); } catch {
      if (!this.schemaWarningLogged) { this.logger.warn('Support chat unavailable; check schema and database health.'); this.schemaWarningLogged = true; }
    }
    const operator = healthy ? await this.operator() : null;
    return { available: healthy, operatorConnected: Boolean(healthy && this.botToken() && operator?.boundAt
      && operator.telegramUserId && DECIMAL_ID.test(operator.telegramUserId)) };
  }

  private async requireThread(token?: string) {
    if (!token || !TOKEN.test(token)) throw new UnauthorizedException('Сессия чата истекла. Откройте чат заново.');
    const thread = await this.store.thread(supportTokenHash(token));
    if (!thread) throw new UnauthorizedException('Сессия чата истекла. Откройте чат заново.');
    return thread;
  }

  async openSession(token?: string, name?: unknown) {
    const normalizedName = visitorName(name);
    const status = await this.getPublicStatus();
    if (!status.available) return { ...status, visitorName: null, messages: [] as PublicSupportMessage[], token: undefined };
    const expiresAt = new Date(Date.now() + SUPPORT_SESSION_SECONDS * 1000);
    if (token && TOKEN.test(token)) {
      const thread = await this.store.thread(supportTokenHash(token));
      if (thread) {
        await this.store.extendThread(thread.id, expiresAt, normalizedName);
        return { ...status, token, visitorName: normalizedName ?? thread.visitorName ?? null, messages: (await this.store.messages(thread.id)).map(publicSupportMessage) };
      }
    }
    const fresh = randomBytes(24).toString('hex');
    await this.store.createThread(supportTokenHash(fresh), expiresAt, normalizedName);
    return { ...status, token: fresh, visitorName: normalizedName ?? null, messages: [] as PublicSupportMessage[] };
  }

  async getMessages(token?: string) {
    const thread = await this.requireThread(token);
    return { ...(await this.getPublicStatus()), visitorName: thread.visitorName ?? null, messages: (await this.store.messages(thread.id)).map(publicSupportMessage) };
  }

  async sendMessage(token: string | undefined, clientMessageId: unknown, text: unknown) {
    const content = supportMessageContent(clientMessageId, text);
    const thread = await this.requireThread(token);
    const status = await this.getPublicStatus();
    if (!status.available) throw new ServiceUnavailableException('Чат поддержки временно недоступен. Попробуйте позже.');
    let message = await this.store.visitorMessage(thread.id, clientMessageId as string, content);
    if (!message) throw new ServiceUnavailableException('Не удалось сохранить сообщение. Попробуйте проверить историю чата.');
    if (message.sender !== 'visitor' || message.content !== content) throw new ConflictException('Этот идентификатор уже использован для другого сообщения.');
    if (message.deliveryStatus === 'pending') {
      await this.deliver(message);
      message = await this.store.message(message.id);
    }
    return { ...status, message: publicSupportMessage(message) };
  }

  private async deliver(message: SupportMessage): Promise<void> {
    const token = this.botToken();
    const operator = await this.operator();
    if (!token || !operator?.telegramUserId || !operator.boundAt) return;
    const claimed = await this.store.claimDelivery(message.id, this.botId(), operator.telegramUserId);
    if (!claimed) return;
    let state: 'sent' | 'failed' | 'unknown' = 'unknown';
    let telegramMessageId: number | undefined;
    try {
      const response = await requestTelegramApi(token, 'sendMessage', {
        chat_id: operator.telegramUserId,
        text: `MyMuse: сообщение с сайта\n\n${message.content}\n\nОтветьте на это сообщение через «Ответить», чтобы отправить ответ посетителю на сайт.`,
        disable_web_page_preview: true,
      });
      const value = response.body.length <= 64 * 1024 ? JSON.parse(response.body) : null;
      if (response.status === 200 && value?.ok === true && Number.isSafeInteger(value.result?.message_id) && value.result.message_id > 0) {
        state = 'sent'; telegramMessageId = value.result.message_id;
      } else if (response.status >= 400 && response.status < 500 && value?.ok === false) state = 'failed';
    } catch { /* An unknown wire outcome is never retried automatically. */ }
    try { await this.store.finishDelivery(message.id, state, telegramMessageId); }
    catch { this.logger.warn('Support notification result could not be recorded; automatic retry is disabled.'); }
  }

  async issueOperatorLink() {
    const token = this.botToken();
    if (!token) throw new ServiceUnavailableException('Бот поддержки пока не настроен.');
    let username = this.config.get<string>('TELEGRAM_BOT_USERNAME')?.replace(/^@/, '');
    if (!username || !/^[A-Za-z0-9_]{5,32}$/.test(username)) {
      try {
        const response = await requestTelegramApi(token, 'getMe', {});
        const value = response.body.length <= 64 * 1024 ? JSON.parse(response.body) : null;
        if (response.status !== 200 || value?.ok !== true || !/^[A-Za-z0-9_]{5,32}$/.test(value.result?.username ?? '')) throw new Error();
        username = value.result.username;
      } catch { throw new ServiceUnavailableException('Не удалось проверить бота поддержки. Попробуйте позднее.'); }
    }
    const linkToken = randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await this.store.issueLink(supportTokenHash(linkToken), expiresAt);
    return { operatorUsername: 'love_manager_msk', deepLink: `https://t.me/${username}?start=${LINK_PREFIX}${linkToken}`, expiresAt: expiresAt.toISOString() };
  }

  async handleOperatorStart(payload: string, actor: SupportActor): Promise<string | null> {
    if (!payload.startsWith(LINK_PREFIX)) return null;
    const token = payload.slice(LINK_PREFIX.length);
    if (!TOKEN.test(token) || actor.chatId !== actor.telegramUserId || !DECIMAL_ID.test(actor.telegramUserId)
        || actor.username?.replace(/^@/, '').toLowerCase() !== 'love_manager_msk') {
      return 'Ссылка предназначена для оператора @love_manager_msk. Откройте её из личного Telegram-аккаунта оператора.';
    }
    if (!await this.store.consumeLink(supportTokenHash(token), actor.telegramUserId)) {
      return 'Ссылка устарела или уже использована. Запросите новую ссылку у администратора MyMuse.';
    }
    return 'Поддержка MyMuse подключена. Сообщения посетителей будут приходить сюда. Отвечайте через «Ответить» на нужное сообщение.';
  }

  /** Fixed canonical URL and numeric DB binding; no guest-supplied links or username-only authority. */
  async operatorAppFor(actor?: SupportActor) {
    const bound = await this.operator();
    if (!this.botToken() || bound?.expectedUsername !== SUPPORT_OPERATOR_USERNAME || !bound.boundAt || !DECIMAL_ID.test(bound.telegramUserId ?? '')
        || !Number.isSafeInteger(Number(bound.telegramUserId))) return null;
    if (actor && (actor.chatId !== actor.telegramUserId || actor.telegramUserId !== bound.telegramUserId)) return null;
    return { chatId: bound.telegramUserId!, text: 'Диалоги MyMuse', url: SUPPORT_OPERATOR_URL };
  }

  async authenticateOperator(initData: unknown) {
    const token = this.botToken();
    if (!token) throw new UnauthorizedException('Бот поддержки недоступен.');
    const user = verifySupportInitData(initData, token);
    const bound = await this.operator();
    if (!bound?.boundAt || bound.expectedUsername !== SUPPORT_OPERATOR_USERNAME || bound.telegramUserId !== user.id) throw new UnauthorizedException('Этот Telegram-аккаунт не подключён как оператор MyMuse.');
    const issued = issueSupportOperatorToken({ sub: user.id, revision: String(new Date(bound.boundAt).getTime()), username: user.username, displayName: user.displayName }, token);
    return { ...issued, operator: { displayName: user.displayName, username: user.username } };
  }

  async requireOperator(authorization: unknown): Promise<OperatorIdentity> {
    const token = this.botToken();
    if (!token) throw new UnauthorizedException('Бот поддержки недоступен.');
    const identity = verifySupportOperatorToken(authorization, token);
    const bound = await this.operator();
    if (!bound?.boundAt || bound.expectedUsername !== SUPPORT_OPERATOR_USERNAME || bound.telegramUserId !== identity.sub
        || String(new Date(bound.boundAt).getTime()) !== identity.revision) throw new UnauthorizedException('Привязка оператора изменилась. Откройте приложение заново.');
    return identity;
  }

  async operatorThreads(authorization: unknown, limit?: unknown, cursor?: unknown, q?: unknown) {
    await this.requireOperator(authorization);
    const size = pageLimit(limit, 30, 100);
    let boundary: { at: string; id: string } | undefined;
    if (cursor !== undefined) {
      try {
        if (typeof cursor !== 'string' || cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
        const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        if (!UUID.test(parsed.id ?? '') || !validCursorDate(parsed.at)) throw new Error();
        boundary = { at: parsed.at, id: parsed.id };
      } catch { throw new BadRequestException('Некорректная страница диалогов.'); }
    }
    if (q !== undefined && (typeof q !== 'string' || q.length > 80 || /[\u0000-\u001f\u007f]/.test(q))) throw new BadRequestException('Некорректный поиск.');
    const rows = await this.store.listThreads(size, boundary, typeof q === 'string' ? q.trim() : undefined);
    const visible = rows.slice(0, size);
    const last = visible[visible.length - 1];
    return { items: visible.map(summary), nextCursor: rows.length > size && last ? Buffer.from(JSON.stringify({ at: last.activityCursor, id: last.id })).toString('base64url') : null };
  }

  async operatorHistory(authorization: unknown, threadId: string, before?: unknown, limit?: unknown) {
    await this.requireOperator(authorization);
    if (!UUID.test(threadId ?? '')) throw new NotFoundException('Диалог не найден.');
    if (before !== undefined && (typeof before !== 'string' || !UUID.test(before))) throw new BadRequestException('Некорректная страница сообщений.');
    const size = pageLimit(limit, 50, 100);
    const thread = await this.store.operatorThread(threadId);
    if (!thread) throw new NotFoundException('Диалог не найден или истёк.');
    const rows = await this.store.operatorMessages(threadId, size, before as string | undefined);
    const visible = rows.slice(0, size);
    return { thread: summary(thread), messages: visible.slice().reverse().map(publicSupportMessage), nextBefore: rows.length > size ? visible[visible.length - 1].id : null };
  }

  async operatorSend(authorization: unknown, threadId: string, clientMessageId: unknown, text: unknown) {
    const identity = await this.requireOperator(authorization);
    if (!UUID.test(threadId ?? '')) throw new NotFoundException('Диалог не найден.');
    const content = supportMessageContent(clientMessageId, text);
    const message = await this.store.sendOperatorMessage(identity, threadId, clientMessageId as string, content);
    return { message: publicSupportMessage(message) };
  }

  async operatorRead(authorization: unknown, threadId: string, ids: unknown) {
    const identity = await this.requireOperator(authorization);
    if (!UUID.test(threadId ?? '')) throw new NotFoundException('Диалог не найден.');
    if (!Array.isArray(ids) || ids.length > 100 || ids.some((id) => typeof id !== 'string' || !UUID.test(id))) throw new BadRequestException('Некорректные сообщения для отметки прочтения.');
    return { unreadCount: await this.store.readOperatorMessages(identity, threadId, [...new Set(ids as string[])]) };
  }

  /** Сотрудники (admin/moderator/manager) отвечают на обращения прямо на сайте по JWT. */
  private staffIdentity(staffUserId: string, displayName: string): OperatorIdentity {
    return {
      sub: staffUserId,
      revision: 'staff',
      username: displayName,
      displayName,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 60,
    };
  }

  async staffThreads(limit?: unknown, cursor?: unknown, q?: unknown) {
    return this.operatorThreadsData(limit, cursor, q);
  }

  private async operatorThreadsData(limit?: unknown, cursor?: unknown, q?: unknown) {
    const size = pageLimit(limit, 30, 100);
    let boundary: { at: string; id: string } | undefined;
    if (cursor !== undefined) {
      try {
        if (typeof cursor !== 'string' || cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
        const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        if (!UUID.test(parsed.id ?? '') || !validCursorDate(parsed.at)) throw new Error();
        boundary = { at: parsed.at, id: parsed.id };
      } catch { throw new BadRequestException('Некорректная страница диалогов.'); }
    }
    if (q !== undefined && (typeof q !== 'string' || q.length > 80 || /[\u0000-\u001f\u007f]/.test(q))) throw new BadRequestException('Некорректный поиск.');
    const rows = await this.store.listThreads(size, boundary, typeof q === 'string' ? q.trim() : undefined);
    const visible = rows.slice(0, size);
    const last = visible[visible.length - 1];
    return { items: visible.map(summary), nextCursor: rows.length > size && last ? Buffer.from(JSON.stringify({ at: last.activityCursor, id: last.id })).toString('base64url') : null };
  }

  async staffHistory(staffUserId: string, threadId: string, before?: unknown, limit?: unknown) {
    return this.operatorHistoryData(threadId, before, limit);
  }

  private async operatorHistoryData(threadId: string, before?: unknown, limit?: unknown) {
    if (!UUID.test(threadId ?? '')) throw new NotFoundException('Диалог не найден.');
    if (before !== undefined && (typeof before !== 'string' || !UUID.test(before))) throw new BadRequestException('Некорректная страница сообщений.');
    const size = pageLimit(limit, 50, 100);
    const thread = await this.store.operatorThread(threadId);
    if (!thread) throw new NotFoundException('Диалог не найден или истёк.');
    const rows = await this.store.operatorMessages(threadId, size, before as string | undefined);
    const visible = rows.slice(0, size);
    return { thread: summary(thread), messages: visible.slice().reverse().map(publicSupportMessage), nextBefore: rows.length > size ? visible[visible.length - 1].id : null };
  }

  async staffSend(staffUserId: string, displayName: string, threadId: string, clientMessageId: unknown, text: unknown) {
    if (!UUID.test(threadId ?? '')) throw new NotFoundException('Диалог не найден.');
    const content = supportMessageContent(clientMessageId, text);
    const message = await this.store.sendOperatorMessage(this.staffIdentity(staffUserId, displayName), threadId, clientMessageId as string, content, { skipOperatorLock: true });
    return { message: publicSupportMessage(message) };
  }

  async staffRead(staffUserId: string, displayName: string, threadId: string, ids: unknown) {
    if (!UUID.test(threadId ?? '')) throw new NotFoundException('Диалог не найден.');
    if (!Array.isArray(ids) || ids.length > 100 || ids.some((id) => typeof id !== 'string' || !UUID.test(id))) throw new BadRequestException('Некорректные сообщения для отметки прочтения.');
    return { unreadCount: await this.store.readOperatorMessages(this.staffIdentity(staffUserId, displayName), threadId, [...new Set(ids as string[])], { skipOperatorLock: true }) };
  }

  async staffUnreadCount() {
    return { count: await this.store.unreadTotal() };
  }

  async handleOperatorReply(update: SupportActor & { replyToMessageId: number; text: string; updateId: number }): Promise<boolean> {
    if (!this.botToken() || update.chatId !== update.telegramUserId || !DECIMAL_ID.test(update.telegramUserId)
        || !Number.isSafeInteger(update.replyToMessageId) || update.replyToMessageId <= 0
        || !Number.isSafeInteger(update.updateId) || update.updateId < 0) return false;
    const operator = await this.operator();
    if (!operator?.boundAt || operator.telegramUserId !== update.telegramUserId) return false;
    const notification = await this.store.notification(this.botId(), update.chatId, update.replyToMessageId);
    if (!notification) return false;
    const content = typeof update.text === 'string' ? update.text.trim() : '';
    if (!content || content.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(content)) {
      throw new BadRequestException('Ответ должен содержать от 1 до 2000 символов.');
    }
    await this.store.operatorReply(notification.threadId, update.chatId, this.botId(), String(update.updateId), content);
    return true;
  }
}
