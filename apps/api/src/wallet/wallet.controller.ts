import { Body, Controller, Get, Header, HttpCode, Post, Request, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';
import { JwtAuthGuard, type RequestWithUser } from '../auth/guards/jwt-auth.guard';
import { Role, Roles, RolesGuard } from '../auth/guards/roles.guard';
import { Throttle } from '../security/rate-limit.config';
import { WALLET_TOPUP_BONUSES } from './wallet.constants';
import { WalletService, type TbankNotification } from './wallet.service';

const ALLOWED_AMOUNTS = WALLET_TOPUP_BONUSES.map((item) => item.amountKopecks);

class CreateTopupDto {
  @IsIn(ALLOWED_AMOUNTS)
  amountKopecks!: number;
}

class SimulateTopupDto {
  @IsUUID()
  topupId!: string;
}

@ApiTags('Wallet')
@Controller()
export class WalletController {
  constructor(private readonly walletService: WalletService) {}

  @Get('model/wallet')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Баланс модели, бонусная сетка пополнения и история операций' })
  async getMyWallet(@Request() req: RequestWithUser) {
    if (!req.user?.userId) throw new UnauthorizedException();
    return this.walletService.getWallet(req.user.userId);
  }

  @Post('model/wallet/topup')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Создать одностадийный платёж T-Bank на пополнение баланса' })
  async createTopup(@Request() req: RequestWithUser, @Body() body: CreateTopupDto) {
    if (!req.user?.userId) throw new UnauthorizedException();
    return this.walletService.createTopup(req.user.userId, body.amountKopecks);
  }

  @Post('model/wallet/dev/simulate-topup')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Dev-only: эмулировать успешную оплату заявки (WALLET_SIMULATION_ENABLED=true)' })
  async simulateTopup(@Request() req: RequestWithUser, @Body() body: SimulateTopupDto) {
    if (!req.user?.userId) throw new UnauthorizedException();
    return this.walletService.simulateTopup(req.user.userId, body.topupId);
  }

  @Post('wallet/tbank/webhook')
  @HttpCode(200)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @ApiOperation({ summary: 'Публичный webhook T-Bank о статусе платежа' })
  async tbankWebhook(@Body() body: TbankNotification): Promise<string> {
    return this.walletService.handleTbankNotification(body);
  }
}
