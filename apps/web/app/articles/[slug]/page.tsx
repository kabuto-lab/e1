import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { ArticleCover } from '@/components/ArticleCover';
import { CatalogSectionsBar } from '@/components/CatalogSectionsBar';
import { serverFetchArticleBySlug } from '@/lib/api-server';
import { formatDateRu } from '@/lib/format-date';

interface ArticleData {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  content: string;
  imageUrl: string | null;
  publishedAt: string | null;
}

type ContentBlock = { type: 'h' | 'p'; text: string };

/** Текст статьи: строки «1. Заголовок» становятся подзаголовками, остальное — абзацами. */
function renderBlocks(content: string): ContentBlock[] {
  const blocks: ContentBlock[] = [];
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

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const article = await serverFetchArticleBySlug(slug);
  if (!article || typeof article !== 'object') return { title: 'Статья не найдена' };
  const a = article as ArticleData;
  return {
    title: `${a.title} — My Muse`,
    description: (a.subtitle ?? a.content.slice(0, 155)).slice(0, 160),
  };
}

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const raw = await serverFetchArticleBySlug(slug);
  if (!raw || typeof raw !== 'object') notFound();
  const article = raw as ArticleData;
  const blocks = renderBlocks(article.content);

  return (
    <div className="pub-page flex min-h-[100dvh] flex-col">
      <Header variant="page" />
      <main className="mx-auto w-full max-w-[820px] flex-1 px-6 pb-16 pt-[calc(var(--site-header-height)+24px)]">
        <CatalogSectionsBar active="journal" />
        <Link
          href="/articles"
          className="pub-text-muted inline-flex items-center gap-1.5 font-body text-[13px] transition-colors hover:text-[#d4af37]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Все статьи
        </Link>

        <h1 className="pub-text mt-5 font-body text-[28px] font-semibold leading-tight md:text-[32px]">
          {article.title}
        </h1>
        {article.subtitle ? (
          <p className="pub-text-muted mt-3 font-body text-[16px] leading-relaxed">{article.subtitle}</p>
        ) : null}
        {article.publishedAt ? (
          <p className="pub-text-faint mt-4 font-body text-xs">
            {formatDateRu(article.publishedAt, { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        ) : null}

        <ArticleCover
          src={article.imageUrl}
          title={article.title}
          sizes="(max-width: 860px) 100vw, 820px"
          className="mt-7 aspect-[16/9] w-full rounded-2xl pub-border border"
        />

        <div className="mt-9">
          {blocks.map((block, i) =>
            block.type === 'h' ? (
              <h2
                key={i}
                className="pub-text mt-8 font-body text-[19px] font-semibold leading-snug first:mt-0"
              >
                {block.text}
              </h2>
            ) : (
              <p key={i} className="pub-text-2 mt-4 font-body text-[15px] leading-relaxed first:mt-0">
                {block.text}
              </p>
            ),
          )}
        </div>

        <div className="pub-border mt-14 flex flex-col items-center border-t pt-10">
          <p className="pub-text-muted mb-4 text-center font-body text-[14px]">
            Выберите анкету в каталоге — и встреча пройдёт идеально.
          </p>
          <Link href="/#catalog" className="pub-btn-primary px-8 py-3.5 text-[15px]" data-qa="article-to-catalog">
            В каталог
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
