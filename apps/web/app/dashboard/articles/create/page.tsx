'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { ArticleEditorForm } from '@/components/dashboard/ArticleEditorForm';

export default function CreateArticlePage() {
  return (
    <ProtectedRoute requiredRoles={['admin', 'moderator', 'articles_moderator']}>
      <CreateArticlePageInner />
    </ProtectedRoute>
  );
}

function CreateArticlePageInner() {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${t.page}`}>
      <div className="mb-5 flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={`font-display text-2xl font-bold ${L ? 'text-[#1b1712]' : 'text-white'}`}>Новая статья</h1>
          <p className={`mt-1 text-sm ${t.muted}`}>Заполните заголовок, текст и при необходимости прикрепите картинку.</p>
        </div>
        <Link href="/dashboard/articles" className={`${t.btnSecondary} !px-3 !py-2 !text-xs`}>
          <ArrowLeft className="h-3.5 w-3.5" />
          К списку статей
        </Link>
      </div>

      <div className="max-w-3xl">
        <ArticleEditorForm />
      </div>
    </div>
  );
}
