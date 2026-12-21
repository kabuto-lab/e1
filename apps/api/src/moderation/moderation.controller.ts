/**
 * Модерация — очередь и решения (admin / manager / moderator).
 */

import { Controller, Get, Patch, Body, Param, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';
import { ModerationService } from './moderation.service';

class PatchVerificationDto {
  @IsEnum(['verified', 'rejected'])
  verificationStatus!: 'verified' | 'rejected';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  /** Открыть контакты сразу при верификации; если не передано — берётся режим hideContactsOnVerify из настроек. */
  @IsOptional()
  @IsBoolean()
  hideContacts?: boolean;
}

class PatchReviewModerationDto {
  @IsEnum(['approved', 'rejected'])
  status!: 'approved' | 'rejected';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

@ApiTags('Moderation')
@ApiBearerAuth()
/** Под `models/moderation/*`, чтобы маршрут всегда поднимался с ModelsModule и не терялся отдельным модулем. */
@Controller('models/moderation')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ModerationController {
  constructor(private readonly moderationService: ModerationService) {}

  @Get('queue')
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiOperation({ summary: 'Очередь: анкеты (верификация), медиа и отзывы' })
  async getQueue(@Request() req: { user: { userId: string; role: string } }) {
    const u = req.user;
    return this.moderationService.getQueue(u.role, u.userId);
  }

  @Patch('profiles/:id/verification')
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiOperation({ summary: 'Верификация анкеты: одобрить / отклонить' })
  async patchProfileVerification(
    @Param('id') id: string,
    @Body() body: PatchVerificationDto,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    const u = req.user;
    return this.moderationService.setProfileVerification(id, body.verificationStatus, u.role, u.userId, body.reason, body.hideContacts);
  }

  @Patch('reviews/:id')
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiOperation({ summary: 'Модерация отзыва: одобрить / отклонить' })
  async patchReviewStatus(
    @Param('id') id: string,
    @Body() body: PatchReviewModerationDto,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    const u = req.user;
    return this.moderationService.setReviewStatus(id, body.status, u.role, u.userId, body.reason);
  }
}
