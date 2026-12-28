import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsOptional, IsString, MaxLength, MinLength, ArrayMaxSize } from 'class-validator';
import { ArticlesService } from './articles.service';
import { MinioService } from '../profiles/minio.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';

const COVER_MAX_BYTES = 15 * 1024 * 1024;
const COVER_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif']);

export class SaveArticleDto {
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  slug!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(255)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  subtitle?: string;

  @IsString()
  @MinLength(10)
  @MaxLength(20000)
  content!: string;

  /** Блочное содержимое (абзацы/подзаголовки/цитаты/фото). Нормализуется сервером; пусто — рендер из content. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  blocks?: unknown[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  imageUrl?: string;

  /** Дата, под которой статья показывается на сайте (ISO или YYYY-MM-DD). Пусто — авто при публикации. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  publishedAt?: string;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

@ApiTags('Articles')
@Controller('articles')
export class ArticlesController {
  constructor(
    private readonly articlesService: ArticlesService,
    private readonly minioService: MinioService,
  ) {}

  @Post('image-presign')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.ARTICLES_MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Presigned PUT для загрузки обложки статьи в хранилище (staff)' })
  async presignCover(@Body() body: { fileName?: string; mimeType?: string; fileSize?: number }) {
    const fileName = typeof body?.fileName === 'string' ? body.fileName.trim() : '';
    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const fileSize = typeof body?.fileSize === 'number' ? body.fileSize : NaN;
    if (!fileName || fileName.length > 200) {
      throw new BadRequestException('Invalid fileName');
    }
    if (!mimeType || !COVER_MIME.has(mimeType)) {
      throw new BadRequestException('Разрешены изображения: JPEG, PNG, WebP, GIF, AVIF, HEIC');
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > COVER_MAX_BYTES) {
      throw new BadRequestException(`Размер файла не более ${COVER_MAX_BYTES / 1024 / 1024} МБ`);
    }
    const result = await this.minioService.generateUploadUrl(fileName, mimeType, fileSize);
    return {
      uploadUrl: result.uploadUrl,
      storageKey: result.storageKey,
      cdnUrl: result.cdnUrl,
      expiresAt: result.expiresAt.toISOString(),
    };
  }

  @Get()
  @ApiOperation({ summary: 'Опубликованные статьи (карточки) — публично' })
  async listPublished() {
    return this.articlesService.listPublished();
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.ARTICLES_MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Все статьи, включая черновики (admin/moderator)' })
  async listAll() {
    return this.articlesService.listAll();
  }

  @Get('slug/:slug')
  @ApiOperation({ summary: 'Страница опубликованной статьи (публично)' })
  @ApiResponse({ status: 404, description: 'Статья не найдена или не опубликована' })
  async getBySlug(@Param('slug') slug: string) {
    const article = await this.articlesService.findPublishedBySlug(slug);
    if (!article) throw new NotFoundException('Article not found');
    return article;
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.ARTICLES_MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Создать статью (admin/moderator)' })
  async create(@Body() body: SaveArticleDto, @Request() req: { user: { userId: string } }) {
    return this.articlesService.create(body, req.user.userId);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.ARTICLES_MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Обновить статью (admin/moderator)' })
  async update(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() body: SaveArticleDto) {
    return this.articlesService.update(id, body);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR, Role.ARTICLES_MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Удалить статью (admin/moderator)' })
  async remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    await this.articlesService.remove(id);
    return { ok: true };
  }
}
