'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, ExternalLink, Loader2, MessageSquareText, Pencil, X } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { formatDateTimeRu } from '@/lib/format-date';
import type { ModerationReviewItem } from '@/lib/api-client';
import { REVIEW_REJECT_REASONS } from '@/lib/moderation-reasons';
import { RejectReasonPicker } from './RejectReasonPicker';

/**
 * Очередь новых отзывов от гостей (pending): одобрить (появится на анкете) или отклонить с причиной.
 * Создание и управление отзывами анкеты находится в её редакторе (/dashboard/models/[id]/edit).
 */
export function ReviewsModerationList({
  reviews,
  busyId,
  onApprove,
  onReject,
}: {
  reviews: ModerationReviewItem[];
  busyId: string | null;
  onApprove: (r: ModerationReviewItem) => Promise<void>;
  onReject: (r: ModerationReviewItem, reason: string) => Promise<void>;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [rejectingId, setRejectingId] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <p className={`text-sm ${t.muted}`}>
        Новые отзывы гостей попадают сюда до публикации. Создать отзыв или управлять опубликованными можно в{' '}
        <Link href="/dashboard/models/list" className={t.link}>
          редакторе анкеты
        </Link>
        .
      </p>

      {reviews.length === 0 ? (
        <div className={`${t.card} flex flex-col items-center justify-center gap-3 px-6 py-16 text-center`}>
          <MessageSquareText className={`h-10 w-10 ${L ? 'text-emerald-600' : 'text-emerald-400'}`} />
          <p className={`font-display text-base font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
            Нет отзывов на проверке
          </p>
          <p className={`max-w-md text-sm ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>
            Все отзывы от гостей уже проверены.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-qa="reviews-moderation-list">
          {reviews.map((r) => {
            const busy = busyId === `r-${r.id}`;
            return (
              <article key={r.id} className={`${t.card} flex flex-col gap-3 p-4`} data-qa="moderation-review-item">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    {r.modelSlug ? (
                      <Link
                        href={`/models/${r.modelSlug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1 truncate text-sm font-semibold ${t.link}`}
                      >
                        {r.modelDisplayName || 'Анкета'}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </Link>
                    ) : (
                      <span className={`text-sm font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                        {r.modelDisplayName || 'Анкета'}
                      </span>
                    )}
                    <p className={`mt-0.5 text-[11px] ${t.muted}`}>
                      {formatDateTimeRu(r.createdAt, { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${L ? 'bg-[#f6f2eb] text-[#44403c]' : 'bg-white/10 text-gray-200'}`}>
                    {r.authorName}
                  </span>
                </div>

                <p className={`whitespace-pre-line rounded-lg px-3 py-2.5 text-sm leading-relaxed ${L ? 'bg-[#faf8f4] text-[#292524]' : 'bg-black/20 text-[#e0dcd5]'}`}>
                  {r.text}
                </p>

                {rejectingId === r.id ? (
                  <RejectReasonPicker
                    reasons={REVIEW_REJECT_REASONS}
                    busy={busy}
                    title="Причина отклонения отзыва"
                    onCancel={() => setRejectingId(null)}
                    onConfirm={async (reason) => {
                      await onReject(r, reason);
                      setRejectingId(null);
                    }}
                  />
                ) : (
                  <div className="mt-auto flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onApprove(r)}
                      className={`flex flex-1 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                        L
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                      }`}
                      data-qa="approve-review-button"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                      Одобрить
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRejectingId(r.id)}
                      className={`flex flex-1 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                        L
                          ? 'border-red-300 bg-white text-red-600 hover:bg-red-50'
                          : 'border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                      }`}
                      data-qa="reject-review-button"
                    >
                      <X className="h-3.5 w-3.5" />
                      Отклонить
                    </button>
                    <Link
                      href={`/dashboard/models/${r.modelId}/edit`}
                      className={`${t.btnSecondary} !px-3 !py-2 !text-xs`}
                      title="Открыть редактор анкеты"
                      data-qa="edit-model-from-review"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Анкета
                    </Link>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
