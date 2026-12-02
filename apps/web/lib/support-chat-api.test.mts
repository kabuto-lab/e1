import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSupportChatClient, isPublicSupportRoute, serializeSupportSession, SUPPORT_CHAT_TELEGRAM, SupportChatError, supportAttempt } from './support-chat-api.ts';

const id = 'a4d5fcee-5f5c-431c-b213-5f19862d6bc9';
const messageId = 'c48b590b-206e-434d-85ce-fbc4ec83c4e6';
const accepted = { id: messageId, clientMessageId: id, sender: 'visitor', text: 'Нужна помощь', createdAt: '2026-12-02T09:00:00.000Z', deliveryStatus: 'sent' };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const mock = (callback: (path: string, init?: RequestInit) => Promise<Response>) => callback as typeof fetch;

test('public support sends only fixed same-origin requests and no account credentials', async () => {
  const calls: { path: string; init?: RequestInit }[] = [];
  const api = createSupportChatClient(mock(async (path, init) => { calls.push({ path, init }); return json({ available: true, telegramHref: SUPPORT_CHAT_TELEGRAM }); }));
  await api.status();
  assert.equal(calls[0].path, '/api/support-chat/status');
  assert.equal(calls[0].init?.credentials, 'same-origin');
  assert.equal(calls[0].init?.mode, 'same-origin');
  assert.equal(calls[0].init?.cache, 'no-store');
  assert.equal(new Headers(calls[0].init?.headers).get('authorization'), null);
  assert.equal(calls[0].init?.method, 'GET');
});

test('opening a guest session posts an empty JSON object and keeps HttpOnly-cookie handling in the browser', async () => {
  let init: RequestInit | undefined;
  const api = createSupportChatClient(mock(async (path, options) => { assert.equal(path, '/api/support-chat/session'); init = options; return json({ available: true, messages: [] }); }));
  assert.deepEqual((await api.session()).messages, []);
  assert.equal(init?.method, 'POST');
  assert.equal(init?.body, '{}');
  assert.equal(new Headers(init?.headers).get('cookie'), null);
});

test('a configured support destination cannot be replaced by an arbitrary response URL', async () => {
  const api = createSupportChatClient(mock(async () => json({ available: false, telegramHref: 'https://evil.invalid/steal' })));
  assert.deepEqual(await api.status(), { available: false, telegramHref: SUPPORT_CHAT_TELEGRAM });
});

test('a persisted visitor message is returned with its stable client identity', async () => {
  const api = createSupportChatClient(mock(async () => json({ available: true, message: accepted })));
  const result = await api.send({ clientMessageId: id, text: accepted.text });
  assert.deepEqual(result.message, accepted);
});

test('network uncertainty never triggers an automatic resend', async () => {
  let attempts = 0;
  const api = createSupportChatClient(mock(async () => { attempts += 1; throw new TypeError('network unavailable'); }));
  await assert.rejects(api.send({ clientMessageId: id, text: accepted.text }), SupportChatError);
  assert.equal(attempts, 1);
});

test('an explicit retry keeps the original clientMessageId and exact payload', async () => {
  const bodies: unknown[] = [];
  const api = createSupportChatClient(mock(async (_path, init) => { bodies.push(JSON.parse(String(init?.body))); if (bodies.length === 1) throw new TypeError('response lost'); return json({ available: true, message: accepted }); }));
  const attempt = supportAttempt('  Нужна помощь  ', null, () => id);
  await assert.rejects(api.send(attempt));
  await api.send(supportAttempt(accepted.text, attempt, () => { throw Error('A retry must not generate a new identity'); }));
  assert.deepEqual(bodies, [attempt, attempt]);
});

test('a pending unknown message cannot be silently edited into a different request', () => {
  const attempt = supportAttempt(accepted.text, null, () => id);
  assert.throws(() => supportAttempt('Другой текст', attempt, () => id), (error: unknown) => error instanceof SupportChatError && error.status === 409);
});

test('empty, oversized and invalid-identity input is rejected before fetching', async () => {
  let calls = 0;
  const api = createSupportChatClient(mock(async () => { calls += 1; return json({}); }));
  assert.throws(() => supportAttempt(' ', null, () => id));
  assert.throws(() => supportAttempt('a'.repeat(2001), null, () => id));
  await assert.rejects(api.send({ clientMessageId: 'not-an-id', text: 'test' }));
  assert.equal(calls, 0);
});

test('messages retain unknown delivery as uncertainty instead of claiming Telegram delivery', async () => {
  const api = createSupportChatClient(mock(async () => json({ available: true, messages: [{ ...accepted, deliveryStatus: 'unknown' }] })));
  assert.equal((await api.messages()).messages[0].deliveryStatus, 'unknown');
});

test('foreign sender roles and malformed message shapes are not rendered', async () => {
  for (const bad of [{ ...accepted, sender: 'administrator' }, { ...accepted, id: '../secret' }, { ...accepted, createdAt: 'invalid' }, { ...accepted, deliveryStatus: 'delivered_forever' }]) {
    const api = createSupportChatClient(mock(async () => json({ available: true, messages: [bad] })));
    await assert.rejects(api.messages(), SupportChatError);
  }
});

test('HTML errors and unknown server response bodies never become user-visible diagnostic text', async () => {
  const api = createSupportChatClient(mock(async () => new Response('<html>password=do-not-show</html>', { status: 500 })));
  await assert.rejects(api.messages(), (error: unknown) => error instanceof SupportChatError && error.status === 500 && !error.message.includes('password'));
  const broken = createSupportChatClient(mock(async () => new Response('<html>proxy failure</html>')));
  await assert.rejects(broken.messages(), SupportChatError);
});

test('expired session and request throttling have actionable fixed explanations', async () => {
  for (const code of [401, 429]) {
    const api = createSupportChatClient(mock(async () => json({ message: 'private raw error' }, code)));
    await assert.rejects(api.messages(), (error: unknown) => error instanceof SupportChatError && error.status === code && !error.message.includes('private'));
  }
});

test('bounded history rejects unexpectedly large responses', async () => {
  const api = createSupportChatClient(mock(async () => json({ available: true, messages: Array.from({ length: 101 }, () => accepted) })));
  await assert.rejects(api.messages(), SupportChatError);
});

test('the current public route is not mistaken for the private model cabinet', () => {
  for (const route of ['/', '/models', '/models/anna', '/login', '/contacts']) assert.equal(isPublicSupportRoute(route), true, route);
  for (const route of ['/dashboard', '/dashboard/messages', '/model/messages', '/cabinet', '/admin-login', '/support/operator', '/support/operator/thread']) assert.equal(isPublicSupportRoute(route), false, route);
});

test('guest name update posts only a trimmed name and preserves cookie-only session authority', async () => {
  let body: unknown; let options: RequestInit | undefined;
  const api = createSupportChatClient(mock(async (path, init) => { assert.equal(path, '/api/support-chat/session'); options = init; body = JSON.parse(String(init?.body)); return json({ available: true, operatorConnected: false, visitorName: 'Анна', messages: [] }); }));
  const result = await api.setName('  Анна  ');
  assert.deepEqual(body, { name: 'Анна' }); assert.equal(result.visitorName, 'Анна'); assert.equal(result.operatorConnected, false);
  assert.equal(options?.credentials, 'same-origin'); assert.equal(new Headers(options?.headers).get('authorization'), null);
});

test('invalid names are rejected locally without session creation or identity parameters', async () => {
  let calls = 0; const api = createSupportChatClient(mock(async () => { calls++; return json({}); }));
  for (const name of ['', 'a'.repeat(81), 'Имя\nДругое', 'Имя\u0000']) await assert.rejects(api.setName(name));
  assert.equal(calls, 0);
});

test('guest names and messages are masked from session replay while existing goals remain content-free', () => {
  const source = readFileSync(new URL('../components/SupportChatWidget.tsx', import.meta.url), 'utf8');
  assert.match(source, /className=\{`\$\{styles\.widget\} ym-hide-content`\}/);
  for (const tag of source.matchAll(/<(?:input|textarea)\b[^>]+>/g)) assert.match(tag[0], /className="ym-disable-keys"/);
  assert.match(source, /ymGoal\('support_message_sent', \{ channel: 'website' \}\)/);
  assert.doesNotMatch(source, /ymGoal\([^\n]*(?:\.text|visitorName|draft)/);
});

test('closing the widget propagates cancellation to the network request', async () => {
  const api = createSupportChatClient(mock(async (_path, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  })));
  const controller = new AbortController();
  const result = api.messages(controller.signal);
  controller.abort();
  await assert.rejects(result, (error: unknown) => error instanceof Error && error.name === 'AbortError');
});

test('concurrent opens share one cookie bootstrap and only restart after it settles', async () => {
  let calls = 0;
  let resolve!: (value: { available: boolean; telegramHref: string; messages: [] }) => void;
  const first = new Promise<{ available: boolean; telegramHref: string; messages: [] }>(done => { resolve = done; });
  const value = { available: true, telegramHref: SUPPORT_CHAT_TELEGRAM, messages: [] as [] };
  const open = serializeSupportSession(async () => { calls += 1; return calls === 1 ? first : value; });
  const a = open(); const b = open();
  assert.equal(a, b);
  await Promise.resolve();
  assert.equal(calls, 1);
  resolve(value); await a;
  await open(); assert.equal(calls, 2);
});

test('a failed bootstrap is released for a later explicit retry', async () => {
  let calls = 0;
  const open = serializeSupportSession(async () => { calls += 1; if (calls === 1) throw new SupportChatError('offline'); return { available: true, telegramHref: SUPPORT_CHAT_TELEGRAM, messages: [] }; });
  await assert.rejects(open());
  assert.equal((await open()).available, true);
  assert.equal(calls, 2);
});
