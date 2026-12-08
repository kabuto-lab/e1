/**
 * Escrow Controller - endpoints для эскроу транзакций
 */

import {
  Controller,
  Get,
  Post,
  HttpCode,
  Header,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  Request,
  UnauthorizedException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiParam,
  ApiSecurity,
} from '@nestjs/swagger';
import { EscrowService } from './escrow.service';
import { TonEscrowService } from './ton-escrow.service';
import { TbankEscrowService, type TbankWebhookPayload } from './tbank-escrow.service';
import { BroadcastTonJettonDto } from './dto/broadcast-ton-jetton.dto';
import { ConfirmTonRefundDto } from './dto/confirm-ton-refund.dto';
import { ConfirmTonReleaseDto } from './dto/confirm-ton-release.dto';
import { CreateTonIntentDto } from './dto/create-ton-intent.dto';
import { SettleTonEscrowDto } from './dto/settle-ton-escrow.dto';
import { CreateTbankOrderDto } from './dto/create-tbank-order.dto';
import { TbankRefundDto } from './dto/tbank-refund.dto';
import { RecordTonDepositDto } from './dto/record-ton-deposit.dto';
import { RecordTonDepositResponseDto } from './dto/record-ton-deposit.response';
import { TonEscrowClientViewResponseDto } from './dto/ton-escrow-client-view.response';
import { TonEscrowDepositGuard } from './guards/ton-escrow-deposit.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { RequestWithUser } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';
import { Throttle, SkipThrottle } from '../security/rate-limit.config';
import { BookingsService } from '../bookings/bookings.service';

class CreateEscrowDto {
  bookingId!: string;
  amount!: string;
  paymentProvider!: 'yookassa' | 'cryptomus' | 'manual';
}

@ApiTags('Escrow')
@Controller('escrow')
export class EscrowController {
  constructor(
    private readonly escrowService: EscrowService,
    private readonly tonEscrowService: TonEscrowService,
    private readonly tbankEscrowService: TbankEscrowService,
    private readonly bookingService: BookingsService,
  ) {}

  @Get('stats')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Статистика эскроу' })
  async getStats() {
    return this.escrowService.getStats();
  }

  /**
   * DEV ONLY: эмуляция успешной оплаты эскроу — для локальной отладки полного цикла
   * брони без реального провайдера (T-Bank/TON). Создаёт эскроу-запись (provider=manual)
   * сразу в статусе funded и переводит бронь confirmed/pending_payment → escrow_funded.
   * Гейт — ЯВНЫЙ флаг ESCROW_SIMULATION_ENABLED=true в .env (по умолчанию выключено,
   * на проде флага нет → 404, как будто роута не существует). NODE_ENV сознательно не
   * используется: на VPS API может быть запущен не с NODE_ENV=production.
   */
  @Post('dev/simulate-fund')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'DEV ONLY: эмуляция оплаты эскроу (только ESCROW_SIMULATION_ENABLED=true)' })
  async devSimulateFund(@Request() req: RequestWithUser, @Body() body: { bookingId?: string }) {
    if (process.env.ESCROW_SIMULATION_ENABLED !== 'true') {
      throw new NotFoundException();
    }
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    if (!body?.bookingId) {
      throw new BadRequestException('bookingId is required');
    }

    // Владелец-клиент брони или admin — та же матрица доступа, что у GET /bookings/:id.
    const booking = await this.bookingService.findByIdForViewer(body.bookingId, userId, req.user?.role ?? 'client', null);
    const status = booking.status ?? 'draft';
    if (!['confirmed', 'pending_payment'].includes(status)) {
      throw new BadRequestException(
        `Эмуляция оплаты возможна только из confirmed/pending_payment (сейчас: ${status})`,
      );
    }

    let escrow = await this.escrowService.findByBookingId(booking.id);
    if (!escrow) {
      escrow = await this.escrowService.createTransaction({
        bookingId: booking.id,
        amount: booking.totalAmount,
        paymentProvider: 'manual',
      });
    }
    if (escrow.status === 'pending_funding') {
      escrow = await this.escrowService.confirmFunding(escrow.id);
    }

    if (status === 'confirmed') {
      await this.bookingService.transitionState(booking.id, 'pending_payment', userId);
    }
    const updated = await this.bookingService.transitionState(booking.id, 'escrow_funded', userId);
    return { booking: updated, escrow };
  }

  @Get('ton/booking/:bookingId')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  @ApiTags('TON USDT escrow')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'TON USDT: эскроу по bookingId (клиент брони или admin/manager)',
    description:
      'Для ЛК: memo, treasury, jetton master, суммы (atomic + human-readable), статус. Нет TON эскроу → 404.',
  })
  @ApiParam({ name: 'bookingId', format: 'uuid' })
  @ApiOkResponse({ type: TonEscrowClientViewResponseDto })
  async getTonEscrowByBooking(
    @Request() req: RequestWithUser,
    @Param('bookingId', new ParseUUIDPipe({ version: '4' })) bookingId: string,
  ) {
    const user = req.user;
    if (!user?.userId) {
      throw new UnauthorizedException();
    }
    return this.tonEscrowService.getTonEscrowByBookingForViewer(
      user.userId,
      user.role ?? 'client',
      bookingId,
    );
  }

  @Post('ton/intent')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  @ApiTags('TON USDT escrow')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Создать TON USDT escrow intent (memo, сумма, адреса из env)' })
  @ApiBody({ type: CreateTonIntentDto })
  @ApiOkResponse({ type: TonEscrowClientViewResponseDto })
  async createTonIntent(@Request() req: RequestWithUser, @Body() body: CreateTonIntentDto) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tonEscrowService.createIntent(userId, body);
  }

  @Post('ton/deposit')
  @SkipThrottle()
  @UseGuards(TonEscrowDepositGuard)
  @ApiTags('TON USDT escrow')
  @ApiSecurity('ton-escrow-ingest')
  @ApiOperation({
    summary: 'Записать входящий TON USDT депозит (индексер; заголовок x-ton-escrow-ingest)',
  })
  @ApiBody({ type: RecordTonDepositDto })
  @ApiOkResponse({ type: RecordTonDepositResponseDto })
  async recordTonDeposit(@Body() body: RecordTonDepositDto) {
    return this.tonEscrowService.recordDeposit(body);
  }

  @Post('ton/:id/confirm-release')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiTags('TON USDT escrow')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'TON USDT: зафиксировать выплату (хеш tx после отправки jetton; роли admin/manager)',
  })
  @ApiBody({ type: ConfirmTonReleaseDto })
  @ApiOkResponse({ type: TonEscrowClientViewResponseDto })
  async confirmTonRelease(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() body: ConfirmTonReleaseDto,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tonEscrowService.confirmRelease(userId, req.user!.role, id, body);
  }

  @Post('ton/:id/settle')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiTags('TON USDT escrow')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'TON USDT: завершить без прямой отправки — сумма остаётся на hot wallet, выплата позже через общую очередь заявок (PayoutsModule)',
  })
  @ApiBody({ type: SettleTonEscrowDto })
  @ApiOkResponse({ type: TonEscrowClientViewResponseDto })
  async settleTonEscrow(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() body: SettleTonEscrowDto,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tonEscrowService.settleWithoutPayout(userId, req.user!.role, id, body.note);
  }

  @Post('ton/:id/confirm-refund')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiTags('TON USDT escrow')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'TON USDT: зафиксировать возврат клиенту (хеш tx; бронь → cancelled при возможном переходе)',
  })
  @ApiBody({ type: ConfirmTonRefundDto })
  @ApiOkResponse({ type: TonEscrowClientViewResponseDto })
  async confirmTonRefund(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() body: ConfirmTonRefundDto,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tonEscrowService.confirmRefund(userId, req.user!.role, id, body);
  }

  @Post('ton/:id/broadcast-release')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiTags('TON USDT escrow')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'TON USDT: отправить jetton с hot wallet (mnemonic) и зафиксировать release (TON_HOT_WALLET_MNEMONIC)',
  })
  @ApiBody({ type: BroadcastTonJettonDto })
  @ApiOkResponse({ type: TonEscrowClientViewResponseDto })
  async broadcastTonRelease(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() body: BroadcastTonJettonDto,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tonEscrowService.broadcastRelease(userId, req.user!.role, id, body);
  }

  @Post('ton/:id/broadcast-refund')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiTags('TON USDT escrow')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'TON USDT: отправить jetton клиенту с hot wallet и зафиксировать refund (TON_HOT_WALLET_MNEMONIC)',
  })
  @ApiBody({ type: BroadcastTonJettonDto })
  @ApiOkResponse({ type: TonEscrowClientViewResponseDto })
  async broadcastTonRefund(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() body: BroadcastTonJettonDto,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tonEscrowService.broadcastRefund(userId, req.user!.role, id, body);
  }

  @Get('tbank/booking/:bookingId')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  @ApiTags('T-Bank escrow')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'T-Bank: эскроу по bookingId (клиент брони или admin/manager)' })
  @ApiParam({ name: 'bookingId', format: 'uuid' })
  async getTbankEscrowByBooking(
    @Request() req: RequestWithUser,
    @Param('bookingId', new ParseUUIDPipe({ version: '4' })) bookingId: string,
  ) {
    const user = req.user;
    if (!user?.userId) {
      throw new UnauthorizedException();
    }
    return this.tbankEscrowService.getByBookingForViewer(user.userId, user.role ?? 'client', bookingId);
  }

  @Post('tbank/create')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(JwtAuthGuard)
  @ApiTags('T-Bank escrow')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Создать заказ T-Bank (Init, двухстадийный) на полную сумму брони' })
  @ApiBody({ type: CreateTbankOrderDto })
  async createTbankOrder(@Request() req: RequestWithUser, @Body() body: CreateTbankOrderDto) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tbankEscrowService.createOrder(userId, body.bookingId);
  }

  @Post('tbank/webhook')
  @HttpCode(200)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @SkipThrottle()
  @ApiTags('T-Bank escrow')
  @ApiOperation({
    summary: 'Нотификация T-Bank (Notification URL) — публичный роут, доверие только через подпись Token',
  })
  async tbankWebhook(@Body() body: TbankWebhookPayload) {
    await this.tbankEscrowService.handleWebhook(body);
    return 'OK';
  }

  @Post('tbank/:id/release')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiTags('T-Bank escrow')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'T-Bank: списать холд (Confirm) и завершить встречу (роли admin/manager)',
  })
  async releaseTbankEscrow(@Request() req: RequestWithUser, @Param('id') id: string) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tbankEscrowService.release(userId, req.user!.role, id);
  }

  @Post('tbank/:id/refund')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiTags('T-Bank escrow')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'T-Bank: снять холд (Cancel) — до списания (роли admin/manager)' })
  @ApiBody({ type: TbankRefundDto })
  async refundTbankEscrow(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() body: TbankRefundDto,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    return this.tbankEscrowService.refund(userId, req.user!.role, id, body.cancellationReason);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Транзакция по ID' })
  async getById(@Request() req: RequestWithUser, @Param('id') id: string) {
    const tx = await this.escrowService.findById(id);
    
    if(!tx) {
      throw new NotFoundException("Transaction not found");
    }

    const role = req.user?.role;
    if(role !== Role.ADMIN && role !== Role.MANAGER) {
      const booking = await this.bookingService.findById(tx.bookingId);

      if(booking?.clientId !== req.user?.userId) {
        throw new ForbiddenException("You don't have access to this transaction");
      }
    }

    return tx;
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: '[DEPRECATED] Создать эскроу транзакцию (fiat-заглушка)', deprecated: true })
  async create(@Body() body: CreateEscrowDto) {
    return this.escrowService.createTransaction(body);
  }
}
