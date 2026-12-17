import { Body, Controller, Get, Param, Post, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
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

export class PlacementPackageCheckoutDto {
  @IsInt()
  @Min(3)
  @Max(30)
  days: 3 | 7 | 30;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_DAYS_PER_PURCHASE)
  @IsString({ each: true })
  @MaxLength(10, { each: true })
  dates: string[];
}

export class RescheduleDaySlotDto {
  @IsString()
  @MaxLength(10)
  date: string;
}

@ApiTags('Placement')
@Controller('model/placement')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.MODEL)
@ApiBearerAuth()
export class PlacementController {
  constructor(private readonly placementService: PlacementService) {}

  @Get()
  @ApiOperation({ summary: 'Статус размещения анкеты, пакеты прямой оплаты (3/7/30 дней), баланс и оплаченные окна' })
  getOverview(@Request() req: RequestWithUser): Promise<PlacementOverview> {
    return this.placementService.getOverview(req.user!.userId);
  }

  @Post('packages/checkout')
  @ApiOperation({ summary: 'Создать заявку на прямую оплату пакета размещения (3/7/30 дней) через T-Bank' })
  checkoutPackage(@Request() req: RequestWithUser, @Body() body: PlacementPackageCheckoutDto) {
    return this.placementService.createPackageCheckout(req.user!.userId, body.days, body.dates);
  }

  @Post('packages/:orderId/simulate')
  @ApiOperation({ summary: 'Dev-эмуляция оплаты пакета размещения (только WALLET_SIMULATION_ENABLED=true)' })
  simulatePackage(@Request() req: RequestWithUser, @Param('orderId') orderId: string): Promise<PlacementOverview> {
    return this.placementService.simulatePackageOrder(req.user!.userId, orderId);
  }

  @Post('slots/:slotId/reschedule')
  @ApiOperation({ summary: 'Бесплатно перенести будущий оплаченный день на другую свободную дату до её начала' })
  rescheduleSlot(@Request() req: RequestWithUser, @Param('slotId') slotId: string, @Body() body: RescheduleDaySlotDto): Promise<PlacementOverview> {
    return this.placementService.rescheduleDaySlot(req.user!.userId, slotId, body.date);
  }

  @Post('quote')
  @ApiOperation({ summary: 'Предварительный расчёт списания часов из банка на выбранные часы' })
  quote(@Request() req: RequestWithUser, @Body() body: PlacementSelectionDto): Promise<PlacementQuote> {
    return this.placementService.quote(req.user!.userId, body);
  }

  @Post('purchase')
  @ApiOperation({ summary: 'Списать выбранные часы из банка часов (оплата суток с баланса отключена)' })
  purchase(@Request() req: RequestWithUser, @Body() body: PlacementSelectionDto): Promise<PlacementOverview> {
    return this.placementService.purchase(req.user!.userId, body);
  }

  @Post('hour-package')
  @ApiOperation({ summary: 'Купить пакет 24 часа размещения за 500 ₽ с рублёвого баланса' })
  purchaseHourPackage(@Request() req: RequestWithUser): Promise<PlacementOverview> {
    return this.placementService.purchaseHourPackage(req.user!.userId);
  }
}
