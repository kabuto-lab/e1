import { BadRequestException, ConflictException, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import type { SupportMessage, SupportOperator } from '@escort/db';
import { requestTelegramApi } from '../notifications/telegram-http.util';
import { SupportChatStore } from './support-chat.store';

export const SUPPORT_TELEGRAM_HREF = 'https://t.me/love_manager_msk';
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
    const operator = this.botToken() ? await this.operator() : null;
    return { available: Boolean(operator?.expectedUsername === 'love_manager_msk' && operator.boundAt
      && operator.telegramUserId && DECIMAL_ID.test(operator.telegramUserId)), telegramHref: SUPPORT_TELEGRAM_HREF };
  }

  private async requireThread(token?: string) {
    if (!token || !TOKEN.test(token)) throw new UnauthorizedException('Сессия чата истекла. Откройте чат заново.');
    const thread = await this.store.thread(supportTokenHash(token));
    if (!thread) throw new UnauthorizedException('Сессия чата истекла. Откройте чат заново.');
    return thread;
  }

  async openSession(token?: string) {
    const status = await this.getPublicStatus();
    if (!status.available) return { ...status, messages: [] as PublicSupportMessage[], token: undefined };
    const expiresAt = new Date(Date.now() + SUPPORT_SESSION_SECONDS * 1000);
    if (token && TOKEN.test(token)) {
      const thread = await this.store.thread(supportTokenHash(token));
      if (thread) {
        await this.store.extendThread(thread.id, expiresAt);
        return { ...status, token, messages: (await this.store.messages(thread.id)).map(publicSupportMessage) };
      }
    }
    const fresh = randomBytes(24).toString('hex');
    await this.store.createThread(supportTokenHash(fresh), expiresAt);
    return { ...status, token: fresh, messages: [] as PublicSupportMessage[] };
  }

  async getMessages(token?: string) {
    const thread = await this.requireThread(token);
    return { ...(await this.getPublicStatus()), messages: (await this.store.messages(thread.id)).map(publicSupportMessage) };
  }

  async sendMessage(token: string | undefined, clientMessageId: string, text: string) {
    const content = typeof text === 'string' ? text.trim() : '';
    if (!UUID.test(clientMessageId ?? '') || !content || content.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(content)) {
      throw new BadRequestException('Введите сообщение длиной от 1 до 2000 символов.');
    }
    const thread = await this.requireThread(token);
    const status = await this.getPublicStatus();
    if (!status.available) throw new ServiceUnavailableException('Оператор пока недоступен. Напишите в Telegram.');
    let message = await this.store.visitorMessage(thread.id, clientMessageId, content);
    if (!message) throw new ServiceUnavailableException('Не удалось сохранить сообщение. Попробуйте проверить историю чата.');
    if (message.content !== content) throw new ConflictException('Этот идентификатор уже использован для другого сообщения.');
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
