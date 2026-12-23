/**
 * Блочная модель статьи (как в SCEN Journal): упорядоченные блоки
 * paragraph / heading / quote (текст) и image (url + alt + подпись).
 * Старые статьи без blocks рендерятся из content (парсер ниже).
 */

export type ArticleBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'quote'; text: string }
  | { type: 'image'; imageUrl: string; alt?: string; caption?: string };

export const ARTICLE_BLOCK_TYPES = ['paragraph', 'heading', 'quote', 'image'] as const;

/** Безопасный разбор blocks из API (админка/SSR): мусор отбрасываем. */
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

/** Пустой абзац для новой статьи / добавления блока. */
export function emptyParagraph(): ArticleBlock {
  return { type: 'paragraph', text: '' };
}

/** Текстовое содержимое блоков: для content (обратная совместимость) и meta description. */
export function deriveContentFromBlocks(blocks: ArticleBlock[]): string {
  return blocks
    .filter((b): b is Extract<ArticleBlock, { type: 'paragraph' | 'heading' | 'quote' }> => b.type !== 'image')
    .map((b) => b.text)
    .filter(Boolean)
    .join('\n\n');
}

type LegacyBlock = { type: 'h' | 'p'; text: string };

/**
 * Старый парсер content: строки «1. Заголовок» становятся подзаголовками,
 * остальное — абзацами (пустая строка разделяет абзацы).
 */
export function renderBlocks(content: string): LegacyBlock[] {
  const blocks: LegacyBlock[] = [];
  let buf: string[] = [];
  const flush = () => {
    if (buf.length) {
      blocks.push({ type: 'p', text: buf.join(' ') });
      buf = [];
    }
  };
  for (const raw of content.split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    if (/^\d+\.\s+\S/.test(line)) {
      flush();
      blocks.push({ type: 'h', text: line });
    } else {
      buf.push(line);
    }
  }
  flush();
  return blocks;
}

/** Текст статьи для meta description: из блоков, иначе из content. */
export function articleExcerpt(blocks: ArticleBlock[] | null, content: string, max = 155): string {
  const text = blocks
    ? blocks
        .filter((b) => b.type !== 'image')
        .map((b) => b.text)
        .join(' ')
    : content.replace(/\s+/g, ' ');
  return text.trim().slice(0, max);
}
