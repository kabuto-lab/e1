'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { ArticleEditorForm } from '@/components/dashboard/ArticleEditorForm';
import api, { type AdminArticle } from '@/lib/api-client';
import { useParams } from 'next/navigation';

export default function EditArticlePage() {
  return (
    <ProtectedRoute requiredRoles={['admin', 'moderator', 'articles_moderator']}>
      <EditArticlePageInner />
    </ProtectedRoute>
  );
}

function EditArticlePageInner() {
  const params = useParams();
  const id = params?.id as string;
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [article, setArticle] = useState<AdminArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getAdminArticles()
      .then((rows) => {
        if (cancelled) return;
        const found = (Array.isArray(rows) ? rows : []).find((a) => a.id === id);
        if (!found) setError('Статья не найдена');
        else setArticle(found);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Не удалось загрузить статью');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${t.page}`}>
      <div className="mb-5 flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={`font-display text-2xl font-bold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
            {article ? 'Редактирование статьи' : 'Статья'}
          </h1>
          {article ? (
            <p className={`mt-1 text-sm ${t.muted}`}>{article.title}</p>
          ) : null}
        </div>
        <Link href="/dashboard/articles" className={`${t.btnSecondary} !px-3 !py-2 !text-xs`}>
          <ArrowLeft className="h-3.5 w-3.5" />
          К списку статей
        </Link>
      </div>

      {loading ? (
        <div className={`${t.card} flex items-center justify-center gap-2 px-6 py-14 text-sm ${t.muted}`}>
          <Loader2 className="h-4 w-4 animate-spin" />
          Загрузка статьи…
        </div>
      ) : error || !article ? (
        <div className={t.noticeErr}>{error || 'Статья не найдена'}</div>
      ) : (
        <div className="max-w-3xl">
          <ArticleEditorForm article={article} />
        </div>
      )}
    </div>
  );
}
