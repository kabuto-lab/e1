import { BadRequestException, ConflictException, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID } from 'node:crypto';
import { requestTelegramApi } from '../notifications/telegram-http.util';
import { SupportChatService, publicSupportMessage, supportTokenHash } from './support-chat.service';
import { SupportChatStore } from './support-chat.store';
import { assertSupportOrigin, readSupportCookie, supportCookieName, SupportChatController } from './support-chat.controller';
import { ROLES_KEY, Role } from '../auth/guards/roles.guard';
import { issueSupportOperatorToken, SUPPORT_OPERATOR_TOKEN_SECONDS, verifySupportInitData, verifySupportOperatorToken } from './support-operator-auth';
import { SupportOperatorGuard } from './support-operator.guard';

jest.mock('../notifications/telegram-http.util', () => ({ requestTelegramApi: jest.fn() }));

const TOKEN = 'a'.repeat(48);
const USER = '123456789';
const BOT = '987654321:test-only-not-a-real-token';

function signedInitData(overrides: Record<string, string> = {}, botToken = BOT) {
  const fields: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: Number(USER), username: 'love_manager_msk', first_name: 'Оператор' }), ...overrides };
  const data = Object.keys(fields).sort().map((name) => `${name}=${fields[name]}`).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(botToken).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', key).update(data).digest('hex') }).toString();
}

function fixture(bound = true) {
  const rows = new Map<string, any>();
  const thread = { id: randomUUID(), tokenHash: supportTokenHash(TOKEN), expiresAt: new Date(Date.now() + 100000), createdAt: new Date(), updatedAt: new Date() };
  const operator: any = { id: 1, expectedUsername: 'love_manager_msk', telegramUserId: bound ? USER : null, boundAt: bound ? new Date() : null, linkTokenHash: null, linkExpiresAt: null };
  const store = {
    operator: jest.fn(async () => ({ ...operator })),
    ready: jest.fn(async () => true),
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
    listThreads: jest.fn(async () => [] as any[]),
    operatorThread: jest.fn(async () => null as any),
    operatorMessages: jest.fn(async () => [] as any[]),
    sendOperatorMessage: jest.fn(async () => null as any),
    readOperatorMessages: jest.fn(async () => 0),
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

  it('accepts guest support before binding and reports the operator connection honestly', async () => {
    const f = fixture(false);
    expect(await f.service.getPublicStatus()).toEqual({ available: true, operatorConnected: false });
    expect(await f.service.openSession()).toMatchObject({ available: true, operatorConnected: false, messages: [] });
    expect(f.store.createThread).toHaveBeenCalled();
    f.operator.boundAt = new Date(); f.operator.telegramUserId = '-100123';
    expect((await f.service.getPublicStatus()).operatorConnected).toBe(false);
  });

  it('falls back safely when the support schema is not installed', async () => {
    const f = fixture(); f.store.ready.mockRejectedValue(new Error('database connection details must not be logged'));
    const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try { expect((await f.service.getPublicStatus()).available).toBe(false); expect(warning).toHaveBeenCalledWith('Support chat unavailable; check schema and database health.'); }
    finally { warning.mockRestore(); }
  });

  it('keeps on-site support available even when the Telegram operator binding names another account', async () => {
    const f = fixture(); f.operator.expectedUsername = 'another_operator';
    expect(await f.service.getPublicStatus()).toEqual({ available: true, operatorConnected: true });
    const sent = await f.service.sendMessage(TOKEN, randomUUID(), 'Hello');
    expect(sent.available).toBe(true);
    expect(sent.message.text).toBe('Hello');
    expect(f.store.visitorMessage).toHaveBeenCalled();
  });

  it('serves on-site visitors and staff replies without TELEGRAM_BOT_TOKEN at all', async () => {
    const f = fixture(); (f.config as unknown as { get: (key: string) => string | undefined }).get = () => undefined;
    expect(await f.service.getPublicStatus()).toEqual({ available: true, operatorConnected: false });
    const opened = await f.service.openSession();
    expect(opened.token).toMatch(/^[a-f0-9]{48}$/);
    const sent = await f.service.sendMessage(TOKEN, randomUUID(), 'Нужна помощь');
    expect(sent.available).toBe(true);
    expect(sent.message.deliveryStatus).toBe('pending');
    expect(wire).not.toHaveBeenCalled();

    (f.store as any).sendOperatorMessage = jest.fn().mockResolvedValue({
      id: randomUUID(), clientMessageId: randomUUID(), sender: 'operator', content: 'Здравствуйте!', createdAt: new Date(), deliveryStatus: 'none',
    });
    (f.store as any).readOperatorMessages = jest.fn().mockResolvedValue(0);
    (f.store as any).unreadTotal = jest.fn().mockResolvedValue(3);
    const reply = await f.service.staffSend('staff-1', 'admin@mymuse.local', f.thread.id, randomUUID(), 'Здравствуйте!');
    expect(reply.message.sender).toBe('operator');
    expect((f.store as any).sendOperatorMessage).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'staff-1', revision: 'staff' }), f.thread.id, expect.any(String), 'Здравствуйте!', { skipOperatorLock: true },
    );
    expect(await f.service.staffUnreadCount()).toEqual({ count: 3 });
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

  it('keeps unbound guest messages pending without Telegram calls and rejects expired sessions', async () => {
    const f = fixture(false); expect((await f.service.sendMessage(TOKEN, randomUUID(), 'Hello')).message.deliveryStatus).toBe('pending');
    f.thread.expiresAt = new Date(0); await expect(f.service.getMessages(TOKEN)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(wire).not.toHaveBeenCalled();
  });

  it('fails closed when the additive inbox schema is missing', async () => {
    const f = fixture(); f.store.ready.mockRejectedValue(new Error('missing column'));
    expect(await f.service.getPublicStatus()).toMatchObject({ available: false, operatorConnected: false });
    expect((await f.service.openSession()).token).toBeUndefined();
  });

  it('sets only the own cookie session name, trims it, and does not change thread activity', async () => {
    const f = fixture(); expect((await f.service.openSession(TOKEN, '  Мария  ')).visitorName).toBe('Мария');
    expect(f.store.extendThread).toHaveBeenCalledWith(f.thread.id, expect.any(Date), 'Мария');
    await expect(f.service.openSession(TOKEN, 'a\nname')).rejects.toBeInstanceOf(BadRequestException);
    await expect(f.service.openSession(TOKEN, 'a'.repeat(81))).rejects.toBeInstanceOf(BadRequestException);
    expect(f.store.createThread).not.toHaveBeenCalled();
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
  it('allows explicitly listed dev tunnel origins and wildcards from ALLOWED_ORIGINS only outside production', () => {
    const extra = ['https://15f4-31-130-130-17.ngrok-free.app', 'https://*.ngrok.app', 'not a url'];
    expect(() => assertSupportOrigin('https://15f4-31-130-130-17.ngrok-free.app', false, undefined, extra)).not.toThrow();
    expect(() => assertSupportOrigin('https://new-tunnel.ngrok.app', false, undefined, extra)).not.toThrow();
    expect(() => assertSupportOrigin('https://other.ngrok-free.app', false, undefined, extra)).toThrow();
    expect(() => assertSupportOrigin('https://new-tunnel.ngrok.app', true, undefined, extra)).toThrow();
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

  it('requires the dedicated support guard on every operator data route', async () => {
    for (const method of ['operatorThreads', 'operatorHistory', 'operatorSend', 'operatorRead']) {
      expect(Reflect.getMetadata('__guards__', (SupportChatController.prototype as any)[method])).toEqual([SupportOperatorGuard]);
    }
    const f = fixture(); const guard = new SupportOperatorGuard(f.service);
    await expect(guard.canActivate({ switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }) } as any)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('Support Mini App operator authentication', () => {
  it('accepts a real WebAppData HMAC only for the currently bound numeric operator', async () => {
    const f = fixture(); const auth = await f.service.authenticateOperator(signedInitData());
    expect(auth.operator).toEqual({ displayName: 'Оператор', username: 'love_manager_msk' });
    expect(verifySupportOperatorToken('Bearer ' + auth.accessToken, BOT)).toMatchObject({ sub: USER, revision: String(f.operator.boundAt.getTime()) });
    f.operator.telegramUserId = '111111111';
    await expect(f.service.authenticateOperator(signedInitData())).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(f.service.requireOperator('Bearer ' + auth.accessToken)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('bounds a long signed Telegram display name to the public frontend limit', async () => {
    const f = fixture();
    const auth = await f.service.authenticateOperator(signedInitData({ user: JSON.stringify({ id: Number(USER), username: 'love_manager_msk', first_name: 'Я'.repeat(128), last_name: 'Ф'.repeat(128) }) }));
    expect(auth.operator.displayName).toHaveLength(120);
    expect(verifySupportOperatorToken('Bearer ' + auth.accessToken, BOT).displayName).toBe(auth.operator.displayName);
  });

  it.each([
    () => signedInitData({}, '987654322:wrong-bot'),
    () => signedInitData({ auth_date: String(Math.floor(Date.now() / 1000) + 60) }),
    () => signedInitData({ auth_date: String(Math.floor(Date.now() / 1000) - 7201) }),
    () => signedInitData({ auth_date: '1e10' }),
    () => signedInitData({ user: '{bad-json' }),
    () => signedInitData({ user: JSON.stringify({ id: Number(USER), username: 'other', first_name: 'Other' }) }),
    () => signedInitData({ user: JSON.stringify({ id: USER, username: 'love_manager_msk', first_name: 'Operator' }) }),
    () => signedInitData() + '&auth_date=1',
    () => signedInitData() + '&%75ser=other',
    () => signedInitData() + '&hash=' + 'a'.repeat(64),
    () => signedInitData().replace('auth_date=', 'auth_date=%ZZ'),
    () => signedInitData().replace('auth_date=', 'auth_date=0'),
  ])('rejects wrong bot, duplicate, malformed, stale or future initData', (data) => {
    expect(() => verifySupportInitData(data(), BOT)).toThrow(UnauthorizedException);
  });

  it('rejects unbound identities and revokes even same-user tokens when binding revision changes', async () => {
    const f = fixture(false); await expect(f.service.authenticateOperator(signedInitData())).rejects.toBeInstanceOf(UnauthorizedException);
    f.operator.telegramUserId = USER; f.operator.boundAt = new Date();
    const auth = await f.service.authenticateOperator(signedInitData());
    f.operator.boundAt = new Date(f.operator.boundAt.getTime() + 1);
    await expect(f.service.operatorSend('Bearer ' + auth.accessToken, f.thread.id, randomUUID(), 'Reply')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.store.sendOperatorMessage).not.toHaveBeenCalled();
    await expect(f.service.operatorRead('Bearer ' + auth.accessToken, f.thread.id, [])).rejects.toBeInstanceOf(UnauthorizedException);
    expect(f.store.readOperatorMessages).not.toHaveBeenCalled();
  });

  it('uses a separate bearer key and purpose and expires without accepting ordinary account tokens', () => {
    const now = 1800000000000;
    const identity = { sub: USER, revision: '1800000000000', username: 'love_manager_msk', displayName: 'Operator' };
    const issued = issueSupportOperatorToken(identity, BOT, now);
    expect(() => verifySupportOperatorToken('Bearer ' + issued.accessToken, BOT, now + SUPPORT_OPERATOR_TOKEN_SECONDS * 1000)).toThrow(UnauthorizedException);
    expect(() => verifySupportOperatorToken('Bearer ' + issued.accessToken, BOT + 'other', now)).toThrow(UnauthorizedException);
    const payload = Buffer.from(JSON.stringify({ sub: USER, role: 'admin', exp: now / 1000 + 1000 })).toString('base64url');
    const unsigned = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url') + '.' + payload;
    const ordinary = unsigned + '.' + createHmac('sha256', BOT).update(unsigned).digest('base64url');
    expect(() => verifySupportOperatorToken('Bearer ' + ordinary, BOT, now)).toThrow(UnauthorizedException);
    expect(() => verifySupportOperatorToken(issued.accessToken, BOT, now)).toThrow(UnauthorizedException);
  });

  it('paginates inbox and history without returning routing secrets; read receipts use only explicit IDs', async () => {
    const f = fixture(); const auth = await f.service.authenticateOperator(signedInitData()); const bearer = 'Bearer ' + auth.accessToken;
    const message = { id: randomUUID(), clientMessageId: null, sender: 'visitor', content: 'Hello', createdAt: new Date(), deliveryStatus: 'pending', telegramChatId: 'private' };
    const row = { id: f.thread.id, visitorName: null, updatedAt: new Date(), activityCursor: '2026-12-02 12:34:56.123456+00', unreadCount: 2, lastMessage: message, tokenHash: 'secret' };
    f.store.listThreads.mockResolvedValue([row, { ...row, id: randomUUID() }]);
    const first = await f.service.operatorThreads(bearer, '1', undefined, 'Гость');
    expect(first.items).toHaveLength(1); expect(first.items[0].displayName).toBe('Гость ' + f.thread.id.slice(0, 8));
    expect(JSON.stringify(first)).not.toMatch(/tokenHash|telegramChatId|activityCursor/);
    await f.service.operatorThreads(bearer, '1', first.nextCursor!);
    expect(f.store.listThreads).toHaveBeenLastCalledWith(1, { at: row.activityCursor, id: row.id }, undefined);
    f.store.operatorThread.mockResolvedValue(row); f.store.operatorMessages.mockResolvedValue([message, { ...message, id: randomUUID() }]);
    const history = await f.service.operatorHistory(bearer, f.thread.id, undefined, '1');
    expect(history.nextBefore).toBe(message.id); expect(history.messages).toHaveLength(1);
    await f.service.operatorRead(bearer, f.thread.id, [message.id, message.id]);
    expect(f.store.readOperatorMessages).toHaveBeenCalledWith(expect.objectContaining({ sub: USER }), f.thread.id, [message.id]);
    await expect(f.service.operatorRead(bearer, f.thread.id, Array(101).fill(message.id))).rejects.toBeInstanceOf(BadRequestException);
    await expect(f.service.operatorThreads(bearer, '1', 'invalid')).rejects.toBeInstanceOf(BadRequestException);
    for (const at of ['2026-02-31T12:00:00Z', '2026-12-02T24:00:00Z', '2026-12-02T12:00:00+15:00']) {
      const badCursor = Buffer.from(JSON.stringify({ at, id: f.thread.id })).toString('base64url');
      await expect(f.service.operatorThreads(bearer, '1', badCursor)).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('exposes a fixed Mini App button only for a valid bound private numeric operator', async () => {
    const f = fixture();
    expect(await f.service.operatorAppFor({ chatId: USER, telegramUserId: USER })).toEqual({ chatId: USER, text: 'Диалоги MyMuse', url: 'https://mymuseclub.com/support/operator' });
    expect(await f.service.operatorAppFor({ chatId: '111111111', telegramUserId: '111111111', username: 'love_manager_msk' })).toBeNull();
    expect(await f.service.operatorAppFor({ chatId: '-1001', telegramUserId: USER })).toBeNull();
    f.operator.boundAt = null; expect(await f.service.operatorAppFor()).toBeNull();
  });
});
