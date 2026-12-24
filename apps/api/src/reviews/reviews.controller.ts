import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { ReviewsService } from './reviews.service';

export class CreateReviewDto {
  @IsUUID()
  modelId!: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  authorName?: string;

  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  text!: string;
}

@ApiTags('Reviews')
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get('model/:modelId')
  @ApiOperation({ summary: 'Одобренные отзывы на анкету (публично)' })
  async listForModel(@Param('modelId', new ParseUUIDPipe({ version: '4' })) modelId: string) {
    return this.reviewsService.listApprovedForModel(modelId);
  }

  @Get('model/:modelId/stats')
  @ApiOperation({ summary: 'Средняя оценка и число одобренных отзывов (публично)' })
  async statsForModel(@Param('modelId', new ParseUUIDPipe({ version: '4' })) modelId: string) {
    return this.reviewsService.getRatingStats(modelId);
  }

  @Post()
  @Throttle({ default: { limit: 5, ttl: 300000 } })
  @ApiOperation({ summary: 'Оставить отзыв на анкету (без авторизации, уходит на модерацию)' })
  @ApiResponse({ status: 201, description: 'Отзыв принят на модерацию' })
  @ApiResponse({ status: 400, description: 'Ошибка валидации' })
  @ApiResponse({ status: 404, description: 'Анкета не найдена' })
  @ApiResponse({ status: 429, description: 'Слишком много запросов' })
  async create(@Body() body: CreateReviewDto) {
    const review = await this.reviewsService.createReview(body);
    return { ok: true, ...review };
  }
}
