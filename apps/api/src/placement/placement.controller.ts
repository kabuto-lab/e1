import { Body, Controller, Get, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard, type RequestWithUser } from '../auth/guards/jwt-auth.guard';
import { Role, Roles, RolesGuard } from '../auth/guards/roles.guard';
import { PlacementService, type PlacementOverview, type PlacementQuote, type PlacementSelection } from './placement.service';
import { MAX_DAYS_PER_PURCHASE, MAX_HOURS_PER_PURCHASE } from './placement.constants';

export class PlacementSelectionDto implements PlacementSelection {
  @IsEnum(['day', 'hour'])
  kind: 'day' | 'hour';

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_DAYS_PER_PURCHASE)
  @IsString({ each: true })
  @MaxLength(10, { each: true })
  dates?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_HOURS_PER_PURCHASE)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  hours?: string[];
}

@ApiTags('Placement')
@Controller('model/placement')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.MODEL)
@ApiBearerAuth()
export class PlacementController {
  constructor(private readonly placementService: PlacementService) {}

  @Get()
  @ApiOperation({ summary: 'Статус размещения анкеты, тарифы (с учётом Премиум), баланс и оплаченные окна' })
  getOverview(@Request() req: RequestWithUser): Promise<PlacementOverview> {
    return this.placementService.getOverview(req.user!.userId);
  }

  @Post('quote')
  @ApiOperation({ summary: 'Предварительный расчёт стоимости выбранных дней или часов' })
  quote(@Request() req: RequestWithUser, @Body() body: PlacementSelectionDto): Promise<PlacementQuote> {
    return this.placementService.quote(req.user!.userId, body);
  }

  @Post('purchase')
  @ApiOperation({ summary: 'Оплатить выбранные дни с баланса или списать выбранные часы из банка часов' })
  purchase(@Request() req: RequestWithUser, @Body() body: PlacementSelectionDto): Promise<PlacementOverview> {
    return this.placementService.purchase(req.user!.userId, body);
  }

  @Post('hour-package')
  @ApiOperation({ summary: 'Купить пакет 24 часа размещения за 500 ₽ с рублёвого баланса' })
  purchaseHourPackage(@Request() req: RequestWithUser): Promise<PlacementOverview> {
    return this.placementService.purchaseHourPackage(req.user!.userId);
  }
}
