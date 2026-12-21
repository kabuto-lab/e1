/**
 * Модерация — очередь и решения (admin / manager / moderator).
 */

import { Controller, Delete, Get, Patch, Post, Body, Param, ParseUUIDPipe, Query, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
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
  @IsEnum(['approved', 'rejected', 'pending'])
  status!: 'approved' | 'rejected' | 'pending';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

class CreateStaffReviewDto {
  @IsUUID()
  modelId!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  authorName?: string;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  text!: string;

  /** true (по умолчанию) — сразу опубликовать; false — отправить на модерацию. */
  @IsOptional()
  @IsBoolean()
  publish?: boolean;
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
  @ApiOperation({ summary: 'Модерация отзыва: одобрить / отклонить / вернуть на модерацию' })
  async patchReviewStatus(
    @Param('id') id: string,
    @Body() body: PatchReviewModerationDto,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    const u = req.user;
    return this.moderationService.setReviewStatus(id, body.status, u.role, u.userId, body.reason);
  }

  @Get('reviews')
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiOperation({ summary: 'Список отзывов для staff (фильтры status и modelId; без status — все статусы)' })
  async listReviews(
    @Query('status') status: string | undefined,
    @Query('modelId') modelId: string | undefined,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    const u = req.user;
    const parsedStatus = status === 'pending' || status === 'rejected' || status === 'approved' ? status : undefined;
    return this.moderationService.listStaffReviews(u.role, u.userId, {
      ...(parsedStatus ? { status: parsedStatus } : {}),
      ...(modelId ? { modelId } : {}),
    });
  }

  @Post('reviews')
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiOperation({ summary: 'Создать отзыв на анкету из админки (сразу опубликовать или на модерацию)' })
  async createReview(
    @Body() body: CreateStaffReviewDto,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    const u = req.user;
    return this.moderationService.createStaffReview(body, u.role, u.userId);
  }

  @Delete('reviews/:id')
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiOperation({ summary: 'Удалить отзыв' })
  async deleteReview(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    const u = req.user;
    await this.moderationService.deleteReview(id, u.role, u.userId);
    return { ok: true };
  }
}
