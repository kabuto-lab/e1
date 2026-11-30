/**
 * Reviews Controller — JWT обязателен для просмотра по модели; клиентские отзывы только с ролью client
 */

import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ReviewsService } from './reviews.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';

class CreateReviewDto {
  @IsUUID()
  bookingId: string;

  @IsUUID()
  modelId: string;

  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  @IsOptional()
  @IsBoolean()
  isAnonymous?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  characteristics?: string[];
}

const COMPLAINT_REASONS = ['insult', 'personal_data', 'confidential_details', 'false_info', 'not_related', 'threat'] as const;

class PostComplaintDto {
  @IsIn(COMPLAINT_REASONS)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

class CreateStaffReviewDto {
  @IsUUID()
  modelId: string;

  /** Имя без подписи дописывает сервер (лимит 60 проверяет сервис). */
  @IsString()
  @MaxLength(255)
  authorName: string;

  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  characteristics?: string[];

  /** Дата из датапикера (YYYY-MM-DD или ISO), не позже сегодняшнего дня. */
  @IsDateString()
  reviewDate: string;
}

class UpdateStaffReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  authorName?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  characteristics?: string[];

  @IsOptional()
  @IsDateString()
  reviewDate?: string;
}

@ApiTags('Reviews')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get('stats')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Статистика отзывов (только admin)' })
  async getStats() {
    return this.reviewsService.getStats();
  }

  @Get('model/:modelId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Отзывы модели (доступ по роли и подписке)' })
  async getByModel(
    @Param('modelId') modelId: string,
    @Query('limit') limit: string | undefined,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    return this.reviewsService.getReviewsForViewer(
      modelId,
      limit ? parseInt(limit, 10) : 50,
      req.user.userId,
      req.user.role,
    );
  }

  @Get('model/:modelId/rating')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Рейтинг модели (одобренные; те же правила доступа)' })
  async getModelRating(
    @Param('modelId') modelId: string,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    return this.reviewsService.getModelRatingForViewer(modelId, req.user.userId, req.user.role);
  }

  @Get('public/model/:modelId')
  @ApiOperation({
    summary: 'Публичные одобренные отзывы (для каталога; текст только у публичных отзывов)',
  })
  async listPublicCatalog(
    @Param('modelId') modelId: string,
    @Query('limit') limit: string | undefined,
  ) {
    return this.reviewsService.listPublicCatalogReviews(modelId, limit ? parseInt(limit, 10) : 20);
  }

  @Post('staff')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER, Role.EMPLOYEE)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Отзыв агентства (admin/moderator — сразу опубликован; manager/employee — на модерацию)',
  })
  async createStaff(@Body() body: CreateStaffReviewDto, @Request() req: { user: { userId: string; role: string } }) {
    return this.reviewsService.createStaffReview({
      authorUserId: req.user.userId,
      authorRole: req.user.role,
      modelId: body.modelId,
      authorName: body.authorName,
      rating: body.rating,
      comment: body.comment,
      characteristics: body.characteristics,
      reviewDate: body.reviewDate,
    });
  }

  @Get('staff/model/:modelId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER, Role.EMPLOYEE)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Одобренные отзывы и отзывы агентства своей анкеты, включая ожидающие модерации' })
  async listStaffCatalog(
    @Param('modelId') modelId: string,
    @Query('limit') limit: string | undefined,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    return this.reviewsService.listStaffCatalogReviews(
      modelId,
      limit ? parseInt(limit, 10) : 50,
      req.user.userId,
      req.user.role,
    );
  }

  @Patch('staff/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.MANAGER, Role.EMPLOYEE)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Редактировать отзыв агентства (клиентские отзывы — 403)' })
  async updateStaff(
    @Param('id') id: string,
    @Body() body: UpdateStaffReviewDto,
    @Request() req: { user: { userId: string; role: string } },
  ) {
    return this.reviewsService.updateStaffReview(id, {
      editorUserId: req.user.userId,
      editorRole: req.user.role,
      authorName: body.authorName,
      rating: body.rating,
      comment: body.comment,
      characteristics: body.characteristics,
      reviewDate: body.reviewDate,
    });
  }

  @Get('my')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.CLIENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Мои отзывы (client, для личного кабинета)' })
  async getMy(@Request() req: { user: { userId: string } }) {
    return this.reviewsService.findMyReviews(req.user.userId);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Отзыв по ID (admin)' })
  async getById(@Param('id') id: string) {
    return this.reviewsService.findById(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.CLIENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Создать отзыв после завершённой встречи (client)' })
  async create(@Body() body: CreateReviewDto, @Request() req: { user: { userId: string } }) {
    return this.reviewsService.createReview({
      ...body,
      clientId: req.user.userId,
    });
  }

  @Post(':id/complaint')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Пожаловаться на отзыв о себе (model)' })
  async complaint(
    @Param('id') id: string,
    @Body() body: PostComplaintDto,
    @Request() req: { user: { userId: string } },
  ) {
    return this.reviewsService.fileComplaint(id, req.user.userId, body.reason, body.comment);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Удалить отзыв (admin)' })
  async delete(@Param('id') id: string) {
    return this.reviewsService.delete(id);
  }
}
