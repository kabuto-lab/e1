import type { Metadata } from 'next';
import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { ArticleCover } from '@/components/ArticleCover';
import { CatalogSectionsBar } from '@/components/CatalogSectionsBar';
import { serverFetchArticles } from '@/lib/api-server';
import { formatDateRu } from '@/lib/format-date';

export const metadata: Metadata = {
  title: 'Статьи — My Muse',
  description: 'Полезные материалы: как подготовиться к встрече, выбрать анкету и получить максимум от вечера.',
};

interface ArticleCardData {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  publishedAt: string | null;
}

export default async function ArticlesPage() {
  const articles = (await serverFetchArticles()) as ArticleCardData[];

  return (
    <div className="pub-page flex min-h-[100dvh] flex-col">
      <Header variant="page" />
      <main className="mx-auto w-full max-w-[1140px] flex-1 px-6 pb-16 pt-[calc(var(--site-header-height)+28px)]">
        <CatalogSectionsBar active="journal" />
        <h1 className="pub-text font-body text-[28px] font-semibold leading-tight">Статьи</h1>
        <p className="pub-text-muted mt-2 max-w-[640px] font-body text-[15px] leading-relaxed">
          Полезные материалы о подготовке к встрече, выборе анкеты и том, как провести вечер идеально.
        </p>

        {articles.length === 0 ? (
          <p className="pub-text-muted mt-12 font-body text-[15px]">Статей пока нет — загляните позже.</p>
        ) : (
          <div className="mt-9 grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {articles.map((article) => (
              <Link
                key={article.id}
                href={`/articles/${article.slug}`}
                className="group block min-w-0"
                data-qa="article-card"
              >
                <ArticleCover
                  src={article.imageUrl}
                  title={article.title}
                  className="aspect-[16/10] w-full rounded-xl pub-border border"
                />
                <h2 className="pub-text mt-4 font-body text-[17px] font-semibold leading-snug transition-colors group-hover:text-[#d4af37]">
                  {article.title}
                </h2>
                {article.subtitle ? (
                  <p className="pub-text-muted mt-2 line-clamp-3 font-body text-[14px] leading-relaxed">
                    {article.subtitle}
                  </p>
                ) : null}
                {article.publishedAt ? (
                  <p className="pub-text-faint mt-3 font-body text-xs">
                    {formatDateRu(article.publishedAt, { day: 'numeric', month: 'long', year: 'numeric' })}
                  </p>
                ) : null}
              </Link>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
