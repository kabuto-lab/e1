import { Injectable, Inject, BadRequestException, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { modelProfiles, modelReviews } from '@escort/db';

export interface PublicModelReview {
  id: string;
  authorName: string;
  text: string;
  /** 1–5; null у отзывов, оставленных до введения рейтинга. */
  rating: number | null;
  createdAt: Date;
}

export interface ModelRatingStats {
  avg: number;
  count: number;
}

@Injectable()
export class ReviewsService {
  constructor(@Inject('DRIZZLE') private readonly db: any) {}

  /** Анкета доступна публично (как в каталоге и по прямой ссылке). */
  private async assertPublicModel(modelId: string): Promise<void> {
    const rows = await this.db
      .select({ id: modelProfiles.id })
      .from(modelProfiles)
      .where(
        and(
          eq(modelProfiles.id, modelId),
          eq(modelProfiles.isPublished, true),
          eq(modelProfiles.verificationStatus, 'verified'),
        ),
      )
      .limit(1);
    if (!rows[0]) throw new NotFoundException('Model not found');
  }

  /** Одобренные модератором отзывы для публичной страницы анкеты. */
  async listApprovedForModel(modelId: string): Promise<PublicModelReview[]> {
    try {
      await this.assertPublicModel(modelId);
    } catch (err) {
      if (err instanceof NotFoundException) return [];
      throw err;
    }
    return this.db
      .select({
        id: modelReviews.id,
        authorName: modelReviews.authorName,
        text: modelReviews.text,
        rating: modelReviews.rating,
        createdAt: modelReviews.createdAt,
      })
      .from(modelReviews)
      .where(and(eq(modelReviews.modelId, modelId), eq(modelReviews.status, 'approved')))
      .orderBy(desc(modelReviews.createdAt))
      .limit(100);
  }

  /** Средняя оценка и число одобренных отзывов (для анкеты и карточек каталога). */
  async getRatingStats(modelId: string): Promise<ModelRatingStats> {
    const rows = await this.db
      .select({
        avg: sql<number>`coalesce(avg(${modelReviews.rating}), 0)`,
        count: sql<number>`count(*)::int`,
      })
      .from(modelReviews)
      .where(and(eq(modelReviews.modelId, modelId), eq(modelReviews.status, 'approved')));
    const row = rows[0] ?? { avg: 0, count: 0 };
    return { avg: Math.round(Number(row.avg) * 10) / 10, count: Number(row.count) };
  }

  /** Пакетные средние по анкетам — одним запросом для карточек каталога. */
  async getRatingAveragesForModels(modelIds: string[]): Promise<Map<string, ModelRatingStats>> {
    const result = new Map<string, ModelRatingStats>();
    if (modelIds.length === 0) return result;
    const rows = await this.db
      .select({
        modelId: modelReviews.modelId,
        avg: sql<number>`avg(${modelReviews.rating})`,
        count: sql<number>`count(*)::int`,
      })
      .from(modelReviews)
      .where(and(inArray(modelReviews.modelId, modelIds), eq(modelReviews.status, 'approved')))
      .groupBy(modelReviews.modelId);
    for (const row of rows) {
      result.set(row.modelId, { avg: Math.round(Number(row.avg) * 10) / 10, count: Number(row.count) });
    }
    return result;
  }

  /** Приём отзыва с публичной страницы: сохраняется на модерацию (pending). */
  async createReview(data: { modelId: string; authorName?: string; text: string; rating: number }): Promise<{ id: string; status: 'pending' }> {
    await this.assertPublicModel(data.modelId);
    const authorName = data.authorName?.trim() || 'Аноним';
    const text = data.text.trim();
    const rating = Number(data.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new BadRequestException('Rating must be an integer between 1 and 5');
    }
    const [row] = await this.db
      .insert(modelReviews)
      .values({
        modelId: data.modelId,
        authorName,
        text,
        rating,
        status: 'pending',
      })
      .returning({ id: modelReviews.id, status: modelReviews.status });
    return { id: row.id, status: 'pending' };
  }
}
