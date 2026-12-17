import { BadRequestException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq, SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { walletAccounts, walletTopups, walletTransactions } from '@escort/db';
import { createTbankToken } from './tbank-token';
import { WalletService } from './wallet.service';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const OTHER_USER_ID = '22222222-2222-2222-2222-222222222222';
const PASSWORD = 'tbank_secret';

function tableName(table: any): string {
  return table[Symbol.for('drizzle:Name')] ?? '';
}

function createFakeDb() {
  let seq = 0;
  let transactionTail = Promise.resolve();
  const locks: string[] = [];
  const state: Record<string, any[]> = {
    wallet_accounts: [],
    wallet_topups: [],
    wallet_transactions: [],
    model_profiles: [{ id: 'prof-1', userId: USER_ID }],
  };

  const matches = (table: any, row: any, cond: SQL): boolean => {
    const query = new PgDialect().sqlToQuery(cond);
    const checks = [...query.sql.matchAll(/"[^"]+"\."([^"]+)"\s*(=|>=)\s*\$(\d+)/g)];
    return checks.every(([, name, operator, parameter]) => {
      const property = Object.keys(table).find((key) => table[key]?.name === name) ?? name;
      const value = query.params[Number(parameter) - 1];
      return operator === '=' ? row[property] === value : row[property] >= Number(value);
    });
  };

  /** Ленивый thenable: выполняет запрос ровно один раз, поддерживает .returning()/.orderBy()/.limit(). */
  const lazyQuery = <T,>(fn: () => T | Promise<T>): any => {
    let promise: Promise<T> | null = null;
    const runOnce = () => {
      if (!promise) promise = Promise.resolve().then(fn);
      return promise;
    };
    const p: any = {
      then: (res: any, rej: any) => runOnce().then(res, rej),
      catch: (rej: any) => runOnce().catch(rej),
      finally: (cb: any) => runOnce().finally(cb),
      returning: () => p,
      onConflictDoNothing: () => p,
      orderBy: () => p,
      for: () => p,
      limit: (n: number) => lazyQuery(async () => ((await runOnce()) as any[]).slice(0, n)),
    };
    return p;
  };

  const makeApi = () => ({
    select: () => ({
      from: (table: any) => ({
        where: (cond: any) => {
          const query = lazyQuery(() => {
            const all = state[tableName(table)] ?? [];
            return all.filter((row) => matches(table, row, cond)).map((row) => ({ ...row }));
          });
          query.for = (mode: string) => { locks.push(`${tableName(table)}:${mode}`); return query; };
          return query;
        },
      }),
    }),
    insert: (table: any) => ({
      values: (values: any) => {
        let ignoreConflict = false;
        const query = lazyQuery(() => {
          const key = tableName(table);
          const row = { id: `id_${++seq}`, createdAt: new Date(), updatedAt: new Date(), confirmedAt: null, ...values };
          if (key === 'wallet_topups') {
            row.status = row.status ?? 'pending';
            row.kind = row.kind ?? 'topup';
            row.bonusKopecks = row.bonusKopecks ?? 0;
          }
          if ((key === 'wallet_accounts' && state[key].some((a) => a.userId === row.userId)) ||
              (key === 'wallet_transactions' && state[key].some((a) => a.idempotencyKey === row.idempotencyKey))) {
            if (ignoreConflict) return [];
            throw new Error('unique constraint');
          }
          state[key].push(row);
          return [row];
        });
        query.onConflictDoNothing = () => { ignoreConflict = true; return query; };
        return query;
      },
    }),
    update: (table: any) => ({
      set: (patch: any) => ({
        where: (cond: any) =>
          lazyQuery(() => {
            const updated: any[] = [];
            for (const row of state[tableName(table)]) {
              if (!matches(table, row, cond)) continue;
              const rest: Record<string, unknown> = { ...patch };
              const sqlDelta = (expr: SQL): number => {
                const chunks = expr.queryChunks as any[];
                const numIdx = chunks.findIndex((c) => typeof c === 'number');
                const raw = Number(chunks[numIdx] ?? 0);
                const op = chunks.slice(0, numIdx).map((c) => c?.value?.join?.('') ?? '').join('');
                return op.includes('-') ? -raw : raw;
              };
              if (patch.balanceKopecks instanceof SQL) {
                row.balanceKopecks += sqlDelta(patch.balanceKopecks);
                delete rest.balanceKopecks;
              }
              if (patch.hourBalance instanceof SQL) {
                row.hourBalance = (row.hourBalance ?? 0) + sqlDelta(patch.hourBalance);
                delete rest.hourBalance;
              }
              Object.assign(row, rest);
              updated.push(row);
            }
            return updated;
          }),
      }),
    }),
    transaction: (fn: (tx: any) => Promise<any>) => {
      // Deterministic serialized transactional model, with rollback and unique constraints.
      // Real PostgreSQL row-lock concurrency is additionally covered by the optional integration suite.
      const result = transactionTail.then(async () => {
        const snapshot = structuredClone(state);
        try { return await fn(makeApi()); } catch (error) {
          for (const key of Object.keys(state)) state[key] = snapshot[key];
          throw error;
        }
      });
      transactionTail = result.then(() => undefined, () => undefined);
      return result;
    },
  });

  return { db: makeApi(), state, locks };
}

function makeService(env: Record<string, string> = {}) {
  const fake = createFakeDb();
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return { ...fake, service: new WalletService(fake.db, config) };
}

function signedNotification(orderId: string, overrides: Record<string, unknown> = {}) {
  const base = { TerminalKey: 'term1', OrderId: orderId, Success: true, Status: 'CONFIRMED', PaymentId: 555, Amount: 100000, ...overrides };
  return { ...base, Token: createTbankToken(base, PASSWORD) };
}

function initResponse(request: any, overrides: Record<string, unknown> = {}) {
  return { ok: true, json: async () => ({
    Success: true, PaymentURL: 'https://pay.tbank.ru/pay/555', PaymentId: 555,
    TerminalKey: request.TerminalKey, Amount: request.Amount, OrderId: request.OrderId, ...overrides,
  }) } as Response;
}

function mockInit() {
  return jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => initResponse(JSON.parse(String(init?.body))));
}

describe('WalletService', () => {
  afterEach(() => jest.restoreAllMocks());
  it('returns zero balance, bonus grid and simulation flag for a new model', async () => {
    const { service } = makeService({ WALLET_SIMULATION_ENABLED: 'true' });
    const wallet = await service.getWallet(USER_ID);
    expect(wallet.balanceKopecks).toBe(0);
    expect(wallet.bonusGrid).toHaveLength(7);
    expect(wallet.simulationEnabled).toBe(true);
  });

  it('rejects arbitrary top-up amounts outside the bonus grid', async () => {
    const { service } = makeService();
    await expect(service.createTopup(USER_ID, 12345)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('fails top-up with 503 when T-Bank is not configured and simulation is off', async () => {
    const { service, state } = makeService();
    await expect(service.createTopup(USER_ID, 100000)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(state.wallet_topups[0].status).toBe('failed');
  });

  it('supports full dev simulation cycle and credits amount + bonus exactly once', async () => {
    const { service, state } = makeService({ WALLET_SIMULATION_ENABLED: 'true' });
    const created = await service.createTopup(USER_ID, 100000);
    expect(created.simulationAvailable).toBe(true);

    const wallet = await service.simulateTopup(USER_ID, created.topupId);
    expect(wallet.balanceKopecks).toBe(105000); // 1 000 ₽ + 50 ₽
    expect(state.wallet_transactions.map((t) => t.type).sort()).toEqual(['bonus', 'topup']);

    // Повторная эмуляция той же заявки не дублирует начисление
    const again = await service.simulateTopup(USER_ID, created.topupId);
    expect(again.balanceKopecks).toBe(105000);
    expect(state.wallet_transactions).toHaveLength(2);
  });

  it('denies simulation when disabled, in production, or for another user', async () => {
    const off = makeService();
    const created = await off.service.createTopup(USER_ID, 100000).catch(() => null);
    expect(created).toBeNull();
    await expect(off.service.simulateTopup(USER_ID, '00000000-0000-0000-0000-000000000000')).rejects.toBeInstanceOf(NotFoundException);

    const prod = makeService({ WALLET_SIMULATION_ENABLED: 'true', NODE_ENV: 'production' });
    expect(prod.service.isSimulationEnabled()).toBe(false);

    const on = makeService({ WALLET_SIMULATION_ENABLED: 'true' });
    const own = await on.service.createTopup(USER_ID, 100000);
    await expect(on.service.simulateTopup(OTHER_USER_ID, own.topupId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('calls T-Bank Init with signed payload when terminal keys are configured', async () => {
    const fetchSpy = mockInit();
    const { service, state } = makeService({
      TBANK_PASSWORD: PASSWORD,
      TBANK_TERMINAL_KEY: 'term1',
      TBANK_NOTIFICATION_URL: 'https://api.example.com/wallet/tbank/webhook',
    });
    const created = await service.createTopup(USER_ID, 100000);
    expect(created.paymentUrl).toBe('https://pay.tbank.ru/pay/555');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://securepay.tbank.ru/v2/Init');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      TerminalKey: 'term1',
      Amount: 100000,
      PayType: 'O',
      NotificationURL: 'https://api.example.com/wallet/tbank/webhook',
    });
    expect(createTbankToken(body, PASSWORD)).toBe(body.Token);
    expect(body.SuccessURL).toBe(`http://localhost:3001/model/wallet?payment=success&topup=${created.topupId}`);
    expect(body.FailURL).toBe(`http://localhost:3001/model/wallet?payment=fail&topup=${created.topupId}`);
    expect(state.wallet_topups[0].paymentUrl).toBe('https://pay.tbank.ru/pay/555');
    fetchSpy.mockRestore();
  });

  it('processes signed T-Bank CONFIRMED webhook idempotently and rejects invalid signatures', async () => {
    mockInit();
    const { service, state } = makeService({ TBANK_PASSWORD: PASSWORD, TBANK_TERMINAL_KEY: 'term1', WALLET_SIMULATION_ENABLED: 'true' });
    const created = await service.createTopup(USER_ID, 500000); // 5 000 ₽ → +500 ₽
    const topup = state.wallet_topups.find((t) => t.id === created.topupId);

    const bad = signedNotification(topup.orderId);
    await expect(service.handleTbankNotification({ ...bad, Token: '0'.repeat(64) })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.handleTbankNotification(signedNotification(topup.orderId, { Amount: 100 }))).rejects.toBeInstanceOf(BadRequestException);

    await expect(service.handleTbankNotification(signedNotification(topup.orderId, { Amount: topup.amountKopecks }))).resolves.toBe('OK');
    expect(state.wallet_accounts[0].balanceKopecks).toBe(550000);

    await expect(service.handleTbankNotification(signedNotification(topup.orderId, { Amount: topup.amountKopecks }))).resolves.toBe('OK');
    expect(state.wallet_accounts[0].balanceKopecks).toBe(550000);
    expect(state.wallet_transactions).toHaveLength(2);
  });

  it('keeps earlier package links payable and fulfills each confirmed order only once', async () => {
    let paymentId = 555;
    mockInit().mockImplementation(async (_url, init) =>
      initResponse(JSON.parse(String(init?.body)), { PaymentId: paymentId++ }),
    );
    const { service, state } = makeService({ TBANK_PASSWORD: PASSWORD, TBANK_TERMINAL_KEY: 'term1' });
    const fulfilled: string[] = [];
    service.registerPlacementPackageHandler(async (tx, order) => {
      fulfilled.push(order.id);
      await tx.update(walletTopups).set({ status: 'succeeded' }).where(
        // The real handler also writes slots; this regression isolates the
        // wallet state machine which previously discarded an already paid link.
        eq(walletTopups.id, order.id),
      );
    });
    const first = await service.createPlacementOrder({ userId: USER_ID, amountKopecks: 22500,
      metadata: { packageDays: 3, dates: ['2027-01-01', '2027-01-02', '2027-01-03'] } });
    const second = await service.createPlacementOrder({ userId: USER_ID, amountKopecks: 22500,
      metadata: { packageDays: 3, dates: ['2027-01-04', '2027-01-05', '2027-01-06'] } });
    expect(state.wallet_topups.map((order) => order.status)).toEqual(['pending', 'pending']);
    const firstRow = state.wallet_topups.find((order) => order.id === first.orderId);
    const secondRow = state.wallet_topups.find((order) => order.id === second.orderId);
    await Promise.all(Array.from({ length: 3 }, () => service.handleTbankNotification(
      signedNotification(firstRow.orderId, { Amount: 22500, PaymentId: firstRow.tbankPaymentId }),
    )));
    expect(fulfilled).toEqual([first.orderId]);
    expect(secondRow.status).toBe('pending');
    await service.handleTbankNotification(signedNotification(secondRow.orderId, { Amount: 22500, PaymentId: secondRow.tbankPaymentId }));
    expect(fulfilled).toEqual([first.orderId, second.orderId]);
    expect(state.wallet_accounts[0].balanceKopecks).toBe(0);
  });

  it('preserves an unknown Init outcome when the user retries package checkout', async () => {
    const fetchSpy = mockInit();
    fetchSpy.mockRejectedValueOnce(new Error('unknown network outcome'));
    const { service, state } = makeService({ TBANK_PASSWORD: PASSWORD, TBANK_TERMINAL_KEY: 'term1' });
    const params = { userId: USER_ID, amountKopecks: 22500, metadata: { packageDays: 3, dates: [] } };
    await expect(service.createPlacementOrder(params)).rejects.toBeInstanceOf(ServiceUnavailableException);
    const original = state.wallet_topups[0];
    await service.createPlacementOrder(params);
    expect(original.status).toBe('pending');
    const handler = jest.fn(async (tx, order) => {
      await tx.update(walletTopups).set({ status: 'succeeded' }).where(eq(walletTopups.id, order.id));
    });
    service.registerPlacementPackageHandler(handler);
    await service.handleTbankNotification(signedNotification(original.orderId, { Amount: 22500, PaymentId: 556 }));
    expect(handler).toHaveBeenCalledTimes(1);
    expect(original.status).toBe('succeeded');
  });

  it('reverses a CONFIRMED topup on REFUNDED notification idempotently without going negative', async () => {
    mockInit();
    const { service, state } = makeService({ TBANK_PASSWORD: PASSWORD, TBANK_TERMINAL_KEY: 'term1', WALLET_SIMULATION_ENABLED: 'true' });
    const created = await service.createTopup(USER_ID, 100000); // +50 ₽ бонус = 105 000
    const topup = state.wallet_topups.find((t) => t.id === created.topupId);
    await service.handleTbankNotification(signedNotification(topup.orderId, { Amount: 100000 }));
    expect(state.wallet_accounts[0].balanceKopecks).toBe(105000);

    // Модель успела потратить 20 000 — возврат спишет остаток до нуля, не уводя баланс в минус.
    state.wallet_accounts[0].balanceKopecks = 60000;
    await expect(service.handleTbankNotification(signedNotification(topup.orderId, { Status: 'REFUNDED', Amount: 100000 }))).resolves.toBe('OK');
    expect(topup.status).toBe('refunded');
    expect(state.wallet_accounts[0].balanceKopecks).toBe(0);
    expect(state.wallet_transactions.at(-1)).toMatchObject({ type: 'adjustment', amountKopecks: -60000 });

    // Повторный REFUNDED не создаёт вторую корректировку
    await service.handleTbankNotification(signedNotification(topup.orderId, { Status: 'REFUNDED', Amount: 100000 }));
    expect(state.wallet_transactions.filter((t) => t.type === 'adjustment')).toHaveLength(1);
  });

  it('marks REJECTED notifications as failed without crediting balance', async () => {
    mockInit();
    const { service, state } = makeService({ TBANK_PASSWORD: PASSWORD, TBANK_TERMINAL_KEY: 'term1', WALLET_SIMULATION_ENABLED: 'true' });
    const created = await service.createTopup(USER_ID, 100000);
    const topup = state.wallet_topups.find((t) => t.id === created.topupId);

    await expect(service.handleTbankNotification(signedNotification(topup.orderId, { Success: false, Status: 'REJECTED' }))).resolves.toBe('OK');
    expect(topup.status).toBe('failed');
    expect(state.wallet_accounts[0].balanceKopecks).toBe(0);
    expect(state.wallet_transactions).toHaveLength(0);
  });

  it('purchaseHourPackage debits 500 ₽ and credits 24 hours with journal hourDelta; debitHours spends hours without touching rubles', async () => {
    const { service, state } = makeService({ WALLET_SIMULATION_ENABLED: 'true' });
    state.wallet_accounts.push({ userId: USER_ID, balanceKopecks: 100000, hourBalance: 0 });

    await service.purchaseHourPackage(USER_ID, 24, 50000);
    expect(state.wallet_accounts[0].balanceKopecks).toBe(50000);
    expect(state.wallet_accounts[0].hourBalance).toBe(24);
    expect(state.wallet_transactions.at(-1)).toMatchObject({
      type: 'hour_package_purchase',
      amountKopecks: -50000,
      balanceAfterKopecks: 50000,
      hourDelta: 24,
    });

    await (service as any).db.transaction((tx: any) =>
      service.debitHours({ tx, userId: USER_ID, hours: 3, idempotencyKey: 'alloc-1', description: 'Размещение 3 ч' }),
    );

    const wallet = await service.getWallet(USER_ID);
    expect(wallet.balanceKopecks).toBe(50000);
    expect(wallet.hourBalance).toBe(21);
    expect(state.wallet_transactions.at(-1)).toMatchObject({
      type: 'hour_allocation',
      amountKopecks: 0,
      balanceAfterKopecks: 50000,
      hourDelta: -3,
    });
  });

  it('uses WalletService tables constant exports correctly', () => {
    expect(walletAccounts && walletTopups && walletTransactions).toBeTruthy();
  });
});
