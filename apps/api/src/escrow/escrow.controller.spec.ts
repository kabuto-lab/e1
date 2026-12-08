import { Test } from '@nestjs/testing';
import { ForbiddenException, type INestApplication } from '@nestjs/common';
import request = require('supertest');
import { EscrowController } from './escrow.controller';
import { EscrowService } from './escrow.service';
import { TonEscrowService } from './ton-escrow.service';
import { TbankEscrowService } from './tbank-escrow.service';
import { BookingsService } from '../bookings/bookings.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { TonEscrowDepositGuard } from './guards/ton-escrow-deposit.guard';

describe('T-Bank notification HTTP acknowledgement', () => {
  let app: INestApplication;
  let handleWebhook: jest.Mock;

  beforeEach(async () => {
    handleWebhook = jest.fn().mockResolvedValue(undefined);
    const builder = Test.createTestingModule({
      controllers: [EscrowController],
      providers: [
        { provide: EscrowService, useValue: {} },
        { provide: TonEscrowService, useValue: {} },
        { provide: TbankEscrowService, useValue: { handleWebhook } },
        { provide: BookingsService, useValue: {} },
      ],
    });
    for (const guard of [JwtAuthGuard, RolesGuard, TonEscrowDepositGuard]) {
      builder.overrideGuard(guard).useValue({ canActivate: () => true });
    }
    app = (await builder.compile()).createNestApplication();
    await app.init();
  });

  afterEach(async () => { await app.close(); });

  it('returns exactly HTTP200 and plain OK after successful processing', async () => {
    const payload = { fixture: 'only-the-stub-processes-this' };
    const response = await request(app.getHttpServer()).post('/escrow/tbank/webhook').send(payload);
    expect(response.status).toBe(200);
    expect(response.text).toBe('OK');
    expect(response.headers['content-type']).toMatch(/^text\/plain/);
    expect(handleWebhook).toHaveBeenCalledWith(payload);
  });

  it('does not acknowledge before processing finishes', async () => {
    let finish!: () => void;
    let entered!: () => void;
    const processing = new Promise<void>(resolve => { finish = resolve; });
    const started = new Promise<void>(resolve => { entered = resolve; });
    handleWebhook.mockImplementation(async () => { entered(); await processing; });
    let responded = false;
    const response = request(app.getHttpServer()).post('/escrow/tbank/webhook').send({})
      .then(value => { responded = true; return value; });
    await started;
    expect(responded).toBe(false);
    finish();
    expect((await response).text).toBe('OK');
  });

  it('preserves a signature rejection instead of acknowledging it', async () => {
    handleWebhook.mockRejectedValue(new ForbiddenException('Invalid signature'));
    const response = await request(app.getHttpServer()).post('/escrow/tbank/webhook').send({ Token: 'invalid' });
    expect(response.status).toBe(403);
    expect(response.text).not.toBe('OK');
  });
});

describe('DEV simulate-fund gate (ESCROW_SIMULATION_ENABLED)', () => {
  const BOOKING_ID = '11111111-1111-4111-8111-111111111111';
  const CLIENT_ID = '22222222-2222-4222-8222-222222222222';
  let app: INestApplication;
  let bookingService: { findByIdForViewer: jest.Mock; transitionState: jest.Mock };
  let escrowService: { findByBookingId: jest.Mock; createTransaction: jest.Mock; confirmFunding: jest.Mock };
  let savedFlag: string | undefined;

  beforeEach(async () => {
    savedFlag = process.env.ESCROW_SIMULATION_ENABLED;
    delete process.env.ESCROW_SIMULATION_ENABLED;
    bookingService = {
      findByIdForViewer: jest.fn().mockResolvedValue({ id: BOOKING_ID, status: 'confirmed', totalAmount: '77000.00' }),
      transitionState: jest.fn().mockImplementation(async (_id: string, status: string) => ({ id: BOOKING_ID, status })),
    };
    escrowService = {
      findByBookingId: jest.fn().mockResolvedValue(null),
      createTransaction: jest.fn().mockResolvedValue({ id: 'esc-1', status: 'pending_funding' }),
      confirmFunding: jest.fn().mockResolvedValue({ id: 'esc-1', status: 'funded' }),
    };
    const builder = Test.createTestingModule({
      controllers: [EscrowController],
      providers: [
        { provide: EscrowService, useValue: escrowService },
        { provide: TonEscrowService, useValue: {} },
        { provide: TbankEscrowService, useValue: {} },
        { provide: BookingsService, useValue: bookingService },
      ],
    });
    // JwtAuthGuard пропускает и подставляет клиента-владельца брони.
    builder.overrideGuard(JwtAuthGuard).useValue({
      canActivate: (ctx: { switchToHttp: () => { getRequest: () => { user?: unknown } } }) => {
        const req = ctx.switchToHttp().getRequest();
        req.user = { userId: CLIENT_ID, role: 'client' };
        return true;
      },
    });
    for (const guard of [RolesGuard, TonEscrowDepositGuard]) {
      builder.overrideGuard(guard).useValue({ canActivate: () => true });
    }
    app = (await builder.compile()).createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    if (savedFlag === undefined) delete process.env.ESCROW_SIMULATION_ENABLED;
    else process.env.ESCROW_SIMULATION_ENABLED = savedFlag;
  });

  it('без флага ESCROW_SIMULATION_ENABLED роут отвечает 404, как будто его нет', async () => {
    const response = await request(app.getHttpServer()).post('/escrow/dev/simulate-fund').send({ bookingId: BOOKING_ID });
    expect(response.status).toBe(404);
    expect(bookingService.findByIdForViewer).not.toHaveBeenCalled();
    expect(escrowService.createTransaction).not.toHaveBeenCalled();
  });

  it('флаг != "true" (например "1") тоже закрывает роут', async () => {
    process.env.ESCROW_SIMULATION_ENABLED = '1';
    const response = await request(app.getHttpServer()).post('/escrow/dev/simulate-fund').send({ bookingId: BOOKING_ID });
    expect(response.status).toBe(404);
  });

  it('с флагом: создаёт manual-эскроу, подтверждает оплату и переводит бронь в escrow_funded', async () => {
    process.env.ESCROW_SIMULATION_ENABLED = 'true';
    const response = await request(app.getHttpServer()).post('/escrow/dev/simulate-fund').send({ bookingId: BOOKING_ID });
    expect(response.status).toBe(201);
    // Доступ проверяется через ту же матрицу, что GET /bookings/:id.
    expect(bookingService.findByIdForViewer).toHaveBeenCalledWith(BOOKING_ID, CLIENT_ID, 'client', null);
    expect(escrowService.createTransaction).toHaveBeenCalledWith({
      bookingId: BOOKING_ID,
      amount: '77000.00',
      paymentProvider: 'manual',
    });
    expect(escrowService.confirmFunding).toHaveBeenCalledWith('esc-1');
    // confirmed → pending_payment → escrow_funded.
    expect(bookingService.transitionState.mock.calls.map((c) => c[1])).toEqual(['pending_payment', 'escrow_funded']);
    expect(response.body.booking.status).toBe('escrow_funded');
    expect(response.body.escrow.status).toBe('funded');
  });

  it('с флагом: бронь не в confirmed/pending_payment → 400', async () => {
    process.env.ESCROW_SIMULATION_ENABLED = 'true';
    bookingService.findByIdForViewer.mockResolvedValue({ id: BOOKING_ID, status: 'draft', totalAmount: '77000.00' });
    const response = await request(app.getHttpServer()).post('/escrow/dev/simulate-fund').send({ bookingId: BOOKING_ID });
    expect(response.status).toBe(400);
    expect(escrowService.createTransaction).not.toHaveBeenCalled();
  });

  it('с флагом: без bookingId → 400', async () => {
    process.env.ESCROW_SIMULATION_ENABLED = 'true';
    const response = await request(app.getHttpServer()).post('/escrow/dev/simulate-fund').send({});
    expect(response.status).toBe(400);
    expect(bookingService.findByIdForViewer).not.toHaveBeenCalled();
  });
});
