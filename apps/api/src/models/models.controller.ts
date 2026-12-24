/**
 * Models Controller - endpoints для каталога моделей
 */

import { Controller, Get, Post, Put, Delete, Body, Param, Query, Res, UseGuards, Request, BadRequestException, NotFoundException, ForbiddenException, Optional, ParseUUIDPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { IsString, IsOptional, IsNumber, IsEnum, IsArray, IsBoolean, IsUUID, MinLength, MaxLength, Min, Max, IsInt, ValidateNested, ArrayMaxSize } from 'class-validator';
import { Type } from 'class-transformer';
import { ModelsService } from './models.service';
import { MediaService } from '../media/media.service';
import { JwtAuthGuard, type RequestWithUser } from '../auth/guards/jwt-auth.guard';
import { RolesGuard, Roles, Role } from '../auth/guards/roles.guard';
import { BotSecretGuard } from '../auth/guards/bot-secret.guard';
import { TelegramRelayService } from '../telegram-relay/telegram-relay.service';
import { EmployeesService } from '../employees/employees.service';
import { BoostsService } from '../boosts/boosts.service';
import { toPublicMediaFile, toPublicModelProfile, type PublicModelProfile } from './public-model.serializer';
import { signViewToken, verifyViewToken } from './view-token';
import { ReviewsService } from '../reviews/reviews.service';
import type { BoostTier, ModelProfile, ModelProgram } from '@escort/db';
import type { ModelProgramEditorState } from './models.service';

type CatalogMedia = { id: string; url: string; fileType: 'photo' | 'video' };
type CatalogModelProfile = PublicModelProfile & { media: CatalogMedia[]; activeBoostTier?: BoostTier | null };
type ModelProfileWithPrograms = PublicModelProfile & { programs: ModelProgram[] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ContactRequestDto {
  @IsString() telegramId: string;
  @IsOptional() @IsString() telegramUsername?: string;
}

class PhysicalAttributesDto {
  @IsOptional() @IsNumber() age?: number;
  @IsOptional() @IsNumber() height?: number;
  @IsOptional() @IsNumber() weight?: number;
  @IsOptional() @IsNumber() bustSize?: number;
  @IsOptional() @IsEnum(['natural', 'silicone']) bustType?: string;
  @IsOptional() @IsEnum(['slim', 'normal', 'curvy', 'bbw', 'pear', 'fit']) bodyType?: string;
  @IsOptional() @IsEnum(['gentle', 'active', 'adaptable']) temperament?: string;
  @IsOptional() @IsEnum(['active', 'passive', 'universal']) sexuality?: string;
  @IsOptional() @IsString() hairColor?: string;
  @IsOptional() @IsString() eyeColor?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() country?: string;
  @IsOptional() @IsString() @MaxLength(100) district?: string;
  @IsOptional() @IsString() @MaxLength(100) metro?: string;
}

class CreateModelProfileDto {
  @IsString() @MinLength(1) @MaxLength(100)
  displayName: string;

  @IsOptional() @IsString() @MaxLength(100)
  slug?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  biography?: string;

  @IsOptional() @ValidateNested() @Type(() => PhysicalAttributesDto)
  physicalAttributes?: PhysicalAttributesDto;

  @IsOptional() @IsArray() @IsString({ each: true })
  languages?: string[];

  @IsOptional() @IsArray() @IsString({ each: true })
  psychotypeTags?: string[];

  @IsOptional() @IsNumber() @Min(0)
  rateHourly?: number;

  @IsOptional() @IsNumber() @Min(0)
  rateOvernight?: number;

  @IsOptional() @IsBoolean()
  isPublished?: boolean;

  /** Шаблоны справочника, которые сразу копируются в анкету при создании. */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID(undefined, { each: true })
  programIds?: string[];
}

class HeroSliderTypographyDto {
  @IsOptional()
  @IsEnum(['unbounded', 'inter', 'playfair', 'space_grotesk', 'system'])
  fontKey?: 'unbounded' | 'inter' | 'playfair' | 'space_grotesk' | 'system';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  textColor?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  metaColor?: string;
}

class UpdateModelProfileDto {
  @IsOptional() @IsString() displayName?: string;
  @IsOptional() @IsString() slug?: string;
  @IsOptional() @IsString() rateHourly?: string;
  @IsOptional() @IsString() rateOvernight?: string;
  @IsOptional() @IsArray() psychotypeTags?: string[];
  @IsOptional() @IsArray() languages?: string[];
  /** Полная замена выбранных позиций общего справочника; пустой массив снимает выбор. */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID(undefined, { each: true }) programIds?: string[];
  /** Собственные позиции модели вне справочника (sourceProgramId IS NULL) — удалить вместе с анкетой. */
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID(undefined, { each: true }) detachProgramIds?: string[];
  @IsOptional() @ValidateNested() @Type(() => PhysicalAttributesDto) physicalAttributes?: any;
  @IsOptional() @IsString() videoWalkthroughUrl?: string;
  @IsOptional() @IsString() biography?: string;
  @IsOptional() @IsBoolean() isPublished?: boolean;
  /** Пустая строка — сбросить главное фото в профиле */
  @IsOptional() @IsString() mainPhotoUrl?: string;
  /** Публичные контакты модели (телефон открывается по клику, мессенджеры — плитками) */
  @IsOptional() @IsString() @MaxLength(120) contactTelegram?: string;
  @IsOptional() @IsString() @MaxLength(40) contactPhone?: string;
  @IsOptional() @IsString() @MaxLength(40) contactWhatsapp?: string;
  @IsOptional() @IsString() @MaxLength(120) contactMax?: string;
  @IsOptional() @IsString() @MaxLength(255) contactEmail?: string;
  /** Скрыть кнопки мессенджеров в публичной анкете (только ADMIN/MODERATOR). */
  @IsOptional() @IsBoolean() contactsHidden?: boolean;
  /** Доля менеджера (0..1) от 95%-пула; только ADMIN может её менять (см. update() ниже). */
  @IsOptional() @IsString() managerCommissionRate?: string;
  /** Комиссия площадки (0..1) для этой модели; только ADMIN/MODERATOR может её менять (см. update() ниже). */
  @IsOptional() @IsString() platformCommissionRate?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => HeroSliderTypographyDto)
  heroSliderTypography?: HeroSliderTypographyDto;
}

class CustomProgramUpsertDto {
  @IsString() @MaxLength(80) clientKey!: string;
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsUUID() sourceProgramId?: string;
  @IsEnum(['program', 'addon']) kind!: 'program' | 'addon';
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(1440) durationMinutes?: number | null;
  @IsOptional() @IsString() @MaxLength(20) price?: string | null;
  @IsOptional() @IsBoolean() priceFrom?: boolean;
  @IsOptional() @IsString() @MaxLength(255) priceLabel?: string | null;
  @IsBoolean() selected!: boolean;
}

class SyncModelProgramsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID(undefined, { each: true }) selectedIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CustomProgramUpsertDto) upserts?: CustomProgramUpsertDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID(undefined, { each: true }) deleteIds?: string[];
}

@ApiTags('Models')
@Controller('models')
export class ModelsController {
  constructor(
    private readonly modelsService: ModelsService,
    private readonly mediaService: MediaService,
    private readonly telegramRelayService: TelegramRelayService,
    private readonly employeesService: EmployeesService,
    private readonly boostsService: BoostsService,
    @Optional() private readonly configService?: ConfigService,
    /** Опционально: средний рейтинг отзывов на карточках каталога. */
    @Optional() private readonly reviewsService?: ReviewsService,
  ) {}

  /** Подклеивает ratingAvg/ratingCount одобренных отзывов (для карточек каталога). */
  private async withRatingStats<T extends { id?: string }>(profiles: T[]): Promise<T[]> {
    if (!this.reviewsService) return profiles;
    const ids = profiles.map((p) => p.id).filter((id): id is string => typeof id === 'string');
    if (ids.length === 0) return profiles;
    const stats = await this.reviewsService.getRatingAveragesForModels(ids);
    return profiles.map((p) => {
      const s = p.id ? stats.get(p.id) : undefined;
      return s ? { ...p, ratingAvg: s.avg, ratingCount: s.count } : p;
    });
  }

  /** Батч-приложение публичных фото/видео и активных бустов к списку профилей (для каталога). */
  private async withMedia(profiles: ModelProfile[], withBoosts = false): Promise<CatalogModelProfile[]> {
    const ids = profiles.map((p) => p.id);
    const [mediaByModel, boostTiers] = await Promise.all([
      this.mediaService.getPublicMediaForModels(ids),
      withBoosts ? this.boostsService.getActiveTiers(ids) : Promise.resolve({} as Record<string, BoostTier>),
    ]);
    const isActive = (p: ModelProfile) => !('isPlacementActive' in p) || Boolean((p as ModelProfile & { isPlacementActive?: boolean }).isPlacementActive);
    const secret = this.getViewTokenSecret();
    return profiles.map((p) => ({
      ...toPublicModelProfile(p),
      ...('isPlacementActive' in p ? { isPlacementActive: Boolean(p.isPlacementActive) } : {}),
      ...(isActive(p) ? { viewToken: signViewToken(p.id, secret) } : {}),
      media: (mediaByModel[p.id] ?? []).map(toPublicMediaFile),
      ...(withBoosts ? { activeBoostTier: boostTiers[p.id] ?? null } : {}),
    }));
  }

  private async withPrograms(profile: ModelProfile, allowInactiveContacts = false): Promise<ModelProfileWithPrograms> {
    return { ...toPublicModelProfile(profile, allowInactiveContacts), programs: await this.modelsService.getProgramsForModel(profile.id) };
  }

  @Get('program-catalog')
  @ApiOperation({ summary: 'Общий справочник программ и дополнительных услуг моделей' })
  async getProgramCatalog(): Promise<ModelProgram[]> {
    return this.modelsService.getProgramCatalog();
  }

  @Get('promoted')
  @ApiOperation({ summary: 'Все продвигаемые анкеты для блока на главной (FIFO по времени оплаты буста)' })
  @ApiQuery({ name: 'city', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'До 24 анкет, по умолчанию 24' })
  async getPromoted(
    @Query('city') city: string | undefined,
    @Query('limit') limit: string | undefined,
  ): Promise<CatalogModelProfile[]> {
    const profiles = await this.modelsService.findPromotedPublic(
      city?.trim() || undefined,
      Math.min(24, Math.max(1, parseInt(limit ?? '', 10) || 24)),
    );
    return this.withRatingStats(await this.withMedia(profiles, true));
  }

  @Get('public/batch')
  @ApiOperation({ summary: 'Пакетная выдача публичных анкет по slug (для гостевого избранного)' })
  @ApiQuery({ name: 'slugs', required: true, type: String, description: 'До 50 slug через запятую' })
  async getPublicBatch(@Query('slugs') slugsParam: string): Promise<CatalogModelProfile[]> {
    const slugs = Array.from(new Set(
      String(slugsParam ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    )).slice(0, 50);
    if (slugs.length === 0) return [];
    const profiles = await this.modelsService.findBySlugsPublic(slugs);
    return this.withRatingStats(await this.withMedia(profiles));
  }

  @Get()
  @ApiOperation({ summary: 'Каталог моделей с фильтрами' })
  @ApiQuery({ name: 'search', required: false, type: String, description: 'Подстрока в displayName, регистронезависимо' })
  @ApiQuery({ name: 'availabilityStatus', required: false, enum: ['offline', 'online', 'in_shift', 'busy'] })
  @ApiQuery({ name: 'verificationStatus', required: false, enum: ['pending', 'verified', 'rejected'] })
  @ApiQuery({ name: 'eliteStatus', required: false, type: Boolean })
  @ApiQuery({ name: 'city', required: false, type: String, description: 'Точное совпадение с physicalAttributes.city' })
  @ApiQuery({ name: 'country', required: false, type: String, description: 'Точное совпадение с physicalAttributes.country' })
  @ApiQuery({ name: 'ageMin', required: false, type: Number })
  @ApiQuery({ name: 'ageMax', required: false, type: Number })
  @ApiQuery({ name: 'heightMin', required: false, type: Number })
  @ApiQuery({ name: 'heightMax', required: false, type: Number })
  @ApiQuery({ name: 'weightMin', required: false, type: Number })
  @ApiQuery({ name: 'weightMax', required: false, type: Number })
  @ApiQuery({ name: 'bustMin', required: false, type: Number })
  @ApiQuery({ name: 'bustMax', required: false, type: Number })
  @ApiQuery({ name: 'priceMin', required: false, type: Number })
  @ApiQuery({ name: 'priceMax', required: false, type: Number })
  @ApiQuery({ name: 'districtOrMetro', required: false, type: String, description: 'Подстрока в районе или метро' })
  @ApiQuery({ name: 'premiumOnly', required: false, type: Boolean, description: 'Только Премиум (ставка от 15 000 ₽/час)' })
  @ApiQuery({ name: 'hasVideoOnly', required: false, type: Boolean, description: 'Только анкеты с одобренным видео' })
  @ApiQuery({ name: 'activeContactsOnly', required: false, type: Boolean, description: 'Только анкеты с открытыми контактами прямо сейчас' })
  @ApiQuery({ name: 'programIds', required: false, type: String, description: 'UUID программ через запятую или повторяющийся параметр' })
  @ApiQuery({ name: 'createdAfter', required: false, type: String, description: 'ISO-дата: только анкеты, созданные после неё («Свежачок»)' })
  @ApiQuery({ name: 'excludeIds', required: false, type: String, description: 'UUID анкет через запятую — исключить из выдачи (дедупликация с «Топ анкеты»)' })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  @ApiQuery({ name: 'orderBy', required: false, enum: ['rating', 'createdAt', 'displayName', 'price'] })
  @ApiQuery({ name: 'order', required: false, enum: ['asc', 'desc'] })
  async getCatalog(
    @Query() query: any,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CatalogModelProfile[]> {
    const nonNeg = (v: unknown): number | undefined => {
      if (v === undefined || v === null || v === '') return undefined;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    };
    const rawProgramIds: string[] = Array.isArray(query.programIds)
      ? query.programIds.flatMap((v: unknown) => String(v).split(','))
      : typeof query.programIds === 'string'
        ? query.programIds.split(',')
        : [];
    const programIds = [...new Set(rawProgramIds.map((s) => s.trim()).filter((s) => UUID_RE.test(s)))].slice(0, 20);
    const rawExcludeIds: string[] = Array.isArray(query.excludeIds)
      ? query.excludeIds.flatMap((v: unknown) => String(v).split(','))
      : typeof query.excludeIds === 'string'
        ? query.excludeIds.split(',')
        : [];
    const excludeIds = [...new Set(rawExcludeIds.map((s) => s.trim()).filter((s) => UUID_RE.test(s)))].slice(0, 30);
    const createdAfterTs = typeof query.createdAfter === 'string' && query.createdAfter.length <= 40
      ? Date.parse(query.createdAfter)
      : NaN;

    const filters = {
      search: query.search ? String(query.search).slice(0, 80) : undefined,
      availabilityStatus: query.availabilityStatus,
      verificationStatus: query.verificationStatus,
      eliteStatus: query.eliteStatus === 'true',
      city: query.city || undefined,
      country: query.country || undefined,
      ageMin: nonNeg(query.ageMin),
      ageMax: nonNeg(query.ageMax),
      heightMin: nonNeg(query.heightMin),
      heightMax: nonNeg(query.heightMax),
      weightMin: nonNeg(query.weightMin),
      weightMax: nonNeg(query.weightMax),
      bustMin: nonNeg(query.bustMin),
      bustMax: nonNeg(query.bustMax),
      priceMin: nonNeg(query.priceMin),
      priceMax: nonNeg(query.priceMax),
      districtOrMetro: query.districtOrMetro ? String(query.districtOrMetro).slice(0, 80) : undefined,
      premiumOnly: query.premiumOnly === 'true',
      hasVideoOnly: query.hasVideoOnly === 'true',
      activeContactsOnly: query.activeContactsOnly === 'true',
      programIds: programIds.length > 0 ? programIds : undefined,
      createdAfter: Number.isFinite(createdAfterTs) ? new Date(createdAfterTs).toISOString() : undefined,
      featuredNewFirst: query.featuredNewFirst === 'true',
      excludeIds: excludeIds.length > 0 ? excludeIds : undefined,
      limit: Math.min(100, Math.max(1, parseInt(query.limit) || 50)),
      offset: Math.max(0, parseInt(query.offset) || 0),
      orderBy: query.orderBy as 'rating' | 'createdAt' | 'displayName' | 'price',
      order: query.order as 'asc' | 'desc',
    };

    const [profiles, total] = await Promise.all([
      this.modelsService.getCatalog(filters),
      this.modelsService.countCatalog(filters),
    ]);
    res.setHeader('X-Total-Count', String(total));
    return this.withRatingStats(await this.withMedia(profiles, true));
  }

  @Get('my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Модели текущего пользователя (admin видит все, manager — только свои)' })
  async getMyModels(
    @Request() req: RequestWithUser,
    @Query() query: any,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ModelProfile[]> {
    const user = req.user!;
    const filters: any = {
      limit: query.limit ? parseInt(query.limit) : 50,
      offset: query.offset ? parseInt(query.offset) : 0,
      orderBy: query.orderBy as 'rating' | 'createdAt' | 'displayName',
      order: query.order as 'asc' | 'desc',
      search: query.search ? String(query.search) : undefined,
      availabilityStatus: query.availabilityStatus as 'offline' | 'online' | 'in_shift' | 'busy' | undefined,
      isPublished: query.isPublished === 'true' ? true : query.isPublished === 'false' ? false : undefined,
      verificationStatus: query.verificationStatus === 'pending' || query.verificationStatus === 'verified' || query.verificationStatus === 'rejected'
        ? query.verificationStatus
        : undefined,
    };

    if (user.role === 'admin' || user.role === 'moderator') {
      filters.includeDrafts = true;
    } else if (user.role === 'employee') {
      const managerId = await this.modelsService.getEmployeeManagerId(user.userId);
      if (!managerId) {
        res.setHeader('X-Total-Count', '0');
        return [];
      }
      filters.managerId = managerId;
    } else {
      filters.managerId = user.userId;
    }

    const [rawProfiles, total] = await Promise.all([
      this.modelsService.getCatalog(filters),
      this.modelsService.countCatalog(filters),
    ]);
    res.setHeader('X-Total-Count', String(total));
    // Подтягиваем главное фото/медиа и для staff-списка, чтобы обложки в админке не были пустыми.
    const profiles = await this.withMedia(rawProfiles, true);
    if (user.role === 'admin' || user.role === 'moderator') {
      const ids = profiles.map((p) => p.id).filter((id): id is string => typeof id === 'string');
      const enrichment = await this.modelsService.getAdminListEnrichment(ids);
      for (const profile of profiles as any[]) {
        const extra = enrichment.get(profile.id);
        if (extra) Object.assign(profile, extra);
      }
      // Флаги витрины выпадают из строгого публичного сериализатора (toPublicModelProfile) —
      // возвращаем их для staff-списка, иначе тумблеры «Топ/Новая/Бессрочно» сбрасываются.
      const showcaseById = new Map(rawProfiles.map((p) => [p.id, p]));
      for (const profile of profiles as any[]) {
        const raw = showcaseById.get(profile.id);
        if (!raw) continue;
        profile.permanentPlacement = Boolean(raw.permanentPlacement);
        profile.isFeaturedTop = Boolean(raw.isFeaturedTop);
        profile.isFeaturedNew = Boolean(raw.isFeaturedNew);
      }
    }
    return profiles as unknown as ModelProfile[];
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Анкета текущей модели по JWT' })
  @ApiResponse({ status: 200, description: 'Анкета найдена' })
  @ApiResponse({ status: 404, description: 'Анкета не привязана к аккаунту' })
  async getMe(@Request() req: RequestWithUser): Promise<ModelProfileWithPrograms> {
    const profile = await this.modelsService.findByUserId(req.user!.userId);
    if (!profile) {
      throw new NotFoundException('Model profile not linked to this account');
    }
    return this.withPrograms(profile);
  }

  @Get('me/programs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.ADMIN, Role.MODERATOR, Role.EMPLOYEE)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Шаблоны справочника, собственные программы/настройки модели и выбранные позиции' })
  async getMyPrograms(@Request() req: RequestWithUser): Promise<ModelProgramEditorState> {
    const profile = await this.modelsService.findByUserId(req.user!.userId);
    if (!profile) throw new NotFoundException('Model profile not linked to this account');
    return this.modelsService.getModelProgramEditorState(profile.id);
  }

  @Put(':id/programs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODEL, Role.MODERATOR, Role.EMPLOYEE)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Сохранить собственные программы модели и выбранные позиции анкеты' })
  async syncPrograms(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() body: SyncModelProgramsDto,
  ): Promise<ModelProgramEditorState> {
    const role = req.user!.role;
    const current = await this.modelsService.findById(id);
    if (!current) throw new NotFoundException('Profile not found');
    if (role === Role.EMPLOYEE) {
      const access = await this.employeesService.getAccess(req.user!.userId);
      if (!access?.canEditModels || current.managerId !== access.managerId) {
        throw new ForbiddenException('Not allowed to edit this profile');
      }
    } else if (role === Role.MODEL && current.userId !== req.user!.userId) {
      throw new ForbiddenException('Not your profile');
    } else if (role === Role.MANAGER && current.managerId !== req.user!.userId) {
      throw new ForbiddenException('Not your model');
    }
    return this.modelsService.syncModelPrograms(id, body);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Статистика по моделям' })
  async getStats(): Promise<any> {
    return this.modelsService.getStats();
  }

  /** Строго до @Get(':slug') — иначе Nest может неверно сопоставить сегмент `id`. Только владелец или staff (включает черновики). */
  @Get('id/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Профиль модели по ID (владелец или staff)' })
  @ApiResponse({ status: 404, description: 'Профиль не найден' })
  async getById(@Param('id') id: string, @Request() req: RequestWithUser) {
    const profile = await this.modelsService.findById(id);
    if (!profile) {
      throw new NotFoundException('Model profile not found');
    }
    const role = req.user!.role;
    const isStaff = role === Role.ADMIN || role === Role.MODERATOR || (role === Role.MANAGER && profile.managerId === req.user!.userId);
    if (!isStaff && profile.userId !== req.user!.userId) {
      throw new ForbiddenException('Not your profile');
    }
    return { ...profile, programs: await this.modelsService.getProgramsForModel(profile.id) };
  }

  /** Строго до @Get(':slug') */
  @Get(':id/telegram-availability')
  @ApiOperation({ summary: 'Есть ли у анкеты доступный relay-канал в Telegram (для disable кнопки на фронте)' })
  async getTelegramAvailability(@Param('id') id: string): Promise<{ available: boolean }> {
    return { available: await this.telegramRelayService.isAvailable(id) };
  }

  /** Строго до @Get(':slug') */
  @Post(':id/telegram-contact-token')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Одноразовый deep-link на бота для анонимной relay-переписки по анкете (не раскрывает telegram ни одной из сторон)',
  })
  async getTelegramContactToken(
    @Param('id') id: string,
    @Request() req: RequestWithUser,
  ): Promise<{ deepLink: string | null }> {
    return this.telegramRelayService.createContactToken(id, req.user!.userId);
  }

  @Post(':id/contact-request')
  @UseGuards(BotSecretGuard)
  @ApiOperation({ summary: 'Клиент открыл /start model_<id> в боте — уведомить менеджера/модель (bot-only)' })
  async contactRequest(
    @Param('id') id: string,
    @Body() body: ContactRequestDto,
  ): Promise<{ notified: boolean; displayName: string }> {
    return this.modelsService.sendContactRequestNotification(id, body.telegramId, body.telegramUsername);
  }

  /** Строго до @Get(':slug') — legacy-ручка получения телефона (в публичном UI блок телефона скрыт). */
  @Get(':slug/phone')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Публичный телефон модели (по клику на сайте, без привязки к брони)' })
  @ApiResponse({ status: 200, description: 'Телефон модели или null, если не указан' })
  @ApiResponse({ status: 404, description: 'Профиль не найден' })
  async getPublicPhone(@Param('slug') slug: string): Promise<{ phone: string | null }> {
    const profile = await this.modelsService.findBySlugPublic(slug);
    if (!profile || !profile.isPlacementActive) {
      throw new NotFoundException('Model profile not found');
    }
    if (profile.contactsHidden) {
      return { phone: null };
    }
    return { phone: profile.contactPhone?.trim() || null };
  }

  private getViewTokenSecret(): string {
    const secret = this.configService?.get<string>('JWT_SECRET') ?? process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is not configured');
    return secret;
  }

  @Get(':slug')
  @ApiOperation({ summary: 'Профиль модели по slug (без активного показа — контакты по токену ?t= с TTL 1 час)' })
  @ApiQuery({ name: 't', required: false, type: String, description: 'Подписанный токен просмотра из ссылки /models/<slug>?t=...' })
  @ApiResponse({ status: 200, description: 'Профиль найден' })
  @ApiResponse({ status: 404, description: 'Профиль не найден' })
  async getBySlug(@Param('slug') slug: string, @Query('t') token?: string) {
    const profile = await this.modelsService.findBySlugPublic(slug);
    if (!profile) {
      throw new NotFoundException('Model profile not found');
    }
    const secret = this.getViewTokenSecret();
    const withPublicContacts = async () => {
      const data = await this.withPrograms(profile, true);
      if (!profile.contactsHidden) return data;
      return { ...data, contactTelegram: null, contactWhatsapp: null, contactMax: null };
    };

    if (profile.isPlacementActive) {
      // Анкета в каталоге: выдаём подписанный токен на 1 час для шаринга ссылки с контактами.
      return {
        ...(await withPublicContacts()),
        isPlacementActive: true,
        hasViewGrant: true,
        viewToken: signViewToken(profile.id, secret),
      };
    }

    if (verifyViewToken(token, profile.id, secret)) {
      // Показ завершён, но ссылка с валидным токеном была выдана меньше часа назад во время показа.
      return { ...(await withPublicContacts()), isPlacementActive: false, hasViewGrant: true };
    }

    // Прямая ссылка без активного показа и валидного токена: скрыты только контакты —
    // сама анкета (параметры, галерея, программы) открыта.
    const data = await this.withPrograms(profile, true);
    return {
      ...data,
      contactTelegram: null,
      contactWhatsapp: null,
      contactMax: null,
      isPlacementActive: false,
      hasViewGrant: false,
    };
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Создать профиль модели (сотрудник не может — только редактировать существующие, если разрешено)' })
  @ApiResponse({ status: 201, description: 'Профиль создан' })
  async create(@Request() req: RequestWithUser, @Body() body: CreateModelProfileDto): Promise<ModelProfile> {
    return this.modelsService.createFullProfile({
      ...body,
      managerId: req.user!.userId,
    });
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODEL, Role.MODERATOR, Role.EMPLOYEE)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Обновить профиль модели (сотрудник — только анкеты своего менеджера, с canEditModels)' })
  async update(
    @Request() req: RequestWithUser,
    @Param('id') id: string,
    @Body() body: UpdateModelProfileDto,
  ): Promise<ModelProfile> {
    const role = req.user!.role;

    // Раньше владение проверялось только для employee (полностью) и для manager (только
    // поле isPublished) — модель могла отредактировать ЧУЖУЮ анкету (rateHourly, контакты,
    // биографию и т.д.) через тот же PUT /models/:id, что использует её собственная страница
    // редактирования, просто подставив чужой id. Теперь владение проверяется для всех ролей
    // с самого начала, единым запросом.
    const current = await this.modelsService.findById(id);
    if (!current) {
      throw new NotFoundException('Profile not found');
    }
    if (role === Role.EMPLOYEE) {
      const access = await this.employeesService.getAccess(req.user!.userId);
      if (!access?.canEditModels || current.managerId !== access.managerId) {
        throw new ForbiddenException('Not allowed to edit this profile');
      }
    } else if (role === Role.MODEL) {
      if (current.userId !== req.user!.userId) {
        throw new ForbiddenException('Not your profile');
      }
    } else if (role === Role.MANAGER) {
      if (current.managerId !== req.user!.userId) {
        throw new ForbiddenException('Not your model');
      }
    }

    const patch: UpdateModelProfileDto = { ...body };
    // managerCommissionRate / platformCommissionRate — только ADMIN/MODERATOR
    // (страница «Пользователи → Доли»); ни менеджер, ни модель не должны сами
    // назначать себе долю или занижать комиссию площадки.
    const canSetShare = role === Role.ADMIN || role === Role.MODERATOR;
    if (patch.managerCommissionRate !== undefined && !canSetShare) {
      delete patch.managerCommissionRate;
    }
    if (patch.platformCommissionRate !== undefined && !canSetShare) {
      delete patch.platformCommissionRate;
    }
    // Публикация/скрытие анкеты — ADMIN/MODERATOR и владеющий MANAGER (уже проверено выше);
    // сотрудник публиковать/скрывать не может даже с canEditModels — решение остаётся за менеджером.
    if (patch.isPublished !== undefined && role === Role.EMPLOYEE) {
      delete patch.isPublished;
    }
    // Скрытие/открытие контактов в публичной анкете — только ADMIN/MODERATOR.
    if (patch.contactsHidden !== undefined && !canSetShare) {
      delete patch.contactsHidden;
    }
    if (patch.programIds !== undefined) {
      const { programIds, detachProgramIds, ...updates } = patch;
      return this.modelsService.updateProfileWithPrograms(id, updates, programIds, detachProgramIds);
    }
    return this.modelsService.updateProfile(id, patch);
  }

  @Put(':id/featured')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Флаги витрины анкеты: закрепление в «Топ анкеты», «Новые» и бессрочный показ' })
  async setFeatured(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { top?: boolean; fresh?: boolean; permanent?: boolean },
  ): Promise<ModelProfile> {
    if (body.top === undefined && body.fresh === undefined && body.permanent === undefined) {
      throw new BadRequestException('Укажите top, fresh или permanent');
    }
    return this.modelsService.setFeatured(id, { top: body.top, fresh: body.fresh, permanent: body.permanent });
  }

  @Put(':id/set-main-photo')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Установить главное фото модели (модель — своя анкета, менеджер — анкеты своих моделей)' })
  async setMainPhoto(
    @Param('id') modelId: string,
    @Body() body: { photoUrl: string },
    @Request() req: RequestWithUser,
  ): Promise<ModelProfile> {
    const profile = await this.modelsService.findById(modelId);
    if (!profile) {
      throw new BadRequestException('Profile not found');
    }

    const role = req.user!.role;
    if (role === 'model' && profile.userId !== req.user!.userId) {
      throw new ForbiddenException('Not your profile');
    }
    if (role === 'manager' && profile.managerId !== req.user!.userId) {
      throw new ForbiddenException('Not your model');
    }

    const photoUrl = body?.photoUrl ?? (body as unknown as { mainPhotoUrl?: string })?.mainPhotoUrl;
    if (!photoUrl || typeof photoUrl !== 'string') {
      throw new BadRequestException('Поле photoUrl обязательно');
    }
    return this.modelsService.setMainPhoto(modelId, photoUrl);
  }

  @Put(':id/availability')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.MODEL, Role.MANAGER, Role.EMPLOYEE)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Обновить статус доступности (модель — своя анкета, менеджер/сотрудник — анкеты своего менеджера)' })
  async updateAvailability(
    @Param('id') id: string,
    @Body('status') status: 'offline' | 'online' | 'in_shift' | 'busy',
    @Body('nextAvailableAt') nextAvailableAt: string | undefined,
    @Request() req: RequestWithUser,
  ): Promise<ModelProfile> {
    const profile = await this.modelsService.findById(id);
    if (!profile || !profile.userId) {
      throw new BadRequestException('Profile not found');
    }

    const role = req.user!.role;
    if (role === 'model' && profile.userId !== req.user!.userId) {
      throw new ForbiddenException('Not your profile');
    }
    if (role === 'manager' && profile.managerId !== req.user!.userId) {
      throw new ForbiddenException('Not your model');
    }
    if (role === 'employee') {
      const managerId = await this.modelsService.getEmployeeManagerId(req.user!.userId);
      if (!managerId || profile.managerId !== managerId) {
        throw new ForbiddenException('Not your team\'s model');
      }
    }

    return this.modelsService.updateAvailability(profile.userId, status, nextAvailableAt ? new Date(nextAvailableAt) : undefined);
  }

  @Put(':id/operator')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Назначить оператора анкеты (менеджер или его сотрудник) — null снимает назначение' })
  async setOperator(
    @Param('id') id: string,
    @Body('operatorUserId') operatorUserId: string | null,
    @Body('operatorTelegramAccountId') operatorTelegramAccountId: string | null | undefined,
    @Request() req: RequestWithUser,
  ): Promise<ModelProfile> {
    return this.modelsService.setOperator(id, operatorUserId, req.user!.userId, req.user!.role, operatorTelegramAccountId);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.MANAGER, Role.MODERATOR)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Удалить профиль модели (Admin/Moderator — любой, Manager — только свои анкеты)' })
  @ApiResponse({ status: 200, description: 'Профиль удалён' })
  @ApiResponse({ status: 403, description: 'Manager пытается удалить не свою анкету' })
  @ApiResponse({ status: 404, description: 'Профиль не найден' })
  async delete(@Param('id') id: string, @Request() req: RequestWithUser): Promise<void> {
    const profile = await this.modelsService.findById(id);
    if (!profile) {
      throw new NotFoundException('Profile not found');
    }
    if (req.user!.role === 'manager' && profile.managerId !== req.user!.userId) {
      throw new ForbiddenException('Not your model');
    }
    return this.modelsService.deleteProfile(id);
  }
}
