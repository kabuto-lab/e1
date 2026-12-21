'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, ExternalLink, EyeOff, Loader2, MessageSquareText, Plus, Trash2, X } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { formatDateTimeRu } from '@/lib/format-date';
import { api, type ModerationReviewItem } from '@/lib/api-client';
import type { Profile } from '@/types/model';
import { REVIEW_REJECT_REASONS } from '@/lib/moderation-reasons';
import { RejectReasonPicker } from './RejectReasonPicker';

/**
 * Вкладка «Отзывы» в очереди модерации:
 * — создание отзыва на любую доступную анкету (сразу опубликовать или отправить на модерацию);
 * — одобрение / отклонение новых отзывов;
 * — список опубликованных с возможностью снять с публикации или удалить.
 */
export function ReviewsModerationList({
  reviews,
  busyId,
  onApprove,
  onReject,
  onChanged,
}: {
  reviews: ModerationReviewItem[];
  busyId: string | null;
  onApprove: (r: ModerationReviewItem) => Promise<void>;
  onReject: (r: ModerationReviewItem, reason: string) => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [published, setPublished] = useState<ModerationReviewItem[]>([]);
  const [publishedLoading, setPublishedLoading] = useState(true);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadPublished = useCallback(async () => {
    setPublishedLoading(true);
    try {
      const rows = await api.getModerationReviews('approved');
      setPublished(Array.isArray(rows) ? rows : []);
    } catch {
      setPublished([]);
    } finally {
      setPublishedLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPublished();
  }, [loadPublished]);

  const unpublish = async (r: ModerationReviewItem) => {
    setActionBusyId(r.id);
    setActionError(null);
    try {
      await api.moderateReview(r.id, 'pending');
      await Promise.all([loadPublished(), onChanged()]);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Не удалось снять отзыв с публикации');
    } finally {
      setActionBusyId(null);
    }
  };

  const remove = async (r: ModerationReviewItem) => {
    if (!window.confirm(`Удалить отзыв от «${r.authorName}» без возможности восстановления?`)) return;
    setActionBusyId(r.id);
    setActionError(null);
    try {
      await api.deleteReview(r.id);
      await Promise.all([loadPublished(), onChanged()]);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Не удалось удалить отзыв');
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={`text-sm ${t.muted}`}>
          Новые отзывы гостей попадают на модерацию. Отзыв, созданный здесь, можно сразу опубликовать на анкете.
        </p>
        <button
          type="button"
          onClick={() => setComposerOpen(true)}
          className={t.btnPrimary}
          data-qa="add-review-button"
        >
          <Plus className="h-4 w-4" />
          Добавить отзыв
        </button>
      </div>

      {actionError ? <div className={t.noticeErr}>{actionError}</div> : null}

      <section aria-label="Отзывы на модерации">
        <h3 className={`mb-3 font-display text-sm font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
          На модерации ({reviews.length})
        </h3>
        {reviews.length === 0 ? (
          <div className={`${t.card} flex flex-col items-center justify-center gap-3 px-6 py-12 text-center`}>
            <MessageSquareText className={`h-9 w-9 ${L ? 'text-emerald-600' : 'text-emerald-400'}`} />
            <p className={`max-w-md text-sm ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>
              Нет новых отзывов на проверке.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-qa="reviews-moderation-list">
            {reviews.map((r) => {
              const busy = busyId === `r-${r.id}`;
              return (
                <article key={r.id} className={`${t.card} flex flex-col gap-3 p-4`} data-qa="moderation-review-item">
                  <ReviewCardHeader review={r} />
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
                    <div className="mt-auto flex gap-2">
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
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Опубликованные отзывы" className={`border-t pt-5 ${t.borderRow}`}>
        <h3 className={`mb-3 font-display text-sm font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
          Опубликованные ({published.length})
        </h3>
        {publishedLoading ? (
          <p className={`text-sm ${t.muted}`}>Загрузка…</p>
        ) : published.length === 0 ? (
          <p className={`text-sm ${t.muted}`}>Пока нет опубликованных отзывов. Нажмите «Добавить отзыв», чтобы создать первый.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-qa="published-reviews-list">
            {published.map((r) => {
              const busy = actionBusyId === r.id;
              return (
                <article key={r.id} className={`${t.card} flex flex-col gap-3 p-4`} data-qa="published-review-item">
                  <ReviewCardHeader review={r} />
                  <p className={`whitespace-pre-line rounded-lg px-3 py-2.5 text-sm leading-relaxed ${L ? 'bg-[#faf8f4] text-[#292524]' : 'bg-black/20 text-[#e0dcd5]'}`}>
                    {r.text}
                  </p>
                  <div className="mt-auto flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => unpublish(r)}
                      className={`${t.btnSecondary} flex-1 !px-3 !py-2 !text-xs`}
                      data-qa="unpublish-review-button"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <EyeOff className="h-3.5 w-3.5" />}
                      Снять с публикации
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => remove(r)}
                      className={`${t.btnDanger} flex-1 !px-3 !py-2 !text-xs`}
                      data-qa="delete-review-button"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Удалить
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {composerOpen ? (
        <StaffReviewComposerModal
          onClose={() => setComposerOpen(false)}
          onSaved={async () => {
            setComposerOpen(false);
            await Promise.all([loadPublished(), onChanged()]);
          }}
        />
      ) : null}
    </div>
  );
}

function ReviewCardHeader({ review: r }: { review: ModerationReviewItem }) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  return (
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
  );
}

function StaffReviewComposerModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [models, setModels] = useState<Profile[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modelId, setModelId] = useState('');
  const [authorName, setAuthorName] = useState('');
  const [text, setText] = useState('');
  const [publish, setPublish] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setModelsLoading(true);
    const timer = setTimeout(() => {
      api
        .getMyModelsPage({ limit: 50, offset: 0, isPublished: true, ...(search.trim() ? { search: search.trim() } : {}) })
        .then(({ items }) => {
          if (cancelled) return;
          setModels(items);
          setModelId((prev) => (items.some((m) => m.id === prev) ? prev : items[0]?.id ?? ''));
        })
        .catch(() => {
          if (!cancelled) setModels([]);
        })
        .finally(() => {
          if (!cancelled) setModelsLoading(false);
        });
    }, search.trim() ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedText = text.trim();
    if (!modelId) {
      setError('Выберите анкету');
      return;
    }
    if (trimmedText.length < 10) {
      setError('Текст отзыва должен быть не короче 10 символов');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.createStaffReview({
        modelId,
        ...(authorName.trim() ? { authorName: authorName.trim() } : {}),
        text: trimmedText,
        publish,
      });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить отзыв');
    } finally {
      setSubmitting(false);
    }
  };

  const overlayCls = L ? 'bg-[#1b1712]/40' : 'bg-black/70';

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Добавить отзыв">
      <div className={`absolute inset-0 ${overlayCls} backdrop-blur-sm`} onClick={onClose} aria-hidden />
      <div className={`${t.card} relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden shadow-2xl`}>
        <div className={`flex items-center justify-between border-b px-5 py-4 ${t.borderRow}`}>
          <h3 className={`font-display text-base font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>Добавить отзыв</h3>
          <button type="button" onClick={onClose} className={`rounded-lg p-1.5 ${t.muted} hover:opacity-80`} aria-label="Закрыть">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
          <label className="flex flex-col gap-1.5">
            <span className={t.label}>Поиск анкеты</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Имя модели или slug…"
              className={t.input}
              data-qa="staff-review-model-search"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className={t.label}>Анкета *</span>
            <select
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className={t.select}
              disabled={modelsLoading && models.length === 0}
              required
              data-qa="staff-review-model-select"
            >
              {models.length === 0 ? (
                <option value="">{modelsLoading ? 'Загрузка…' : 'Опубликованные анкеты не найдены'}</option>
              ) : (
                models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName} ({m.slug})
                  </option>
                ))
              )}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className={t.label}>Имя автора (необязательно)</span>
            <input
              type="text"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              maxLength={60}
              placeholder="Аноним"
              className={t.input}
              data-qa="staff-review-author"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className={t.label}>Текст отзыва *</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              maxLength={2000}
              placeholder="Текст отзыва (от 10 до 2000 символов)…"
              className={t.textarea}
              required
              data-qa="staff-review-text"
            />
          </label>

          <label className={`flex cursor-pointer items-center gap-2.5 text-sm ${L ? 'text-[#292524]' : 'text-[#e0dcd5]'}`}>
            <input
              type="checkbox"
              checked={publish}
              onChange={(e) => setPublish(e.target.checked)}
              className="h-4 w-4 accent-[#d4af37]"
              data-qa="staff-review-publish"
            />
            Сразу опубликовать на анкете (иначе — отправить на модерацию)
          </label>

          {error ? <div className={t.noticeErr}>{error}</div> : null}

          <div className="mt-1 flex gap-2">
            <button
              type="submit"
              disabled={submitting || !modelId}
              className={`${t.btnPrimary} flex-1`}
              data-qa="staff-review-submit"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {publish ? 'Опубликовать' : 'Отправить на модерацию'}
            </button>
            <button type="button" onClick={onClose} disabled={submitting} className={t.btnSecondary}>
              Отмена
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
