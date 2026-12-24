'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { formatDateRu } from '@/lib/format-date';
import api, { type AdminArticle } from '@/lib/api-client';

export default function ArticlesAdminPage() {
  return (
    <ProtectedRoute requiredRoles={['admin', 'moderator', 'articles_moderator']}>
      <ArticlesAdminPageInner />
    </ProtectedRoute>
  );
}

function ArticlesAdminPageInner() {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [articles, setArticles] = useState<AdminArticle[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await api.getAdminArticles();
      setArticles(Array.isArray(rows) ? rows : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить статьи');
      setArticles([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (article: AdminArticle) => {
    if (!window.confirm(`Удалить статью «${article.title}» без возможности восстановления?`)) return;
    setBusyId(article.id);
    setError(null);
    try {
      await api.deleteArticle(article.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось удалить статью');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${t.page}`}>
      <div className="mb-5 flex shrink-0 flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className={`font-display text-2xl font-bold ${L ? 'text-[#1b1712]' : 'text-white'}`}>Статьи</h1>
          <p className={`mt-1 text-sm ${t.muted}`}>
            Раздел «Статьи» в подвале сайта: карточки с обложкой, заголовком и подзаголовком.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/dashboard" className={`${t.btnSecondary} !px-3 !py-2 !text-xs`}>
            <ArrowLeft className="h-3.5 w-3.5" />
            На панель
          </Link>
          <Link href="/dashboard/articles/create" className={t.btnPrimary} data-qa="add-article-button">
            <Plus className="h-4 w-4" />
            Добавить статью
          </Link>
        </div>
      </div>

      {error ? <div className={`${t.noticeErr} mb-4`}>{error}</div> : null}

      {loading ? (
        <div className={`${t.card} flex items-center justify-center gap-2 px-6 py-14 text-sm ${t.muted}`}>
          <Loader2 className="h-4 w-4 animate-spin" />
          Загрузка статей…
        </div>
      ) : articles.length === 0 ? (
        <div className={`${t.card} flex flex-col items-center justify-center gap-3 px-6 py-16 text-center`}>
          <FileText className={`h-10 w-10 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
          <p className={`font-display text-base font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
            Статей пока нет
          </p>
          <p className={`max-w-md text-sm ${t.muted}`}>Нажмите «Добавить статью», чтобы создать первую.</p>
        </div>
      ) : (
        <div className={t.tableWrap} data-qa="articles-admin-list">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={t.th}>
                <th className={`${t.th} min-w-[280px]`}>Статья</th>
                <th className={`${t.th} min-w-[110px]`}>Статус</th>
                <th className={`${t.th} min-w-[110px]`}>Дата</th>
                <th className={`${t.th} min-w-[170px]`} />
              </tr>
            </thead>
            <tbody>
              {articles.map((article) => (
                <tr key={article.id} className={t.tr} data-qa="articles-admin-row">
                  <td className={t.td}>
                    <p className={`font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>{article.title}</p>
                    <p className={`mt-0.5 max-w-[420px] truncate text-xs ${t.muted}`}>
                      {article.subtitle || '—'}
                    </p>
                    <p className={`mt-0.5 font-mono text-[10px] ${t.muted}`}>/articles/{article.slug}</p>
                  </td>
                  <td className={t.td}>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        article.isPublished
                          ? L
                            ? 'bg-[#edfaef] text-[#059669]'
                            : 'bg-emerald-500/15 text-emerald-400'
                          : L
                            ? 'bg-[#fcf9e8] text-[#996800]'
                            : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {article.isPublished ? 'Опубликована' : 'Черновик'}
                    </span>
                  </td>
                  <td className={`${t.td} ${t.muted}`}>
                    {formatDateRu(article.publishedAt ?? article.createdAt, { day: '2-digit', month: '2-digit', year: 'numeric' })}
                  </td>
                  <td className={`${t.td} text-right`}>
                    <div className="inline-flex gap-1.5">
                      <Link
                        href={`/dashboard/articles/${article.id}`}
                        className={`${t.btnSecondary} !px-2.5 !py-1.5 !text-xs`}
                        data-qa="edit-article-button"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Редактировать
                      </Link>
                      <button
                        type="button"
                        disabled={busyId === article.id}
                        onClick={() => remove(article)}
                        className={`${t.btnDanger} !px-2.5 !py-1.5 !text-xs`}
                        data-qa="delete-article-button"
                      >
                        {busyId === article.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Удалить
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
