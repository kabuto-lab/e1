import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSupportOperatorClient, mergeOperatorMessages, mergeOperatorThreads, OperatorError, reconcileOperatorAttempt } from './support-operator-api.ts';

const id = 'a4d5fcee-5f5c-431c-b213-5f19862d6bc9';
const messageId = 'c48b590b-206e-434d-85ce-fbc4ec83c4e6';
const secondId = 'e48b590b-206e-434d-85ce-fbc4ec83c4e6';
const accepted = { id: messageId, clientMessageId: id, sender: 'operator' as const, text: 'Чем помочь?', createdAt: '2026-12-02T09:00:00.000Z', deliveryStatus: 'none' as const };
const summary = { id, visitorName: 'Анна', displayName: 'Анна', lastMessage: accepted, updatedAt: accepted.createdAt, unreadCount: 2 };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const mock = (callback: (path: string, init?: RequestInit) => Promise<Response>) => callback as typeof fetch;

test('operator auth sends only official initData to fixed same-origin API, without cookies', async () => {
  const calls: { path: string; init?: RequestInit }[] = [];
  const api = createSupportOperatorClient(mock(async (path, init) => { calls.push({ path, init }); return json({ accessToken: 'dedicated-bearer', expiresAt: '2026-12-02T10:00:00Z', operator: { displayName: 'Оператор', username: 'operator' } }); }));
  const result = await api.auth('signed-telegram-init-data');
  assert.equal(result.accessToken, 'dedicated-bearer');
  assert.equal(calls[0].path, '/api/support-chat/operator/auth');
  assert.equal(calls[0].init?.body, '{"initData":"signed-telegram-init-data"}');
  assert.equal(calls[0].init?.credentials, 'omit');
  assert.equal(calls[0].init?.mode, 'same-origin');
  assert.equal(calls[0].init?.cache, 'no-store');
  assert.equal(new Headers(calls[0].init?.headers).get('authorization'), null);
});

test('missing initData never causes a private request', async () => {
  let calls = 0;
  const api = createSupportOperatorClient(mock(async () => { calls++; return json({}); }));
  await assert.rejects(api.auth(''), OperatorError); assert.equal(calls, 0);
});

test('thread search and opaque pagination are encoded and carry only dedicated bearer', async () => {
  let path = ''; let init: RequestInit | undefined;
  const api = createSupportOperatorClient(mock(async (url, options) => { path = url; init = options; return json({ items: [summary], nextCursor: 'opaque+cursor' }); }));
  const page = await api.threads('operator-only', { q: ' Анна & Маша ', cursor: 'a/b?c=1' });
  const params = new URL(path, 'https://mymuseclub.com').searchParams;
  assert.equal(params.get('q'), 'Анна & Маша'); assert.equal(params.get('cursor'), 'a/b?c=1'); assert.equal(params.get('limit'), '30');
  assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer operator-only'); assert.equal(init?.credentials, 'omit');
  assert.equal(page.nextCursor, 'opaque+cursor'); assert.deepEqual(page.items[0], summary);
});

test('foreign transcript and malformed summaries/messages cannot appear in selected thread', async () => {
  const cases = [
    { thread: { ...summary, id: secondId }, messages: [accepted], nextBefore: null },
    { thread: summary, messages: [{ ...accepted, sender: 'admin' }], nextBefore: null },
    { thread: { ...summary, unreadCount: -1 }, messages: [], nextBefore: null },
    { thread: summary, messages: [accepted], nextBefore: '../secret' },
  ];
  for (const value of cases) {
    const api = createSupportOperatorClient(mock(async () => json(value)));
    await assert.rejects(api.messages('token', id), OperatorError);
  }
});

test('messages request retains chronological page and older cursor', async () => {
  const api = createSupportOperatorClient(mock(async path => {
    assert.equal(new URL(path, 'https://mymuseclub.com').searchParams.get('before'), secondId);
    return json({ thread: summary, messages: [accepted], nextBefore: messageId });
  }));
  assert.equal((await api.messages('token', id, { before: secondId })).nextBefore, messageId);
});

test('ambiguous send never retries automatically and explicit retry has identical UUID and text', async () => {
  const attempts: unknown[] = [];
  const api = createSupportOperatorClient(mock(async (_path, init) => {
    attempts.push(JSON.parse(String(init?.body)));
    if (attempts.length === 1) throw new TypeError('response lost');
    return json({ message: accepted });
  }));
  const attempt = { clientMessageId: id, text: accepted.text };
  await assert.rejects(api.send('token', id, attempt)); assert.equal(attempts.length, 1);
  assert.equal((await api.send('token', id, attempt)).id, messageId);
  assert.deepEqual(attempts, [attempt, attempt]);
});

test('accepted send must belong to this exact operator attempt', async () => {
  for (const value of [{ ...accepted, sender: 'visitor' }, { ...accepted, clientMessageId: secondId }, { ...accepted, text: 'Другой ответ' }]) {
    const api = createSupportOperatorClient(mock(async () => json({ message: value })));
    await assert.rejects(api.send('token', id, { clientMessageId: id, text: accepted.text }));
  }
});

test('read sends only explicitly displayed message IDs, deduplicated and bounded', async () => {
  let body: unknown;
  const api = createSupportOperatorClient(mock(async (path, init) => { assert.equal(path, `/api/support-chat/operator/threads/${id}/read`); body = JSON.parse(String(init?.body)); return json({ unreadCount: 1 }); }));
  assert.equal(await api.read('token', id, [messageId, messageId]), 1);
  assert.deepEqual(body, { messageIds: [messageId] });
  await assert.rejects(api.read('token', id, [])); await assert.rejects(api.read('token', id, Array(101).fill(messageId)));
});

test('cancellation of a changed selection propagates without rendering a server diagnostic', async () => {
  const api = createSupportOperatorClient(mock(async (_path, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  })));
  const controller = new AbortController(); const request = api.messages('token', id, { signal: controller.signal });
  controller.abort(); await assert.rejects(request, (error: unknown) => error instanceof Error && error.name === 'AbortError');
});

test('expired or denied binding and expired thread expose fixed recovery, never raw body', async () => {
  for (const status of [401, 403, 404, 429, 500]) {
    const api = createSupportOperatorClient(mock(async () => json({ private: 'do-not-display' }, status)));
    await assert.rejects(api.threads('token'), (error: unknown) => error instanceof OperatorError && error.status === status && !error.message.includes('do-not-display'));
  }
});

test('polling and older pages preserve loaded messages and reconcile by operator UUID plus text', () => {
  const older = { ...accepted, id: secondId, clientMessageId: secondId, createdAt: '2026-12-01T10:00:00Z' };
  const messages = mergeOperatorMessages([accepted], [older, accepted]);
  assert.deepEqual(messages.map(m => m.id), [secondId, messageId]);
  assert.equal(reconcileOperatorAttempt(messages, { clientMessageId: id, text: accepted.text })?.id, messageId);
  assert.equal(reconcileOperatorAttempt(messages, { clientMessageId: id, text: 'other' }), undefined);
  assert.equal(reconcileOperatorAttempt([{ ...accepted, sender: 'visitor' }], { clientMessageId: id, text: accepted.text }), undefined);
});

test('paginated list refresh deduplicates and sorts by activity without discarding older loaded threads', () => {
  const older = { ...summary, id: secondId, updatedAt: '2026-12-01T10:00:00Z' };
  const updated = { ...summary, unreadCount: 0 };
  assert.deepEqual(mergeOperatorThreads([older, summary], [updated]), [updated, older]);
});

test('invalid thread IDs and invalid message controls never reach the network', async () => {
  let calls = 0; const api = createSupportOperatorClient(mock(async () => { calls++; return json({}); }));
  await assert.rejects(api.messages('token', '../profile'));
  await assert.rejects(api.send('token', id, { clientMessageId: id, text: 'bad\u0000text' }));
  assert.equal(calls, 0);
});

test('operator names and transcripts are masked from session replay and input key capture', () => {
  const source = readFileSync(new URL('../components/SupportOperatorInbox.tsx', import.meta.url), 'utf8');
  assert.match(source, /<main className=\{`\$\{styles\.shell\} ym-hide-content`\}/);
  for (const tag of source.matchAll(/<(?:input|textarea)\b[^>]+>/g)) assert.match(tag[0], /className="ym-disable-keys"/);
  assert.doesNotMatch(source, /\bymGoal\(/);
});
