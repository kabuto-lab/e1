import Image from 'next/image';
import { publicMediaUrl } from '@/lib/public-media-url';

/**
 * Обложка статьи: картинка из imageUrl либо фирменная заглушка «MY MUSE · Статьи»
 * (градиент с золотом), чтобы карточка и страница статьи не выглядели пустыми.
 */
export function ArticleCover({
  src,
  title,
  className = '',
  sizes = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw',
}: {
  src?: string | null;
  title: string;
  className?: string;
  sizes?: string;
}) {
  const url = publicMediaUrl(src);
  return (
    <div className={`relative overflow-hidden bg-[#131110] ${className}`}>
      {url ? (
        <Image
          src={url}
          alt={title}
          fill
          sizes={sizes}
          unoptimized={url.startsWith('/media/') || url.startsWith('/pic-proxy/') || url.startsWith('/img-proxy/')}
          className="object-cover"
        />
      ) : (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#241b10] via-[#161311] to-[#0a0a0a]"
          aria-hidden
        >
          <span className="font-display text-[15px] font-bold tracking-[0.22em] text-[#d4af37]/80">
            MY MUSE
          </span>
          <span className="font-body text-[10px] uppercase tracking-[0.32em] text-white/30">
            Статьи
          </span>
        </div>
      )}
    </div>
  );
}
