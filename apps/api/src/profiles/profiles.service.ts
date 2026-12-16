/**
 * Profiles Service - Business logic for model profiles
 * Handles CRUD operations, media management, and publication
 */

import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { eq, and, asc, desc, count, sql } from 'drizzle-orm';
import {
  modelProfiles,
  mediaFiles,
  type ModelProfile,
  type NewModelProfile,
  type MediaFile,
} from '@escort/db';
import { MinioService } from './minio.service';
import { applyWatermark } from './watermark.util';
import { EmployeesService } from '../employees/employees.service';
import { ensureStarterPlacement } from '../placement/starter-placement';

@Injectable()
export class ProfilesService {
  private readonly logger = new Logger(ProfilesService.name);

  constructor(
    @Inject('DRIZZLE') private readonly db: any,
    private readonly minioService: MinioService,
    private readonly employeesService: EmployeesService,
  ) {}

  /**
   * Доступ к медиа конкретной анкеты (загрузка/подтверждение/главное фото/удаление) —
   * admin/moderator без ограничений; model — своя анкета; manager — свои анкеты;
   * employee — анкеты своего менеджера, только с canEditModels. modelId=null/undefined
   * (медиатека без привязки к анкете) пропускается без проверки здесь.
   */
  private async assertCanManageModelMedia(modelId: string | null | undefined, userId: string, userRole: string): Promise<void> {
    if (!modelId) return;
    if (userRole === 'admin' || userRole === 'moderator') return;

    const profile = await this.findById(modelId);
    if (!profile) {
      throw new NotFoundException('Model not found');
    }

    if (userRole === 'model') {
      if (profile.userId !== userId) throw new ForbiddenException('Not your profile');
      return;
    }
    if (userRole === 'manager') {
      if (profile.managerId !== userId) throw new ForbiddenException('Not your model');
      return;
    }
    if (userRole === 'employee') {
      const access = await this.employeesService.getAccess(userId);
      if (!access?.canEditModels || profile.managerId !== access.managerId) {
        throw new ForbiddenException('Not allowed to manage this model\'s media');
      }
      return;
    }
    throw new ForbiddenException('Not allowed to manage this model\'s media');
  }

  // ============================================
  // PROFILE CRUD
  // ============================================

  /**
   * Create a new model profile
   */
  async createProfile(
    userId: string | null,
    data: {
      displayName: string;
      slug?: string;
      biography?: string;
      physicalAttributes?: any;
      languages?: string[];
      psychotypeTags?: string[];
      rateHourly?: number;
      rateOvernight?: number;
    },
  ): Promise<ModelProfile> {
    // For demo, skip duplicate check - allow multiple profiles
    // In production, you might want to check if user already has a profile
    // const existing = userId ? await this.findByUserId(userId) : null;
    // if (existing) {
    //   throw new ConflictException('Profile already exists for this user');
    // }

    // Check slug uniqueness if provided
    if (data.slug) {
      const existingSlug = await this.findBySlug(data.slug);
      if (existingSlug) {
        throw new ConflictException('This slug is already taken');
      }
    }

    const slug = data.slug || await this.generateUniqueSlug(data.displayName);

    const newProfile = await this.db
      .insert(modelProfiles)
      .values({
        userId,
        displayName: data.displayName,
        slug,
        biography: data.biography,
        physicalAttributes: {
          ...(data.physicalAttributes ?? {}),
          city: typeof data.physicalAttributes?.city === 'string' && data.physicalAttributes.city.trim()
            ? data.physicalAttributes.city.trim()
            : 'Москва',
        },
        languages: data.languages,
        psychotypeTags: data.psychotypeTags,
        rateHourly: data.rateHourly?.toString(),
        rateOvernight: data.rateOvernight?.toString(),
        verificationStatus: 'pending',
        isPublished: false,
      })
      .returning();

    return newProfile[0];
  }

  /**
   * Find profile by user ID
   */
  async findByUserId(userId: string): Promise<ModelProfile | null> {
    const found = await this.db
      .select()
      .from(modelProfiles)
      .where(eq(modelProfiles.userId, userId))
      .limit(1);
    return found[0] || null;
  }

  /**
   * Find profile by ID
   */
  async findById(id: string): Promise<ModelProfile | null> {
    const found = await this.db
      .select()
      .from(modelProfiles)
      .where(eq(modelProfiles.id, id))
      .limit(1);
    return found[0] || null;
  }

  /**
   * Find profile by slug (public endpoint)
   */
  async findBySlug(slug: string): Promise<ModelProfile | null> {
    const found = await this.db
      .select()
      .from(modelProfiles)
      .where(eq(modelProfiles.slug, slug))
      .limit(1);
    return found[0] || null;
  }

  /**
   * Get published catalog with filters
   */
  async getCatalog(filters?: {
    availabilityStatus?: string;
    eliteStatus?: boolean;
    minAge?: number;
    maxAge?: number;
    location?: string;
    limit?: number;
    offset?: number;
    orderBy?: 'rating' | 'createdAt' | 'displayName';
    order?: 'asc' | 'desc';
    includeUnpublished?: boolean; // NEW: for admin users
  }): Promise<ModelProfile[]> {
    const conditions: any[] = [];

    // Only filter by isPublished if includeUnpublished is not true
    if (!filters?.includeUnpublished) {
      conditions.push(eq(modelProfiles.isPublished, true));
    }

    if (filters?.availabilityStatus) {
      conditions.push(eq(modelProfiles.availabilityStatus, filters.availabilityStatus as any));
    }

    if (filters?.eliteStatus === true) {
      conditions.push(eq(modelProfiles.eliteStatus, true));
    }

    const query = this.db.select().from(modelProfiles);

    if (conditions.length > 0) {
      // @ts-ignore - Drizzle dynamic where
      query.where(and(...conditions));
    }

    // Sorting
    const orderFunc = filters?.order === 'asc' ? asc : desc;
    let orderByColumn;
    switch (filters?.orderBy) {
      case 'rating':
        orderByColumn = modelProfiles.ratingReliability;
        break;
      case 'createdAt':
        orderByColumn = modelProfiles.createdAt;
        break;
      default:
        orderByColumn = modelProfiles.displayName;
    }

    // @ts-ignore
    query.orderBy(orderFunc(orderByColumn));
    // @ts-ignore
    query.limit(filters?.limit || 50);
    // @ts-ignore
    query.offset(filters?.offset || 0);

    // @ts-ignore
    return await query;
  }

  /**
   * Update profile
   */
  async updateProfile(
    id: string,
    updates: Partial<NewModelProfile>,
  ): Promise<ModelProfile> {
    const updated = await this.db
      .update(modelProfiles)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(eq(modelProfiles.id, id))
      .returning();

    if (!updated || updated.length === 0) {
      throw new NotFoundException('Profile not found');
    }

    return updated[0];
  }

  /**
   * Publish/unpublish profile
   */
  async togglePublication(id: string, isPublished: boolean): Promise<ModelProfile> {
    const profile = await this.findById(id);
    if (!profile) {
      throw new NotFoundException('Profile not found');
    }

    // Validate before publishing
    if (isPublished) {
      // TEMPORARILY DISABLED: Allow publishing without photo for testing
      // if (!profile.mainPhotoUrl) {
      //   throw new BadRequestException('Profile must have a main photo before publishing');
      // }
      if (!profile.displayName) {
        throw new BadRequestException('Profile must have a display name');
      }
    }

    const updated = await this.updateProfile(id, {
      isPublished,
      publishedAt: isPublished ? new Date() : null,
    });
    if (isPublished) {
      await ensureStarterPlacement(this.db, updated);
    }
    return updated;
  }

  /**
   * Delete profile
   */
  async deleteProfile(id: string): Promise<void> {
    await this.db.delete(modelProfiles).where(eq(modelProfiles.id, id));
  }

  // ============================================
  // MEDIA MANAGEMENT
  // ============================================

  async getMediaByOwner(userId: string, role: string): Promise<MediaFile[]> {
    if (role === 'admin' || role === 'moderator') {
      return this.db
        .select()
        .from(mediaFiles)
        .orderBy(desc(mediaFiles.createdAt));
    }
    return this.db
      .select()
      .from(mediaFiles)
      .where(eq(mediaFiles.ownerId, userId))
      .orderBy(desc(mediaFiles.createdAt));
  }

  /**
   * Generate presigned URL for media upload
   */
  async generatePresignedUrl(
    userId: string,
    fileName: string,
    mimeType: string,
    fileSize: number,
    modelId: string | undefined,
    userRole: string,
  ): Promise<{
    uploadUrl: string;
    storageKey: string;
    cdnUrl: string;
    mediaId: string;
  }> {
    await this.assertCanManageModelMedia(modelId, userId, userRole);

    // Generate MinIO presigned URL
    const { uploadUrl, storageKey, cdnUrl } = await this.minioService.generateUploadUrl(
      fileName,
      mimeType,
      fileSize,
    );

    // Create media record in database
    const newMedia = await this.db
      .insert(mediaFiles)
      .values({
        ownerId: userId,
        modelId,
        fileType: mimeType.startsWith('image/') ? 'photo' : 'video',
        mimeType,
        fileSize,
        storageKey,
        cdnUrl,
        presignedUrl: uploadUrl,
        presignedExpiresAt: new Date(Date.now() + 3600 * 1000),
        moderationStatus: 'pending',
      })
      .returning();

    return {
      uploadUrl,
      storageKey,
      cdnUrl,
      mediaId: newMedia[0].id,
    };
  }

  /**
   * Confirm media upload after client uploads to MinIO
   */
  async confirmUpload(
    mediaId: string,
    data: {
      cdnUrl?: string;
      metadata?: any;
      modelId?: string;
      sortOrder?: number;
      isPublicVisible?: boolean;
      albumCategory?: string;
    },
    userId: string,
    userRole: string,
  ): Promise<MediaFile> {
    const [existing] = await this.db.select().from(mediaFiles).where(eq(mediaFiles.id, mediaId)).limit(1);
    if (!existing) {
      throw new NotFoundException('Media not found');
    }
    // Без этой проверки любой авторизованный пользователь мог подтвердить чужую
    // presigned-загрузку по угаданному/подсмотренному mediaId.
    if (userRole !== 'admin' && userRole !== 'moderator' && existing.ownerId !== userId) {
      throw new ForbiddenException('Not your upload');
    }
    if (data.modelId !== undefined) {
      await this.assertCanManageModelMedia(data.modelId, userId, userRole);
    }

    // Файл уже загружен напрямую в MinIO по presigned-ссылке — API байты при загрузке
    // не видел (см. docblock watermark.util.ts). Здесь единственная точка, где можно
    // скачать оригинал, наложить водяной знак и перезаписать по тому же ключу.
    // Только публичные фото портфолио: верификационные селфи с листом и датой должны
    // оставаться чистыми для модератора, видео sharp не обрабатывает.
    // albumCategory приходит в confirmUpload (presign его не хранит) — учитываем оба источника,
    // иначе верификационные селфи с листом и датой получали водяной знак.
    const effectiveAlbum = data.albumCategory ?? existing.albumCategory;
    const isVerificationPhoto = effectiveAlbum === 'verified' || effectiveAlbum === 'verification';
    if (existing.fileType === 'photo' && !isVerificationPhoto) {
      try {
        const { buffer } = await this.minioService.downloadObject(existing.storageKey);
        const watermarked = await applyWatermark(buffer);
        await this.minioService.uploadBuffer(existing.storageKey, watermarked, existing.mimeType);
      } catch (err: any) {
        // Не блокируем подтверждение загрузки из-за сбоя водяного знака — фото само
        // по себе валидно, просто останется без него в этом редком случае.
        this.logger.warn(`Watermark failed for ${existing.storageKey}: ${err?.message ?? err}`);
      }
    }

    const updates: Record<string, unknown> = {
      presignedUrl: null,
      updatedAt: new Date(),
    };
    if (data.cdnUrl !== undefined) updates.cdnUrl = data.cdnUrl;
    if (data.modelId !== undefined) updates.modelId = data.modelId;
    if (data.metadata !== undefined) updates.metadata = data.metadata;
    if (data.sortOrder !== undefined) updates.sortOrder = data.sortOrder;
    if (data.isPublicVisible !== undefined) updates.isPublicVisible = data.isPublicVisible;
    if (data.albumCategory !== undefined) updates.albumCategory = data.albumCategory;

    const updated = await this.db
      .update(mediaFiles)
      .set(updates)
      .where(eq(mediaFiles.id, mediaId))
      .returning();

    if (!updated || updated.length === 0) {
      throw new NotFoundException('Media not found');
    }

    // Повторная загрузка верификационных материалов возвращает отклонённую анкету в очередь
    // и сбрасывает прежнюю причину отказа.
    if (data.modelId && (effectiveAlbum === 'verified' || effectiveAlbum === 'verification_video')) {
      await this.db
        .update(modelProfiles)
        .set({ verificationStatus: 'pending', verificationRejectionReason: null, updatedAt: new Date() })
        .where(eq(modelProfiles.id, data.modelId));
    }

    return updated[0];
  }

  /**
   * Прикрепить уже загруженный файл из медиатеки к анкете (слот в сетке).
   */
  async assignMediaToModel(
    mediaId: string,
    modelId: string,
    sortOrder: number,
    userId: string,
    userRole: string,
  ): Promise<MediaFile> {
    await this.assertCanManageModelMedia(modelId, userId, userRole);

    const rows = await this.db.select().from(mediaFiles).where(eq(mediaFiles.id, mediaId)).limit(1);
    const media = rows[0];
    if (!media) {
      throw new NotFoundException('Media not found');
    }

    const staffBypass = userRole === 'admin' || userRole === 'manager' || userRole === 'moderator' || userRole === 'employee';
    if (!staffBypass && media.ownerId !== userId) {
      throw new ForbiddenException('Not your media');
    }

    if (media.fileType !== 'photo') {
      throw new BadRequestException('Only images can be attached to the profile grid');
    }

    const url = media.cdnUrl?.trim();
    if (!url) {
      throw new BadRequestException('File is not ready (upload incomplete)');
    }

    return this.updateMedia(mediaId, { modelId, sortOrder });
  }

  /**
   * Get profile media files
   */
  async getProfileMedia(modelId: string): Promise<MediaFile[]> {
    return this.db
      .select()
      .from(mediaFiles)
      .where(eq(mediaFiles.modelId, modelId))
      .orderBy(desc(mediaFiles.createdAt));
  }

  /**
   * Set main photo for profile
   */
  async setMainPhoto(modelId: string, mediaId: string, userId: string, userRole: string): Promise<ModelProfile> {
    await this.assertCanManageModelMedia(modelId, userId, userRole);

    const media = await this.db
      .select()
      .from(mediaFiles)
      .where(and(eq(mediaFiles.id, mediaId), eq(mediaFiles.modelId, modelId)))
      .limit(1);

    if (!media || media.length === 0) {
      throw new NotFoundException('Media not found or does not belong to this profile');
    }
    if (media[0].fileType !== 'photo') {
      throw new BadRequestException('Only a photo can be set as the main image, not a video');
    }

    return this.updateProfile(modelId, {
      mainPhotoUrl: media[0].cdnUrl,
    });
  }

  /** Модератор/админ — без ограничений; менеджер — только медиа своих моделей (раньше проверки не было вовсе). */
  private async assertCanModerateMedia(mediaId: string, moderatorRole: string, moderatorUserId: string): Promise<void> {
    if (moderatorRole === 'admin' || moderatorRole === 'moderator') return;
    const [media] = await this.db.select({ modelId: mediaFiles.modelId }).from(mediaFiles).where(eq(mediaFiles.id, mediaId)).limit(1);
    if (!media?.modelId) return;
    await this.assertCanManageModelMedia(media.modelId, moderatorUserId, moderatorRole);
  }

  /**
   * Approve media (moderation)
   */
  async approveMedia(mediaId: string, moderatedBy: string, moderatorRole: string): Promise<MediaFile> {
    await this.assertCanModerateMedia(mediaId, moderatorRole, moderatedBy);
    return this.updateMedia(mediaId, {
      moderationStatus: 'approved',
      isVerified: true,
      moderatedBy,
      moderatedAt: new Date(),
    });
  }

  /**
   * Reject media (moderation)
   */
  async rejectMedia(
    mediaId: string,
    reason: string,
    moderatedBy: string,
    moderatorRole: string,
  ): Promise<MediaFile> {
    await this.assertCanModerateMedia(mediaId, moderatorRole, moderatedBy);
    return this.updateMedia(mediaId, {
      moderationStatus: 'rejected',
      moderationReason: reason,
      moderatedBy,
      moderatedAt: new Date(),
    });
  }

  /**
   * Update media
   */
  async updateMedia(mediaId: string, updates: any): Promise<MediaFile> {
    const updated = await this.db
      .update(mediaFiles)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(eq(mediaFiles.id, mediaId))
      .returning();

    if (!updated || updated.length === 0) {
      throw new NotFoundException('Media not found');
    }

    return updated[0];
  }

  /**
   * Delete media
   */
  async deleteMedia(mediaId: string, userId: string, userRole: string): Promise<void> {
    const media = await this.db
      .select()
      .from(mediaFiles)
      .where(eq(mediaFiles.id, mediaId))
      .limit(1);

    if (media && media.length > 0) {
      const file = media[0];
      if (file.modelId) {
        await this.assertCanManageModelMedia(file.modelId, userId, userRole);
      } else if (userRole !== 'admin' && userRole !== 'moderator' && userRole !== 'manager' && file.ownerId !== userId) {
        // Файл ещё не привязан к анкете (личная медиатека) — можно удалить только свой,
        // либо staff-роли с доступом к общей медиатеке.
        throw new ForbiddenException('Not your media');
      }
      // Delete from MinIO
      await this.minioService.deleteFile(file.storageKey);
      // Delete from database
      await this.db.delete(mediaFiles).where(eq(mediaFiles.id, mediaId));
    }
  }

  // ============================================
  // STATS
  // ============================================

  /**
   * Get profiles statistics
   */
  async getStats(): Promise<{
    total: number;
    published: number;
    verified: number;
    elite: number;
    online: number;
  }> {
    const [row] = await this.db
      .select({
        total:     count(),
        published: sql<number>`count(*) filter (where ${modelProfiles.isPublished} = true)`,
        verified:  sql<number>`count(*) filter (where ${modelProfiles.verificationStatus} = 'verified')`,
        elite:     sql<number>`count(*) filter (where ${modelProfiles.eliteStatus} = true)`,
        online:    sql<number>`count(*) filter (where ${modelProfiles.availabilityStatus} = 'online')`,
      })
      .from(modelProfiles);

    return {
      total:     Number(row.total),
      published: Number(row.published),
      verified:  Number(row.verified),
      elite:     Number(row.elite),
      online:    Number(row.online),
    };
  }

  // ============================================
  // AUTHORIZATION
  // ============================================

  async verifyOwnership(profileId: string, userId: string, userRole: string): Promise<void> {
    if (userRole === 'admin') return;

    const profile = await this.findById(profileId);
    if (!profile) {
      throw new NotFoundException('Profile not found');
    }
    // Раньше любой manager проходил тут без проверки managerId — любой менеджер платформы
    // мог менять/публиковать/удалять ЧУЖУЮ анкету через этот путь. Теперь — только своя.
    if (userRole === 'manager') {
      if (profile.managerId !== userId) {
        throw new ForbiddenException('Not your model');
      }
      return;
    }
    if (profile.userId !== userId) {
      throw new ForbiddenException('You can only modify your own profile');
    }
  }

  // ============================================
  // HELPERS
  // ============================================

  private async generateUniqueSlug(name: string): Promise<string> {
    const base = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .substring(0, 100);

    let slug = base;
    let counter = 1;
    while (await this.findBySlug(slug)) {
      slug = `${base}-${counter}`;
      counter++;
    }
    return slug;
  }
}
