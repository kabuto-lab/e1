import { normalizeArticleBlocks, renderBlocks, type ArticleBlock } from '@/lib/article-blocks';
import { publicMediaUrl } from '@/lib/public-media-url';

/**
 * Тело статьи: блочная модель (paragraph/heading/quote/image), если blocks есть,
 * иначе старый рендер из content (строки «1. …» — подзаголовки).
 */
export function ArticleBody({ blocks, content }: { blocks?: unknown; content: string }) {
  const normalized = normalizeArticleBlocks(blocks);

  if (!normalized) {
    const legacy = renderBlocks(content);
    return (
      <div>
        {legacy.map((block, i) =>
          block.type === 'h' ? (
            <h2 key={i} className="pub-text mt-8 font-body text-[19px] font-semibold leading-snug first:mt-0">
              {block.text}
            </h2>
          ) : (
            <p key={i} className="pub-text-2 mt-4 font-body text-[15px] leading-relaxed first:mt-0">
              {block.text}
            </p>
          ),
        )}
      </div>
    );
  }

  return (
    <div>
      {normalized.map((block, i) => (
        <ArticleBlockView key={i} block={block} first={i === 0} />
      ))}
    </div>
  );
}

function ArticleBlockView({ block, first }: { block: ArticleBlock; first: boolean }) {
  if (block.type === 'heading') {
    return (
      <h2 className={`pub-text font-body text-[19px] font-semibold leading-snug ${first ? 'mt-0' : 'mt-8'}`}>
        {block.text}
      </h2>
    );
  }
  if (block.type === 'quote') {
    return (
      <blockquote
        className={`pub-border border-l-2 border-[#d4af37]/70 pl-4 ${first ? 'mt-0' : 'mt-6'}`}
      >
        <p className="pub-text-2 font-body text-[16px] italic leading-relaxed">{block.text}</p>
      </blockquote>
    );
  }
  if (block.type === 'image') {
    const src = publicMediaUrl(block.imageUrl);
    return (
      <figure className={first ? 'mt-0' : 'mt-7'}>
        {/* eslint-disable-next-line @next/next/no-img-element -- внешние CDN-URL из админки */}
        <img
          src={src}
          alt={block.alt || ''}
          loading="lazy"
          className="pub-border w-full rounded-2xl border object-cover"
        />
        {block.caption ? (
          <figcaption className="pub-text-faint mt-2 text-center font-body text-xs">{block.caption}</figcaption>
        ) : null}
      </figure>
    );
  }
  return <p className={`pub-text-2 font-body text-[15px] leading-relaxed ${first ? 'mt-0' : 'mt-4'}`}>{block.text}</p>;
}
