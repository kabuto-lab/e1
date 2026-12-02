import { randomUUID } from 'node:crypto';
import { PgDialect } from 'drizzle-orm/pg-core';
import { SupportChatStore } from './support-chat.store';
import type { OperatorIdentity } from './support-operator-auth';

describe('SupportChatStore PostgreSQL parameter boundary', () => {
  it('encodes bearer expiry as timestamptz text on both send and displayed-message read paths', async () => {
    const dialect = new PgDialect();
    const threadId = randomUUID(); const clientId = randomUUID();
    const message = { id: randomUUID(), threadId, clientMessageId: clientId, content: 'Reply', sender: 'operator', deliveryStatus: 'none', createdAt: new Date() };
    const identity: OperatorIdentity = { sub: '123456789', revision: '1800000000000', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 600, username: 'love_manager_msk', displayName: 'Operator' };
    const statements: { sql: string; params: unknown[] }[] = [];
    const tx = {
      execute: jest.fn(async (statement) => {
        const query = dialect.sqlToQuery(statement);
        statements.push(query);
        // postgres-js treats parameters in these raw statements as strings. A raw Date
        // passes TypeScript and fails only at the actual transport serializer.
        for (const parameter of query.params) expect(parameter).not.toBeInstanceOf(Date);
        if (query.sql.includes(' AS active')) return [{ active: true, valid: true }];
        if (query.sql.includes('count(*)::int')) return [{ count: 2 }];
        return [{ id: message.id }];
      }),
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [message] }) }) }),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
    };
    const store = new SupportChatStore({ transaction: async (run) => run(tx) });
    expect(await store.sendOperatorMessage(identity, threadId, clientId, 'Reply')).toEqual(message);
    expect(await store.readOperatorMessages(identity, threadId, [randomUUID()])).toBe(2);
    const expiry = new Date(identity.exp * 1000).toISOString();
    const expiryQueries = statements.filter((query) => query.params.includes(expiry));
    expect(expiryQueries).toHaveLength(4);
    for (const query of expiryQueries) expect(query.sql).toContain('::timestamptz');
  });
});
