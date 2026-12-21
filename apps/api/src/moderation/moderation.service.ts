/**
 * Единая очередь модерации: анкеты (верификация), медиа и отзывы.
 */

import { Injectable, ForbiddenException, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { eq, and, desc, inArray } from 'drizzle-orm';
import { modelProfiles, mediaFiles, modelReviews, users, type ModelReviewStatus } from '@escort/db';
import { ModelsService } from '../models/models.service';
import { SettingsService } from '../settings/settings.service';

const PROFILE_VERIFICATION_QUEUE = ['pending', 'video_required', 'document_required'] as const;

@Injectable()
export class ModerationService {
  constructor(
    @Inject('DRIZZLE') private readonly db: any,
    private readonly modelsService: ModelsService,
    @Optional() private readonly settingsService?: SettingsService,
  ) {}

  /** admin/moderator — видят и модерируют всё (глобальная роль, не привязана к managerId); manager — только свои анкеты. */
  private async resolveModerationScope(role: string, userId: string): Promise<{ scopeAll: boolean; managerId: string | null }> {
    if (role === 'admin' || role === 'moderator') return { scopeAll: true, managerId: null };
    if (role === 'manager') return { scopeAll: false, managerId: userId };
    throw new ForbiddenException('Insufficient permissions');
  }

  private async assertCanModerateModel(role: string, userId: string, model: { managerId: string | null }): Promise<void> {
    const scope = await this.resolveModerationScope(role, userId);
    if (scope.scopeAll) return;
    if (model.managerId != null && model.managerId !== scope.managerId) {
      throw new ForbiddenException('Not your model');
    }
  }

  private async assertCanManageReviews(role: string, userId: string, model: { managerId: string | null }): Promise<void> {
    const scope = await this.resolveModerationScope(role, userId);
    if (!scope.scopeAll && model.managerId !== scope.managerId) {
      throw new ForbiddenException('Not your model');
    }
  }

  async getQueue(role: string, userId: string) {
    const statusList = [...PROFILE_VERIFICATION_QUEUE];
    const scope = await this.resolveModerationScope(role, userId);

    const profileWhere = scope.scopeAll
      ? inArray(modelProfiles.verificationStatus, statusList)
      : and(
          inArray(modelProfiles.verificationStatus, statusList),
          eq(modelProfiles.managerId, scope.managerId as string),
        );

    const candidateRows = await this.db
      .select({
        profile: modelProfiles,
        userLogin: users.login,
      })
      .from(modelProfiles)
      .leftJoin(users, eq(modelProfiles.userId, users.id))
      .where(profileWhere)
      .orderBy(desc(modelProfiles.createdAt))
      .limit(100);
    const candidateProfiles = candidateRows.map((r: { profile: Record<string, unknown>; userLogin: string | null }) => ({
      ...r.profile,
      userLogin: r.userLogin,
    }));

    // Самостоятельно зарегистрировавшаяся модель (без менеджера) не должна попадать
    // модератору без загруженных верификационного фото (albumCategory='verified') и
    // видео (albumCategory='verification_video') — иначе на проверку уходят пустые
    // профили сразу после регистрации. Анкеты, заведённые менеджером (managerId есть),
    // этому требованию не подчиняются — менеджер уже подтверждает анкету своим действием,
    // попадают в очередь как раньше.
    const unmanagedCandidateIds = candidateProfiles
      .filter((p: { managerId: string | null }) => !p.managerId)
      .map((p: { id: string }) => p.id);
    const verificationMedia = unmanagedCandidateIds.length > 0
      ? await this.db
          .select({ modelId: mediaFiles.modelId, albumCategory: mediaFiles.albumCategory })
          .from(mediaFiles)
          .where(
            and(
              inArray(mediaFiles.modelId, unmanagedCandidateIds),
              inArray(mediaFiles.albumCategory, ['verified', 'verification_video']),
            ),
          )
      : [];
    const modelsWithPhoto = new Set(
      verificationMedia.filter((m: { albumCategory: string | null }) => m.albumCategory === 'verified').map((m: { modelId: string | null }) => m.modelId),
    );
    const modelsWithVideo = new Set(
      verificationMedia
        .filter((m: { albumCategory: string | null }) => m.albumCategory === 'verification_video')
        .map((m: { modelId: string | null }) => m.modelId),
    );
    const profiles = candidateProfiles.filter(
      (p: { id: string; managerId: string | null }) =>
        !!p.managerId || (modelsWithPhoto.has(p.id) && modelsWithVideo.has(p.id)),
    );

    const mediaRows = await this.db
      .select({
        id: mediaFiles.id,
        modelId: mediaFiles.modelId,
        cdnUrl: mediaFiles.cdnUrl,
        fileType: mediaFiles.fileType,
        mimeType: mediaFiles.mimeType,
        createdAt: mediaFiles.createdAt,
        moderationStatus: mediaFiles.moderationStatus,
        metadata: mediaFiles.metadata,
        albumCategory: mediaFiles.albumCategory,
        displayName: modelProfiles.displayName,
        slug: modelProfiles.slug,
        managerId: modelProfiles.managerId,
      })
      .from(mediaFiles)
      .leftJoin(modelProfiles, eq(mediaFiles.modelId, modelProfiles.id))
      .where(eq(mediaFiles.moderationStatus, 'pending'))
      .orderBy(desc(mediaFiles.createdAt))
      .limit(200);

    const media = scope.scopeAll
      ? mediaRows
      : mediaRows.filter((row: { managerId: string | null }) => row.managerId === scope.managerId);

    const reviewWhere = scope.scopeAll
      ? eq(modelReviews.status, 'pending')
      : and(eq(modelReviews.status, 'pending'), eq(modelProfiles.managerId, scope.managerId as string));
    const reviews = await this.db
      .select({
        id: modelReviews.id,
        modelId: modelReviews.modelId,
        authorName: modelReviews.authorName,
        text: modelReviews.text,
        createdAt: modelReviews.createdAt,
        modelDisplayName: modelProfiles.displayName,
        modelSlug: modelProfiles.slug,
        managerId: modelProfiles.managerId,
      })
      .from(modelReviews)
      .leftJoin(modelProfiles, eq(modelReviews.modelId, modelProfiles.id))
      .where(reviewWhere)
      .orderBy(desc(modelReviews.createdAt))
      .limit(200);

    return { profiles, media, reviews };
  }

  async setReviewStatus(
    reviewId: string,
    status: ModelReviewStatus,
    role: string,
    userId: string,
    reason?: string,
  ) {
    const review = await this.findReviewForModeration(reviewId);
    await this.assertCanManageReviews(role, userId, { managerId: review.managerId ?? null });

    const [updated] = await this.db
      .update(modelReviews)
      .set({
        status,
        moderationReason: status === 'rejected' ? (reason?.trim() || null) : null,
        moderatedBy: status === 'pending' ? null : userId,
        moderatedAt: status === 'pending' ? null : new Date(),
        updatedAt: new Date(),
      })
      .where(eq(modelReviews.id, reviewId))
      .returning();
    return updated;
  }

  /** Список отзывов для staff с фильтрами по статусу/анкете и учётом scope менеджера. */
  async listStaffReviews(
    role: string,
    userId: string,
    filter: { status?: ModelReviewStatus; modelId?: string } = { status: 'approved' },
  ) {
    const scope = await this.resolveModerationScope(role, userId);
    const conditions = [
      ...(filter.status ? [eq(modelReviews.status, filter.status)] : []),
      ...(filter.modelId ? [eq(modelReviews.modelId, filter.modelId)] : []),
      ...(!scope.scopeAll ? [eq(modelProfiles.managerId, scope.managerId as string)] : []),
    ];
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    return this.db
      .select({
        id: modelReviews.id,
        modelId: modelReviews.modelId,
        authorName: modelReviews.authorName,
        text: modelReviews.text,
        status: modelReviews.status,
        createdAt: modelReviews.createdAt,
        modelDisplayName: modelProfiles.displayName,
        modelSlug: modelProfiles.slug,
      })
      .from(modelReviews)
      .innerJoin(modelProfiles, eq(modelReviews.modelId, modelProfiles.id))
      .where(where)
      .orderBy(desc(modelReviews.createdAt))
      .limit(200);
  }

  /** Создание отзыва сотрудником: сразу публикация (по умолчанию) или отправка на модерацию. */
  async createStaffReview(
    data: { modelId: string; authorName?: string; text: string; publish?: boolean },
    role: string,
    userId: string,
  ) {
    const model = await this.modelsService.findById(data.modelId);
    if (!model) throw new NotFoundException('Profile not found');
    await this.assertCanManageReviews(role, userId, model);

    const publish = data.publish !== false;
    const [row] = await this.db
      .insert(modelReviews)
      .values({
        modelId: data.modelId,
        authorName: data.authorName?.trim() || 'Аноним',
        text: data.text.trim(),
        status: publish ? 'approved' : 'pending',
        moderatedBy: publish ? userId : null,
        moderatedAt: publish ? new Date() : null,
      })
      .returning();
    return row;
  }

  async deleteReview(reviewId: string, role: string, userId: string): Promise<void> {
    const review = await this.findReviewForModeration(reviewId);
    await this.assertCanManageReviews(role, userId, { managerId: review.managerId ?? null });
    await this.db.delete(modelReviews).where(eq(modelReviews.id, reviewId));
  }

  private async findReviewForModeration(reviewId: string) {
    const rows = await this.db
      .select({
        id: modelReviews.id,
        modelId: modelReviews.modelId,
        managerId: modelProfiles.managerId,
      })
      .from(modelReviews)
      .leftJoin(modelProfiles, eq(modelReviews.modelId, modelProfiles.id))
      .where(eq(modelReviews.id, reviewId))
      .limit(1);
    const review = rows[0];
    if (!review) throw new NotFoundException('Review not found');
    return review;
  }

  async setProfileVerification(
    profileId: string,
    verificationStatus: 'verified' | 'rejected',
    role: string,
    userId: string,
    reason?: string,
    hideContacts?: boolean,
  ) {
    const mp = await this.modelsService.findById(profileId);
    if (!mp) throw new NotFoundException('Profile not found');
    await this.assertCanModerateModel(role, userId, mp);

    if (verificationStatus === 'verified' && !mp.managerId) {
      const media = await this.db
        .select({ albumCategory: mediaFiles.albumCategory })
        .from(mediaFiles)
        .where(
          and(
            eq(mediaFiles.modelId, profileId),
            inArray(mediaFiles.albumCategory, ['verified', 'verification_video']),
          ),
        );
      const hasPhoto = media.some((m: { albumCategory: string | null }) => m.albumCategory === 'verified');
      const hasVideo = media.some((m: { albumCategory: string | null }) => m.albumCategory === 'verification_video');
      if (!hasPhoto || !hasVideo) {
        throw new BadRequestException('Нельзя верифицировать анкету без верификационного фото и видео');
      }
    }

    const contactsHidden =
      verificationStatus === 'verified'
        ? (hideContacts ?? (await this.settingsService?.isHideContactsOnVerifyEnabled()) ?? true)
        : false;

    return this.modelsService.updateProfile(profileId, {
      verificationStatus,
      verificationCompletedAt: verificationStatus === 'verified' ? new Date() : null,
      verificationRejectionReason: verificationStatus === 'rejected' ? (reason?.trim() || null) : null,
      ...(verificationStatus === 'verified'
        ? { isPublished: true, contactsHidden }
        : { contactsHidden: false }),
    });
  }
}
