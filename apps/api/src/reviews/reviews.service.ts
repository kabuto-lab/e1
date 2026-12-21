import { Injectable, Inject, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { modelProfiles, modelReviews } from '@escort/db';

export interface PublicModelReview {
  id: string;
  authorName: string;
  text: string;
  createdAt: Date;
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
        createdAt: modelReviews.createdAt,
      })
      .from(modelReviews)
      .where(and(eq(modelReviews.modelId, modelId), eq(modelReviews.status, 'approved')))
      .orderBy(desc(modelReviews.createdAt))
      .limit(100);
  }

  /** Приём отзыва с публичной страницы: сохраняется на модерацию (pending). */
  async createReview(data: { modelId: string; authorName?: string; text: string }): Promise<{ id: string; status: 'pending' }> {
    await this.assertPublicModel(data.modelId);
    const authorName = data.authorName?.trim() || 'Аноним';
    const text = data.text.trim();
    const [row] = await this.db
      .insert(modelReviews)
      .values({
        modelId: data.modelId,
        authorName,
        text,
        status: 'pending',
      })
      .returning({ id: modelReviews.id, status: modelReviews.status });
    return { id: row.id, status: 'pending' };
  }
}
