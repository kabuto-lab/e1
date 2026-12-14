/**
 * Media Service - управление медиафайлами
 */

import { Injectable, NotFoundException } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { mediaFiles, modelPlacementSlots, modelProfiles, type MediaFile, type NewMediaFile } from '@escort/db';

@Injectable()
export class MediaService {
  constructor(
    @Inject('DRIZZLE') private readonly db: any,
  ) {}

  /**
   * Создать запись о файле
   */
  async createFile(data: {
    ownerId: string;
    modelId?: string;
    fileType: 'photo' | 'video' | 'document';
    storageKey: string;
    cdnUrl?: string;
    mimeType: string;
    fileSize?: number;
    metadata?: any;
  }): Promise<MediaFile> {
    const newFile = await this.db.insert(mediaFiles).values({
      ownerId: data.ownerId,
      modelId: data.modelId,
      fileType: data.fileType,
      storageKey: data.storageKey,
      cdnUrl: data.cdnUrl,
      mimeType: data.mimeType,
      fileSize: data.fileSize,
      metadata: data.metadata,
      moderationStatus: 'pending',
    }).returning();

    return newFile[0];
  }

  /**
   * Найти файл по ID
   */
  async findById(id: string): Promise<MediaFile | null> {
    const found = await this.db.select().from(mediaFiles).where(eq(mediaFiles.id, id)).limit(1);
    return found[0] || null;
  }

  /**
   * Получить файлы владельца
   */
  async findByOwner(ownerId: string): Promise<MediaFile[]> {
    return this.db.select().from(mediaFiles)
      .where(eq(mediaFiles.ownerId, ownerId))
      .orderBy(desc(mediaFiles.createdAt));
  }

  /**
   * Получить публичные фото и видео модели (одобренные и видимые)
   */
  async getModelPhotos(modelId: string): Promise<MediaFile[]> {
    // Не раскрываем медиа черновиков, неверифицированных и неоплаченных анкет.
    const [visible] = await this.db
      .select({ id: modelProfiles.id })
      .from(modelProfiles)
      .where(and(
        eq(modelProfiles.id, modelId),
        eq(modelProfiles.isPublished, true),
        eq(modelProfiles.verificationStatus, 'verified'),
        sql`EXISTS (SELECT 1 FROM ${modelPlacementSlots} WHERE ${modelPlacementSlots.modelProfileId} = ${modelProfiles.id} AND ${modelPlacementSlots.startsAt} <= now() AND ${modelPlacementSlots.endsAt} > now())`,
      ))
      .limit(1);
    if (!visible) return [];

    const files = await this.db.select().from(mediaFiles)
      .where(and(
        eq(mediaFiles.modelId, modelId),
        eq(mediaFiles.moderationStatus, 'approved'),
        sql`${mediaFiles.isPublicVisible} IS NOT FALSE`,
        sql`(${mediaFiles.albumCategory} IS NULL OR ${mediaFiles.albumCategory} NOT IN ('verified', 'verification_video'))`,
      ))
      .orderBy(mediaFiles.sortOrder, desc(mediaFiles.createdAt));

    return (files as MediaFile[]).filter((f) => f.fileType === 'photo' || f.fileType === 'video');
  }

  /**
   * Публичные фото и видео сразу для нескольких моделей (батч для каталога) —
   * сгруппированы по modelId, тот же фильтр видимости, что и getModelPhotos.
   */
  async getPublicMediaForModels(modelIds: string[]): Promise<Record<string, MediaFile[]>> {
    if (modelIds.length === 0) return {};

    const files = await this.db.select().from(mediaFiles)
      .where(and(
        inArray(mediaFiles.modelId, modelIds),
        sql`(${mediaFiles.albumCategory} IS NULL OR ${mediaFiles.albumCategory} NOT IN ('verified', 'verification_video'))`,
      ))
      .orderBy(mediaFiles.sortOrder, desc(mediaFiles.createdAt));

    const byModel: Record<string, MediaFile[]> = {};
    for (const f of files as MediaFile[]) {
      if (f.fileType !== 'photo' && f.fileType !== 'video') continue;
      if (f.moderationStatus !== 'approved') continue;
      if (f.isPublicVisible === false) continue;
      const key = f.modelId as string;
      (byModel[key] ??= []).push(f);
    }
    return byModel;
  }

  /**
   * Обновить файл
   */
  async update(id: string, updates: Partial<NewMediaFile>): Promise<MediaFile> {
    const updated = await this.db.update(mediaFiles).set(updates).where(eq(mediaFiles.id, id)).returning();

    if (!updated || updated.length === 0) {
      throw new NotFoundException('File not found');
    }

    return updated[0];
  }

  /**
   * Утвердить файл (модерация)
   */
  async approve(id: string): Promise<MediaFile> {
    return this.update(id, { moderationStatus: 'approved', isVerified: true, verificationDate: new Date() });
  }

  /**
   * Отклонить файл
   */
  async reject(id: string, reason: string): Promise<MediaFile> {
    return this.update(id, { moderationStatus: 'rejected', moderationReason: reason });
  }

  /**
   * Удалить файл
   */
  async delete(id: string): Promise<void> {
    await this.db.delete(mediaFiles).where(eq(mediaFiles.id, id));
  }

  /**
   * Получить статистику
   */
  async getStats(): Promise<{
    total: number;
    photos: number;
    videos: number;
    documents: number;
    totalSize: string;
  }> {
    const all = await this.db.select().from(mediaFiles);

    let photos = 0, videos = 0, documents = 0, totalSize = 0;

    all.forEach((f: MediaFile) => {
      if (f.fileType === 'photo') photos++;
      else if (f.fileType === 'video') videos++;
      else if (f.fileType === 'document') documents++;

      totalSize += f.fileSize || 0;
    });

    return {
      total: all.length,
      photos,
      videos,
      documents,
      totalSize: (totalSize / 1024 / 1024).toFixed(2) + ' MB',
    };
  }

  /**
   * Обновить видимость файла
   */
  async updateVisibility(
    id: string,
    updates: {
      isPublicVisible?: boolean;
      albumCategory?: 'portfolio' | 'vip' | 'elite' | 'verified';
      sortOrder?: number;
    },
  ): Promise<MediaFile> {
    return this.update(id, updates);
  }

  /**
   * Массовое обновление видимости
   */
  async bulkUpdateVisibility(
    mediaIds: string[],
    updates: {
      isPublicVisible?: boolean;
      albumCategory?: 'portfolio' | 'vip' | 'elite' | 'verified';
    },
    ownerId: string,
    isStaff = false,
  ): Promise<number> {
    let validIds: string[];

    if (isStaff) {
      validIds = mediaIds;
    } else {
      const files = await this.db.select().from(mediaFiles)
        .where(eq(mediaFiles.ownerId, ownerId));
      const ownedIds = new Set(files.map((f: MediaFile) => f.id));
      validIds = mediaIds.filter(id => ownedIds.has(id));
    }

    if (validIds.length === 0) return 0;

    for (const id of validIds) {
      await this.db.update(mediaFiles).set(updates).where(eq(mediaFiles.id, id));
    }

    return validIds.length;
  }

  /**
   * Получить файлы модели с видимостью
   */
  async getModelPhotosWithVisibility(modelId: string): Promise<MediaFile[]> {
    return this.db.select().from(mediaFiles)
      .where(eq(mediaFiles.modelId, modelId))
      .orderBy(mediaFiles.sortOrder, desc(mediaFiles.createdAt));
  }

  /**
   * Получить только публичные фото модели
   */
  async getModelPublicPhotos(modelId: string): Promise<MediaFile[]> {
    const files = await this.db.select().from(mediaFiles)
      .where(eq(mediaFiles.modelId, modelId))
      .orderBy(mediaFiles.sortOrder, desc(mediaFiles.createdAt));

    return files.filter((f: MediaFile) => 
      f.fileType === 'photo' && 
      f.moderationStatus === 'approved' &&
      f.isPublicVisible === true
    );
  }
}
