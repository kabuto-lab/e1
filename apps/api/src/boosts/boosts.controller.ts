import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt } from 'class-validator';
import type { BoostDurationHours, BoostTier } from '@escort/db';
import { JwtAuthGuard, type RequestWithUser } from '../auth/guards/jwt-auth.guard';
import { Role, Roles, RolesGuard } from '../auth/guards/roles.guard';
import { BoostsService, type BoostOverview, type BoostPurchaseResult } from './boosts.service';
import { BOOST_DURATIONS, BOOST_TIERS } from './boosts.constants';

export class PurchaseBoostDto {
  @IsIn(BOOST_TIERS)
  tier!: BoostTier;

  @IsInt()
  @IsIn(BOOST_DURATIONS)
  hours!: BoostDurationHours;
}

@ApiTags('Boosts')
@Controller('model/boosts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.MODEL)
@ApiBearerAuth()
export class BoostsController {
  constructor(private readonly boostsService: BoostsService) {}

  @Get()
  @ApiOperation({ summary: 'Тарифы продвижения, активные бусты и статус оплаченного размещения' })
  getOverview(@Request() req: RequestWithUser): Promise<BoostOverview> {
    return this.boostsService.getOverview(req.user!.userId);
  }

  @Post('purchase')
  @ApiOperation({ summary: 'Купить пакет продвижения (3/6/12 ч) с баланса при активном размещении' })
  purchase(@Request() req: RequestWithUser, @Body() body: PurchaseBoostDto): Promise<BoostPurchaseResult> {
    return this.boostsService.purchase(req.user!.userId, body);
  }
}
