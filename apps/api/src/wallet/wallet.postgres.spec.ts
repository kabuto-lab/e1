import { BadRequestException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { walletAccounts, walletTopups, walletTransactions } from '@escort/db';
import { createTbankToken } from './tbank-token';
import { WalletService } from './wallet.service';

// The verifier/CI supplies SECURITY_TEST_DATABASE_URL; a wallet-only local fixture may override it.
// The suite creates and drops only its own random schema in an explicitly disposable loopback DB.
// No application DATABASE_URL, real bank terminal, or bank network request is used.
const databaseUrl = process.env.WALLET_TEST_DATABASE_URL || process.env.SECURITY_TEST_DATABASE_URL;
const postgresDescribe = databaseUrl ? describe : describe.skip;
const postgres = require('postgres');
const USER = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const PASSWORD = 'wallet-regression-test-only';

function safeDatabaseUrl(raw: string): string {
  try {
    const target = new URL(raw);
    if (['postgres:', 'postgresql:'].includes(target.protocol) && target.hostname === '127.0.0.1' &&
        ['/wallet_test', '/security_auth_test'].includes(target.pathname) && !target.search && !target.hash) return raw;
  } catch { /* Do not include an invalid URL, which may contain a password, in the error. */ }
  throw new Error('Only disposable loopback wallet_test/security_auth_test without URL options is permitted');
}

describe('wallet PostgreSQL fixture target guard', () => {
  it.each([
    'postgres://test:test@db.example.com/wallet_test',
    'postgres://test:test@localhost/wallet_test',
    'postgres://test:test@127.0.0.1/production',
    'postgres://test:test@127.0.0.1/security_auth_test?options=-csearch_path=public',
    'postgres://test:test@127.0.0.1/wallet_test#options',
    'https://127.0.0.1/wallet_test',
    'not-a-database-url',
  ])('rejects unsafe target %s before connecting', (target) => {
    expect(() => safeDatabaseUrl(target)).toThrow('Only disposable loopback');
  });
  it('accepts the existing CI security database and an explicit wallet fixture', () => {
    for (const name of ['wallet_test', 'security_auth_test']) {
      const target = `postgresql://test:test@127.0.0.1:55436/${name}`;
      expect(safeDatabaseUrl(target)).toBe(target);
    }
  });
});

postgresDescribe('WalletService with PostgreSQL row locks', () => {
  const schema = `wallet_test_${randomUUID().replace(/-/g, '')}`;
  let admin: any;
  let client: any;
  let db: any;
  let service: WalletService;

  function notification(orderId: string, overrides: Record<string, unknown> = {}) {
    const body = { TerminalKey: 'test-terminal', OrderId: orderId, Success: true,
      Status: 'CONFIRMED', PaymentId: '555', Amount: 100000, ...overrides };
    return { ...body, Token: createTbankToken(body, PASSWORD) };
  }

  function initResponse(request: any, overrides: Record<string, unknown> = {}): Response {
    return { ok: true, json: async () => ({ Success: true, ErrorCode: '0',
      TerminalKey: request.TerminalKey, OrderId: request.OrderId, Amount: request.Amount,
      PaymentId: '555', PaymentURL: 'https://test.invalid/payment/555', ...overrides }) } as Response;
  }

  async function topup() {
    const created = await service.createTopup(USER, 100000);
    const [row] = await db.select().from(walletTopups).where(eq(walletTopups.id, created.topupId));
    return row;
  }

  async function currentTopup(id: string) {
    const [row] = await db.select().from(walletTopups).where(eq(walletTopups.id, id));
    return row;
  }

  async function balance(user = USER) {
    const [row] = await db.select().from(walletAccounts).where(eq(walletAccounts.userId, user));
    return row?.balanceKopecks ?? 0;
  }

  async function debit(key: string, type: 'placement_charge' | 'hour_package_purchase' | 'boost_charge' = 'placement_charge', user = USER) {
    return db.transaction((tx: any) => service.debit({ tx, userId: user, type,
      amountKopecks: 1000, hourDelta: type === 'hour_package_purchase' ? 24 : 0,
      idempotencyKey: key, description: 'Wallet regression test' }));
  }

  beforeAll(async () => {
    const target = safeDatabaseUrl(databaseUrl!);
    admin = postgres(target, { max: 1, connect_timeout: 5, onnotice: () => undefined });
    await admin.unsafe(`CREATE SCHEMA "${schema}"`);
    client = postgres(target, { max: 12, connect_timeout: 5,
      connection: { search_path: schema }, onnotice: () => undefined });
    await client.unsafe('CREATE TABLE users (id uuid PRIMARY KEY)');
    for (const migration of ['0063_wallet.sql', '0067_hour_bank.sql', '0073_direct_placement_packages.sql']) {
      await client.unsafe(readFileSync(resolve(__dirname, '../../../../packages/db/drizzle', migration), 'utf8'));
    }
    db = drizzle(client);
    const env: Record<string, string> = { TBANK_TERMINAL_KEY: 'test-terminal', TBANK_PASSWORD: PASSWORD, NODE_ENV: 'production' };
    service = new WalletService(db, { get: (key: string) => env[key] } as ConfigService);
  }, 30_000);

  beforeEach(async () => {
    await client.unsafe('TRUNCATE wallet_transactions, wallet_topups, wallet_accounts, users CASCADE');
    await client.unsafe(`INSERT INTO users (id) VALUES ('${USER}'), ('${OTHER}')`);
    jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => initResponse(JSON.parse(String(init?.body))));
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    if (client) await client.end({ timeout: 5 });
    if (admin) {
      await admin.unsafe(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end({ timeout: 5 });
    }
  });

  it('credits concurrent duplicate confirmations exactly once', async () => {
    const row = await topup();
    await expect(Promise.all(Array.from({ length: 12 }, () => service.handleTbankNotification(notification(row.orderId))))).resolves.toEqual(Array(12).fill('OK'));
    expect(await balance()).toBe(105000);
    expect(await db.select().from(walletTransactions)).toHaveLength(2);
    expect((await currentTopup(row.id)).status).toBe('succeeded');
  });

  it('keeps both package orders pending and serializes repeated late confirmations per order', async () => {
    let paymentId = 555;
    jest.mocked(global.fetch).mockImplementation(async (_url, init) =>
      initResponse(JSON.parse(String(init?.body)), { PaymentId: String(paymentId++) }),
    );
    const fulfilled: string[] = [];
    service.registerPlacementPackageHandler(async (tx, row) => {
      fulfilled.push(row.id);
      await tx.update(walletTopups).set({ status: 'succeeded' }).where(eq(walletTopups.id, row.id));
    });
    const params = { userId: USER, amountKopecks: 22500, metadata: { packageDays: 3, dates: [] } };
    const first = await service.createPlacementOrder(params);
    const second = await service.createPlacementOrder(params);
    const rows = await Promise.all([currentTopup(first.orderId), currentTopup(second.orderId)]);
    expect(rows.map((row) => row.status)).toEqual(['pending', 'pending']);
    await Promise.all(rows.flatMap((row) => Array.from({ length: 6 }, () =>
      service.handleTbankNotification(notification(row.orderId, { Amount: 22500, PaymentId: row.tbankPaymentId })),
    )));
    expect(fulfilled.sort()).toEqual([first.orderId, second.orderId].sort());
    expect(await balance()).toBe(0);
    expect((await currentTopup(first.orderId)).status).toBe('succeeded');
    expect((await currentTopup(second.orderId)).status).toBe('succeeded');
  });

  it('commits partial refund evidence before 503, deduplicates retries, and resolves a later full refund', async () => {
    const row = await topup();
    await service.handleTbankNotification(notification(row.orderId));
    const partial = notification(row.orderId, { Status: 'PARTIAL_REFUNDED', Amount: 20000, MerchRefundId: 'refund-1' });
    for (let i = 0; i < 2; i++) {
      await expect(service.handleTbankNotification(partial)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect((await currentTopup(row.id)).status).toBe('refund_pending');
      expect(await balance()).toBe(105000);
      const entries = await db.select().from(walletTransactions);
      expect(entries).toHaveLength(3);
      expect(entries.find((entry: any) => entry.type === 'adjustment')).toMatchObject({ amountKopecks: 0, topupId: row.id });
    }
    await expect(service.createTopup(USER, 100000)).rejects.toMatchObject({ status: 409 });
    expect(await db.select().from(walletTopups)).toHaveLength(1);
    expect(global.fetch).toHaveBeenCalledTimes(1); // No new bank order while the review is pending.
    await expect(service.handleTbankNotification(notification(row.orderId, { Status: 'PARTIAL_REFUNDED', Amount: 30000, MerchRefundId: 'refund-2' })))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(await db.select().from(walletTransactions)).toHaveLength(4);
    // Stale confirmations/failures do not remove the review state or credit it again.
    await service.handleTbankNotification(notification(row.orderId));
    await service.handleTbankNotification(notification(row.orderId, { Status: 'REJECTED', Success: false }));
    expect((await currentTopup(row.id)).status).toBe('refund_pending');
    expect(await balance()).toBe(105000);
    await Promise.all(Array.from({ length: 8 }, () => service.handleTbankNotification(notification(row.orderId, { Status: 'REFUNDED', Amount: 0 }))));
    expect((await currentTopup(row.id)).status).toBe('refunded');
    expect(await balance()).toBe(0);
    const entries = await db.select().from(walletTransactions);
    expect(entries.filter((entry: any) => entry.idempotencyKey === `refund:${row.id}`)).toHaveLength(1);
    expect(entries.find((entry: any) => entry.idempotencyKey === `refund:${row.id}`).amountKopecks).toBe(-105000);
    await expect(service.handleTbankNotification(partial)).resolves.toBe('OK');
    expect((await service.getWallet(USER)).refundReviewPending).toBe(false);
  });

  it.each(['placement_charge', 'hour_package_purchase', 'boost_charge'] as const)('freezes new %s debit during refund review without changing money or hours', async (type) => {
    const row = await topup();
    await service.handleTbankNotification(notification(row.orderId));
    await expect(service.handleTbankNotification(notification(row.orderId, { Status: 'PARTIAL_REFUNDED', Amount: 20000 })))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(debit(`frozen:${type}`, type)).rejects.toMatchObject({ status: 409 });
    expect(await balance()).toBe(105000);
    expect(await db.select().from(walletTransactions)).toHaveLength(3);
    const [account] = await db.select().from(walletAccounts).where(eq(walletAccounts.userId, USER));
    expect(account.hourBalance).toBe(0);
    // The spending barrier belongs to the affected user.
    await db.insert(walletAccounts).values({ userId: OTHER, balanceKopecks: 5000 });
    await expect(debit(`unfrozen:${type}`, type, OTHER)).resolves.toMatchObject({ balanceAfterKopecks: 4000 });
  });

  it('reports an old pending review outside the five most recent topups', async () => {
    const row = await topup();
    await expect(service.handleTbankNotification(notification(row.orderId, { Status: 'PARTIAL_REFUNDED', Amount: 20000 })))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    for (let i = 0; i < 6; i++) await db.insert(walletTopups).values({
      userId: USER, orderId: `later-${i}`, amountKopecks: 100000, createdAt: new Date(Date.now() + i + 1000),
    });
    const wallet = await service.getWallet(USER);
    expect(wallet.recentTopups.map((entry) => entry.id)).not.toContain(row.id);
    expect(wallet.refundReviewPending).toBe(true);
    expect((await service.getWallet(OTHER)).refundReviewPending).toBe(false);
  });

  it.each(['REFUNDED', 'PARTIAL_REFUNDED'])('handles %s before confirmation without crediting or taking unrelated funds', async (status) => {
    const row = await topup();
    await db.update(walletAccounts).set({ balanceKopecks: 50000, hourBalance: 3 }).where(eq(walletAccounts.userId, USER));
    const result = service.handleTbankNotification(notification(row.orderId, { Status: status, Amount: 20000 }));
    if (status === 'PARTIAL_REFUNDED') await expect(result).rejects.toBeInstanceOf(ServiceUnavailableException);
    else await expect(result).resolves.toBe('OK');
    await service.handleTbankNotification(notification(row.orderId));
    expect(await balance()).toBe(50000);
    expect((await currentTopup(row.id)).status).toBe(status === 'REFUNDED' ? 'refunded' : 'refund_pending');
    await service.handleTbankNotification(notification(row.orderId, { Status: 'REFUNDED', Amount: 0 }));
    expect(await balance()).toBe(50000);
    expect((await currentTopup(row.id)).status).toBe('refunded');
    await db.transaction((tx: any) => service.debitHours({ tx, userId: USER, hours: 1, idempotencyKey: 'existing-hours', description: 'Existing hours' }));
  });

  it.each([
    [{ TerminalKey: 'different-terminal' }, ForbiddenException],
    [{ PaymentId: '999' }, BadRequestException],
    [{ PaymentId: undefined }, BadRequestException],
    [{ OrderId: 'unknown-order' }, NotFoundException],
    [{ Amount: undefined }, BadRequestException],
    [{ Amount: '100000' }, BadRequestException],
    [{ Amount: -1 }, BadRequestException],
    [{ Amount: 100001 }, BadRequestException],
    [{ Success: false }, BadRequestException],
  ])('rejects signed identity/amount forgery %j without ledger changes', async (overrides, error) => {
    const row = await topup();
    await expect(service.handleTbankNotification(notification(row.orderId, overrides as Record<string, unknown>))).rejects.toBeInstanceOf(error as any);
    expect((await currentTopup(row.id)).status).toBe('pending');
    expect(await db.select().from(walletTransactions)).toHaveLength(0);
    expect(await balance()).toBe(0);
  });

  it('keeps the final refund state under racing confirmations, full refunds and late failure notifications', async () => {
    const row = await topup();
    const statuses = ['CONFIRMED', 'REFUNDED', 'REJECTED', 'CONFIRMED', 'REFUNDED', 'CONFIRMED'];
    await Promise.all(statuses.map((status) => service.handleTbankNotification(notification(row.orderId, { Status: status, Success: status !== 'REJECTED' }))));
    expect((await currentTopup(row.id)).status).toBe('refunded');
    expect(await balance()).toBe(0);
    const entries = await db.select().from(walletTransactions);
    expect(entries.filter((entry: any) => entry.type === 'topup').length).toBeLessThanOrEqual(1);
    expect(entries.filter((entry: any) => entry.idempotencyKey === `refund:${row.id}`).length).toBeLessThanOrEqual(1);
  });

  it.each(['success', 'bank-failure', 'timeout', 'different-payment'])('preserves early confirmation before Init %s result', async (result) => {
    (global.fetch as jest.Mock).mockImplementationOnce(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      await service.handleTbankNotification(notification(request.OrderId));
      if (result === 'timeout') throw new Error('test timeout after bank accepted Init');
      return initResponse(request, result === 'bank-failure' ? { Success: false } : result === 'different-payment' ? { PaymentId: '777' } : {});
    });
    const created = service.createTopup(USER, 100000);
    if (result === 'success') await expect(created).resolves.toHaveProperty('paymentUrl');
    else await expect(created).rejects.toBeInstanceOf(ServiceUnavailableException);
    const [row] = await db.select().from(walletTopups);
    expect(row.status).toBe('succeeded');
    expect(row.tbankPaymentId).toBe('555');
    expect(await balance()).toBe(105000);
    expect(await db.select().from(walletTransactions)).toHaveLength(2);
  });

  it('does not replace an early authorized payment id when Init returns a different id', async () => {
    (global.fetch as jest.Mock).mockImplementationOnce(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      await service.handleTbankNotification(notification(request.OrderId, { Status: 'AUTHORIZED' }));
      return initResponse(request, { PaymentId: '777' });
    });
    await expect(service.createTopup(USER, 100000)).rejects.toBeInstanceOf(ServiceUnavailableException);
    const [row] = await db.select().from(walletTopups);
    expect(row.tbankPaymentId).toBe('555');
    expect(row.status).toBe('pending');
    expect(row.paymentUrl).toBeNull();
    expect(await balance()).toBe(0);
  });

  it('accepts a later confirmation after an unknown Init network outcome', async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error('test network timeout'));
    await expect(service.createTopup(USER, 100000)).rejects.toBeInstanceOf(ServiceUnavailableException);
    const [row] = await db.select().from(walletTopups);
    expect(row.status).toBe('pending');
    await service.handleTbankNotification(notification(row.orderId));
    expect(await balance()).toBe(105000);
  });

  it.each(['server-error', 'malformed-response', 'missing-payment-url'])('accepts a later confirmation after unknown Init %s', async (outcome) => {
    (global.fetch as jest.Mock).mockImplementationOnce(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      if (outcome === 'server-error') return { ok: false, status: 500, json: async () => ({ Success: false }) } as Response;
      if (outcome === 'malformed-response') return { ok: true, json: async () => ({}) } as Response;
      return initResponse(request, { PaymentURL: undefined });
    });
    await expect(service.createTopup(USER, 100000)).rejects.toBeInstanceOf(ServiceUnavailableException);
    const [row] = await db.select().from(walletTopups);
    expect(row.status).toBe('pending');
    await service.handleTbankNotification(notification(row.orderId));
    expect(await balance()).toBe(105000);
  });

  it('marks a definite Init bank rejection failed without crediting it', async () => {
    (global.fetch as jest.Mock).mockImplementationOnce(async (_url, init) => initResponse(JSON.parse(String(init?.body)), { Success: false }));
    await expect(service.createTopup(USER, 100000)).rejects.toBeInstanceOf(ServiceUnavailableException);
    const [row] = await db.select().from(walletTopups);
    expect(row.status).toBe('failed');
    expect(await balance()).toBe(0);
  });

  it.each([{ Amount: 99999 }, { TerminalKey: 'wrong' }, { OrderId: 'wrong' }, { PaymentId: undefined }])('rejects a mismatched Init response %j', async (overrides) => {
    (global.fetch as jest.Mock).mockImplementationOnce(async (_url, init) => initResponse(JSON.parse(String(init?.body)), overrides));
    await expect(service.createTopup(USER, 100000)).rejects.toBeInstanceOf(ServiceUnavailableException);
    const [row] = await db.select().from(walletTopups);
    expect(row.status).toBe('pending');
    expect(row.tbankPaymentId).toBeNull();
    expect(await db.select().from(walletTransactions)).toHaveLength(0);
  });

  it('serializes competing ruble debits and rolls back insufficient funds', async () => {
    await db.insert(walletAccounts).values({ userId: USER, balanceKopecks: 5000 });
    const attempts = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => debit(`parallel:${i}`)));
    expect(attempts.filter((entry) => entry.status === 'fulfilled')).toHaveLength(5);
    const failures = attempts.filter((entry): entry is PromiseRejectedResult => entry.status === 'rejected');
    expect(failures).toHaveLength(7);
    expect(failures.every((entry) => entry.reason instanceof HttpException && entry.reason.getStatus() === 402)).toBe(true);
    expect(await balance()).toBe(0);
    expect(await db.select().from(walletTransactions)).toHaveLength(5);
  });
});
