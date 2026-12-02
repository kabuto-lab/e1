import { BadRequestException, ConflictException, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { requestTelegramApi } from '../notifications/telegram-http.util';
import { SupportChatService, publicSupportMessage, supportTokenHash } from './support-chat.service';
import { SupportChatStore } from './support-chat.store';
import { assertSupportOrigin, readSupportCookie, supportCookieName, SupportChatController } from './support-chat.controller';
import { ROLES_KEY, Role } from '../auth/guards/roles.guard';

jest.mock('../notifications/telegram-http.util', () => ({ requestTelegramApi: jest.fn() }));

const TOKEN = 'a'.repeat(48);
const USER = '123456789';
const BOT = '987654321:test-only-not-a-real-token';

function fixture(bound = true) {
  const rows = new Map<string, any>();
  const thread = { id: randomUUID(), tokenHash: supportTokenHash(TOKEN), expiresAt: new Date(Date.now() + 100000), createdAt: new Date(), updatedAt: new Date() };
  const operator: any = { id: 1, expectedUsername: 'love_manager_msk', telegramUserId: bound ? USER : null, boundAt: bound ? new Date() : null, linkTokenHash: null, linkExpiresAt: null };
  const store = {
    operator: jest.fn(async () => ({ ...operator })),
    thread: jest.fn(async (hash) => hash === thread.tokenHash && thread.expiresAt > new Date() ? { ...thread } : null),
    createThread: jest.fn(async (hash, expiry) => ({ ...thread, tokenHash: hash, expiresAt: expiry })),
    extendThread: jest.fn(async () => undefined),
    messages: jest.fn(async (id) => [...rows.values()].filter((row) => row.threadId === id).map((row) => ({ ...row }))),
    visitorMessage: jest.fn(async (id, clientMessageId, content) => {
      const existing = [...rows.values()].find((row) => row.threadId === id && row.clientMessageId === clientMessageId);
      if (existing) return { ...existing };
      const row = { id: randomUUID(), threadId: id, clientMessageId, content, sender: 'visitor', deliveryStatus: 'pending', createdAt: new Date() };
      rows.set(row.id, row); return { ...row };
    }),
    claimDelivery: jest.fn(async (id, botId, chatId) => {
      const row = rows.get(id); if (row.deliveryStatus !== 'pending') return false;
      Object.assign(row, { deliveryStatus: 'sending', telegramBotId: botId, telegramChatId: chatId }); return true;
    }),
    finishDelivery: jest.fn(async (id, deliveryStatus, telegramMessageId) => Object.assign(rows.get(id), { deliveryStatus, telegramMessageId })),
    message: jest.fn(async (id) => ({ ...rows.get(id) })),
    issueLink: jest.fn(async (hash, expiresAt) => Object.assign(operator, { linkTokenHash: hash, linkExpiresAt: expiresAt })),
    consumeLink: jest.fn(async (hash, id) => {
      if (operator.linkTokenHash !== hash || !(operator.linkExpiresAt > new Date())) return false;
      Object.assign(operator, { telegramUserId: id, boundAt: new Date(), linkTokenHash: null, linkExpiresAt: null }); return true;
    }),
    notification: jest.fn(async (botId, chatId, id) => [...rows.values()].find((row) => row.telegramBotId === botId && row.telegramChatId === chatId && row.telegramMessageId === id) ?? null),
    operatorReply: jest.fn(async (threadId, chatId, botId, updateId, content) => {
      if ([...rows.values()].some((row) => row.telegramBotId === botId && row.telegramUpdateId === updateId)) return false;
      const id = randomUUID(); rows.set(id, { id, threadId, sender: 'operator', content, deliveryStatus: 'none', createdAt: new Date(), telegramBotId: botId, telegramUpdateId: updateId, telegramChatId: chatId, clientMessageId: null }); return true;
    }),
  };
  const configuration: Record<string, string> = { TELEGRAM_BOT_TOKEN: BOT, TELEGRAM_BOT_USERNAME: 'my_muze_bot', NODE_ENV: 'production' };
  // ConfigService also reads inherited process.env; this fixture deliberately
  // models production without changing the test runner's NODE_ENV=test.
  const config = { get: (name: string) => configuration[name] } as unknown as ConfigService;
  return { store, operator, rows, thread, config, service: new SupportChatService(store as unknown as SupportChatStore, config) };
}

describe('SupportChatService', () => {
  const wire = requestTelegramApi as jest.Mock;
  beforeEach(() => { wire.mockReset().mockResolvedValue({ status: 200, body: '{"ok":true,"result":{"message_id":88}}' }); });

  it('is unavailable until a numeric operator identity is bound and a bot exists', async () => {
    const f = fixture(false);
    expect(await f.service.getPublicStatus()).toEqual({ available: false, telegramHref: 'https://t.me/love_manager_msk' });
    expect(await f.service.openSession()).toMatchObject({ available: false, messages: [], token: undefined });
    expect(f.store.createThread).not.toHaveBeenCalled();
    f.operator.boundAt = new Date(); f.operator.telegramUserId = '-100123';
    expect((await f.service.getPublicStatus()).available).toBe(false);
  });

  it('falls back safely when the support schema is not installed', async () => {
    const f = fixture(); f.store.operator.mockRejectedValue(new Error('database connection details must not be logged'));
    const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try { expect((await f.service.getPublicStatus()).available).toBe(false); expect(warning).toHaveBeenCalledWith('Support chat unavailable; check schema and database health.'); }
    finally { warning.mockRestore(); }
  });

  it('does not advertise support when the bound operator configuration names another account', async () => {
    const f = fixture(); f.operator.expectedUsername = 'another_operator';
    expect(await f.service.getPublicStatus()).toEqual({ available: false, telegramHref: 'https://t.me/love_manager_msk' });
    await expect(f.service.sendMessage(TOKEN, randomUUID(), 'Hello')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(f.store.visitorMessage).not.toHaveBeenCalled(); expect(wire).not.toHaveBeenCalled();
  });

  it('creates only a hashed session secret and never contacts Telegram on open', async () => {
    const f = fixture(); const opened = await f.service.openSession();
    expect(opened.token).toMatch(/^[a-f0-9]{48}$/);
    expect(f.store.createThread.mock.calls[0][0]).toBe(supportTokenHash(opened.token!));
    expect(f.store.createThread.mock.calls[0][0]).not.toBe(opened.token);
    expect(wire).not.toHaveBeenCalled();
  });

  it('reuses an existing cookie and only reads that session history', async () => {
    const f = fixture(); await f.service.openSession(TOKEN); await f.service.getMessages(TOKEN);
    expect(f.store.createThread).not.toHaveBeenCalled();
    expect(f.store.messages).toHaveBeenCalledWith(f.thread.id);
    await expect(f.service.getMessages('b'.repeat(48))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each([undefined, '', 'not-a-token', 'a'.repeat(49)])('rejects missing or malformed session %s before persisting a message', async (token) => {
    const f = fixture(); await expect(f.service.sendMessage(token, randomUUID(), 'Hello')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.store.visitorMessage).not.toHaveBeenCalled(); expect(wire).not.toHaveBeenCalled();
  });

  it('does not send when an operator is unbound or the session expired', async () => {
    const f = fixture(false); await expect(f.service.sendMessage(TOKEN, randomUUID(), 'Hello')).rejects.toBeInstanceOf(ServiceUnavailableException);
    f.thread.expiresAt = new Date(0); await expect(f.service.getMessages(TOKEN)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(wire).not.toHaveBeenCalled();
  });

  it.each(['', '  ', 'a'.repeat(2001), '\u0000bad'])('validates message text %j', async (text) => {
    const f = fixture(); await expect(f.service.sendMessage(TOKEN, randomUUID(), text)).rejects.toBeInstanceOf(BadRequestException);
    expect(f.store.visitorMessage).not.toHaveBeenCalled();
  });

  it('commits a delivery claim before one Telegram send despite concurrent duplicate requests', async () => {
    const f = fixture(); const id = randomUUID();
    const results = await Promise.all([f.service.sendMessage(TOKEN, id, '<hello>'), f.service.sendMessage(TOKEN, id, '<hello>')]);
    expect(wire).toHaveBeenCalledTimes(1); expect(f.rows.size).toBe(1);
    expect(results[0].message.id).toBe(results[1].message.id);
    expect(wire.mock.calls[0][2]).toMatchObject({ chat_id: USER, text: expect.stringContaining('<hello>') });
    expect(wire.mock.calls[0][2]).not.toHaveProperty('parse_mode');
    expect(f.store.claimDelivery.mock.invocationCallOrder[0]).toBeLessThan(wire.mock.invocationCallOrder[0]);
  });

  it('rejects reuse of a client identifier for different text', async () => {
    const f = fixture(); const id = randomUUID(); await f.service.sendMessage(TOKEN, id, 'First');
    await expect(f.service.sendMessage(TOKEN, id, 'Different')).rejects.toBeInstanceOf(ConflictException);
    expect(wire).toHaveBeenCalledTimes(1);
  });

  it.each([
    () => Promise.reject(new Error('Unknown wire outcome')),
    () => Promise.resolve({ status: 500, body: '{"ok":false}' }),
    () => Promise.resolve({ status: 200, body: 'not JSON' }),
    () => Promise.resolve({ status: 200, body: '{"ok":true,"result":{}}' }),
  ])('does not retry unknown outcomes', async (response) => {
    const f = fixture(); const id = randomUUID(); wire.mockImplementation(response);
    expect((await f.service.sendMessage(TOKEN, id, 'Hello')).message.deliveryStatus).toBe('unknown');
    expect((await f.service.sendMessage(TOKEN, id, 'Hello')).message.deliveryStatus).toBe('unknown');
    expect(wire).toHaveBeenCalledTimes(1);
  });

  it('does not retry a known Telegram refusal', async () => {
    const f = fixture(); const id = randomUUID(); wire.mockResolvedValue({ status: 403, body: '{"ok":false}' });
    expect((await f.service.sendMessage(TOKEN, id, 'Hello')).message.deliveryStatus).toBe('failed');
    await f.service.sendMessage(TOKEN, id, 'Hello'); expect(wire).toHaveBeenCalledTimes(1);
  });

  it('never retries a send whose receipt could not be persisted', async () => {
    const f = fixture(); const id = randomUUID(); f.store.finishDelivery.mockRejectedValue(new Error('DB result unknown'));
    const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      expect((await f.service.sendMessage(TOKEN, id, 'Hello')).message.deliveryStatus).toBe('unknown');
      await f.service.sendMessage(TOKEN, id, 'Hello'); expect(wire).toHaveBeenCalledTimes(1);
    } finally { warning.mockRestore(); }
  });

  it('issues a hashed expiring binding link without sending to the operator', async () => {
    const f = fixture(false); const link = await f.service.issueOperatorLink(); const raw = link.deepLink.split('support_')[1];
    expect(raw).toHaveLength(48); expect(f.store.issueLink.mock.calls[0][0]).toBe(supportTokenHash(raw));
    expect(f.store.issueLink.mock.calls[0][1].getTime()).toBeGreaterThan(Date.now()); expect(wire).not.toHaveBeenCalled();
  });

  it('binds only the expected operator in their private chat, once', async () => {
    const f = fixture(false); const link = await f.service.issueOperatorLink(); const payload = link.deepLink.split('start=')[1];
    await f.service.handleOperatorStart(payload, { chatId: USER, telegramUserId: USER, username: 'other' });
    expect(f.store.consumeLink).not.toHaveBeenCalled();
    await f.service.handleOperatorStart(payload, { chatId: '-1001', telegramUserId: USER, username: 'love_manager_msk' });
    expect(f.store.consumeLink).not.toHaveBeenCalled();
    expect(await f.service.handleOperatorStart(payload, { chatId: USER, telegramUserId: USER, username: 'Love_Manager_Msk' })).toContain('подключена');
    expect(await f.service.handleOperatorStart(payload, { chatId: USER, telegramUserId: USER, username: 'love_manager_msk' })).toContain('уже использована');
    expect(await f.service.handleOperatorStart('contact_other', { chatId: USER, telegramUserId: USER })).toBeNull();
  });

  it('accepts replies by bound numeric identity after username changes and deduplicates updates', async () => {
    const f = fixture(); await f.service.sendMessage(TOKEN, randomUUID(), 'Hello');
    const update = { telegramUserId: USER, chatId: USER, replyToMessageId: 88, text: 'Reply', updateId: 123, username: 'renamed' };
    expect(await f.service.handleOperatorReply(update)).toBe(true);
    expect(await f.service.handleOperatorReply(update)).toBe(true);
    expect([...f.rows.values()].filter((row) => row.sender === 'operator')).toHaveLength(1);
    const history = await f.service.getMessages(TOKEN);
    expect(history.messages[1]).toMatchObject({ sender: 'operator', text: 'Reply', deliveryStatus: 'none' });
    expect(JSON.stringify(history.messages)).not.toContain('telegram');
  });

  it('rejects foreign identities, group messages and arbitrary reply IDs', async () => {
    const f = fixture(); await f.service.sendMessage(TOKEN, randomUUID(), 'Hello');
    const update = { telegramUserId: USER, chatId: USER, replyToMessageId: 88, text: 'Reply', updateId: 123 };
    expect(await f.service.handleOperatorReply({ ...update, telegramUserId: '111111111', chatId: '111111111' })).toBe(false);
    expect(await f.service.handleOperatorReply({ ...update, chatId: '-1001' })).toBe(false);
    expect(await f.service.handleOperatorReply({ ...update, replyToMessageId: 999 })).toBe(false);
    expect(f.store.operatorReply).not.toHaveBeenCalled();
  });

  it('projects only public support fields', () => {
    const projected = publicSupportMessage({ id: 'm', threadId: 'private-thread', content: 'hello', sender: 'visitor', deliveryStatus: 'sending', createdAt: new Date(0), clientMessageId: null, tokenHash: 'secret', telegramChatId: USER } as any);
    expect(projected).toEqual({ id: 'm', clientMessageId: null, sender: 'visitor', text: 'hello', createdAt: new Date(0).toISOString(), deliveryStatus: 'unknown' });
  });
});

describe('Support chat HTTP boundaries', () => {
  it.each(['https://evil.example', 'null', undefined, 'https://mymuseclub.com.evil.example', 'http://mymuseclub.com', 'https://mymuseclub.com/', 'http://localhost:3001'])('denies foreign, missing or local production origin %s', (origin) => {
    expect(() => assertSupportOrigin(origin, true, 'https://evil.example')).toThrow();
  });
  it('allows only exact production and bounded local development origins', () => {
    expect(() => assertSupportOrigin('https://mymuseclub.com', true)).not.toThrow();
    expect(() => assertSupportOrigin('http://127.0.0.1:3001', false)).not.toThrow();
    expect(() => assertSupportOrigin('http://localhost:5173', false, 'http://localhost:5173')).not.toThrow();
    expect(() => assertSupportOrigin('https://evil.example', false, 'https://evil.example')).toThrow();
  });
  it('rejects duplicate or malformed cookies, never accepts a foreign cookie name', () => {
    expect(readSupportCookie(`other=123; __Host-mymuse_support=${TOKEN}`, '__Host-mymuse_support')).toBe(TOKEN);
    expect(readSupportCookie(`__Host-mymuse_support=${TOKEN}; __Host-mymuse_support=${TOKEN}`, '__Host-mymuse_support')).toBeUndefined();
    expect(readSupportCookie(`__Host-mymuse_support=${TOKEN}%00`, '__Host-mymuse_support')).toBeUndefined();
    expect(readSupportCookie(`mymuse_support=${TOKEN}`, '__Host-mymuse_support')).toBeUndefined();
    expect(supportCookieName(true)).toBe('__Host-mymuse_support');
  });
  it('sets only an HttpOnly secure host cookie and does not return the raw token', async () => {
    const f = fixture(); const controller = new SupportChatController(f.service, f.config);
    const response = { cookie: jest.fn() };
    const result = await controller.session({ headers: { origin: 'https://mymuseclub.com' } } as any, response as any);
    expect(result).not.toHaveProperty('token');
    expect(response.cookie).toHaveBeenCalledWith('__Host-mymuse_support', expect.stringMatching(/^[a-f0-9]{48}$/), expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'strict', path: '/' }));
  });
  it('requires admin role metadata on the binding endpoint and never broadens existing message guards', () => {
    expect(Reflect.getMetadata(ROLES_KEY, SupportChatController.prototype.operatorLink)).toEqual([Role.ADMIN]);
    expect(Reflect.getMetadata('__guards__', SupportChatController.prototype.operatorLink)).toHaveLength(2);
  });
});
