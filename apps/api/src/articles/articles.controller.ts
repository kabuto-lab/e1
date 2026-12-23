import { Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { ArticlesService } from './articles.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';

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

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  imageUrl?: string;

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

@ApiTags('Articles')
@Controller('articles')
export class ArticlesController {
  constructor(private readonly articlesService: ArticlesService) {}

  @Get()
  @ApiOperation({ summary: 'Опубликованные статьи (карточки) — публично' })
  async listPublished() {
    return this.articlesService.listPublished();
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR)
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
  @Roles(Role.ADMIN, Role.MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Создать статью (admin/moderator)' })
  async create(@Body() body: SaveArticleDto, @Request() req: { user: { userId: string } }) {
    return this.articlesService.create(body, req.user.userId);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Обновить статью (admin/moderator)' })
  async update(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() body: SaveArticleDto) {
    return this.articlesService.update(id, body);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Удалить статью (admin/moderator)' })
  async remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    await this.articlesService.remove(id);
    return { ok: true };
  }
}
