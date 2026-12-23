import { Injectable, Inject, NotFoundException, ConflictException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { articles, type Article } from '@escort/db';

export interface ArticleCard {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  publishedAt: Date | null;
}

export interface SaveArticleInput {
  slug: string;
  title: string;
  subtitle?: string | null;
  content: string;
  imageUrl?: string | null;
  isPublished?: boolean;
}

const CARD_PROJECTION = {
  id: articles.id,
  slug: articles.slug,
  title: articles.title,
  subtitle: articles.subtitle,
  imageUrl: articles.imageUrl,
  publishedAt: articles.publishedAt,
} as const;

@Injectable()
export class ArticlesService {
  constructor(@Inject('DRIZZLE') private readonly db: any) {}

  /** Публичная выдача для раздела «Статьи» (карточки без полного текста). */
  async listPublished(): Promise<ArticleCard[]> {
    return this.db
      .select(CARD_PROJECTION)
      .from(articles)
      .where(eq(articles.isPublished, true))
      .orderBy(desc(articles.publishedAt))
      .limit(100);
  }

  /** Публичная страница статьи. */
  async findPublishedBySlug(slug: string): Promise<Article | null> {
    const rows = await this.db
      .select()
      .from(articles)
      .where(eq(articles.slug, slug.trim()))
      .limit(1);
    const article = rows[0];
    if (!article || article.isPublished !== true) return null;
    return article;
  }

  /** Все статьи для админки (включая черновики). */
  async listAll(): Promise<Article[]> {
    return this.db.select().from(articles).orderBy(desc(articles.createdAt)).limit(200);
  }

  async create(data: SaveArticleInput, authorId: string): Promise<Article> {
    const slug = data.slug.trim();
    await this.assertSlugFree(slug);
    const isPublished = data.isPublished === true;
    const [row] = await this.db
      .insert(articles)
      .values({
        slug,
        title: data.title.trim(),
        subtitle: data.subtitle?.trim() || null,
        content: data.content.trim(),
        imageUrl: data.imageUrl?.trim() || null,
        isPublished,
        publishedAt: isPublished ? new Date() : null,
        authorId,
      })
      .returning();
    return row;
  }

  async update(id: string, data: SaveArticleInput): Promise<Article> {
    const existing = await this.findById(id);
    if (!existing) throw new NotFoundException('Article not found');
    const slug = data.slug.trim();
    if (slug !== existing.slug) await this.assertSlugFree(slug);

    const isPublished = data.isPublished === true;
    const [row] = await this.db
      .update(articles)
      .set({
        slug,
        title: data.title.trim(),
        subtitle: data.subtitle?.trim() || null,
        content: data.content.trim(),
        imageUrl: data.imageUrl?.trim() || null,
        isPublished,
        // Публикацию фиксируем по первому выходу; повторные правки дату не сбрасывают.
        publishedAt: isPublished ? (existing.publishedAt ?? new Date()) : null,
        updatedAt: new Date(),
      })
      .where(eq(articles.id, id))
      .returning();
    return row;
  }

  async remove(id: string): Promise<void> {
    const existing = await this.findById(id);
    if (!existing) throw new NotFoundException('Article not found');
    await this.db.delete(articles).where(eq(articles.id, id));
  }

  private async findById(id: string): Promise<Article | null> {
    const rows = await this.db.select().from(articles).where(eq(articles.id, id)).limit(1);
    return rows[0] || null;
  }

  private async assertSlugFree(slug: string): Promise<void> {
    const rows = await this.db.select({ id: articles.id }).from(articles).where(eq(articles.slug, slug)).limit(1);
    if (rows[0]) throw new ConflictException('Статья с таким slug уже существует');
  }
}
