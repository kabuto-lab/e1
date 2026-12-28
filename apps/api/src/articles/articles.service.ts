import { Injectable, Inject, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { articles, type Article, type ArticleBlock } from '@escort/db';

/**
 * Приводим сырые блоки от клиента к каноническому виду и отбрасываем мусор.
 * Пустой результат (или отсутствие blocks) — null: статья рендерится из content.
 */
export function normalizeArticleBlocks(raw: unknown): ArticleBlock[] | null {
  if (!Array.isArray(raw)) return null;
  const blocks: ArticleBlock[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    if (b.type === 'paragraph' || b.type === 'heading' || b.type === 'quote') {
      const text = typeof b.text === 'string' ? b.text.trim() : '';
      if (text) blocks.push({ type: b.type, text: text.slice(0, 5000) });
    } else if (b.type === 'image') {
      const imageUrl = typeof b.imageUrl === 'string' ? b.imageUrl.trim() : '';
      if (!imageUrl || imageUrl.length > 1000) continue;
      blocks.push({
        type: 'image',
        imageUrl,
        ...(typeof b.alt === 'string' && b.alt.trim() ? { alt: b.alt.trim().slice(0, 240) } : {}),
        ...(typeof b.caption === 'string' && b.caption.trim() ? { caption: b.caption.trim().slice(0, 240) } : {}),
      });
    }
  }
  return blocks.length ? blocks : null;
}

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
  blocks?: unknown;
  imageUrl?: string | null;
  isPublished?: boolean;
  /** Дата, под которой статья показывается на сайте (ISO или YYYY-MM-DD). Пусто — авто при публикации. */
  publishedAt?: string | null;
}

/** Парсит дату из DTO: YYYY-MM-DD трактуем как полдень по Москве, чтобы дата не «прыгала» из-за TZ. */
export function parseArticlePublishedAt(raw: string | null | undefined): Date | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00+03:00` : trimmed;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) throw new BadRequestException('Некорректная дата публикации');
  if (date.getUTCFullYear() < 2000 || date.getUTCFullYear() > 2100) {
    throw new BadRequestException('Дата публикации вне допустимого диапазона (2000–2100)');
  }
  return date;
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
    const customDate = parseArticlePublishedAt(data.publishedAt);
    const [row] = await this.db
      .insert(articles)
      .values({
        slug,
        title: data.title.trim(),
        subtitle: data.subtitle?.trim() || null,
        content: data.content.trim(),
        blocks: normalizeArticleBlocks(data.blocks),
        imageUrl: data.imageUrl?.trim() || null,
        isPublished,
        publishedAt: isPublished ? (customDate ?? new Date()) : null,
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
    const customDate = parseArticlePublishedAt(data.publishedAt);
    const [row] = await this.db
      .update(articles)
      .set({
        slug,
        title: data.title.trim(),
        subtitle: data.subtitle?.trim() || null,
        content: data.content.trim(),
        blocks: normalizeArticleBlocks(data.blocks),
        imageUrl: data.imageUrl?.trim() || null,
        isPublished,
        // Публикацию фиксируем по первому выходу; повторные правки дату не сбрасывают.
        // Явно переданная publishedAt (дата, под которой статья показывается) — перезаписывает.
        publishedAt: isPublished ? (customDate ?? existing.publishedAt ?? new Date()) : null,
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
