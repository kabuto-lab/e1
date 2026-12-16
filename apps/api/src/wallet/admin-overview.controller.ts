import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';
import { AdminOverviewService, type AdminOverview } from './admin-overview.service';

@ApiTags('Admin Overview')
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@ApiBearerAuth()
export class AdminOverviewController {
  constructor(private readonly overview: AdminOverviewService) {}

  @Get('overview')
  @ApiOperation({ summary: 'Сводка по финансам, балансам, банку часов, активному показу и очередям (admin)' })
  getOverview(): Promise<AdminOverview> {
    return this.overview.getOverview();
  }
}
