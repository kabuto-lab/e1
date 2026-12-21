'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, EyeOff, Loader2, MessageSquareText, Plus, Trash2, X } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { formatDateTimeRu } from '@/lib/format-date';
import { api, type ModerationReviewItem } from '@/lib/api-client';
import { REVIEW_REJECT_REASONS } from '@/lib/moderation-reasons';
import { RejectReasonPicker } from '@/components/moderation/RejectReasonPicker';

const STATUS_LABEL: Record<string, { label: string; lightCls: string; darkCls: string }> = {
  approved: { label: 'Опубликован', lightCls: 'bg-[#edfaef] text-[#059669]', darkCls: 'bg-emerald-500/15 text-emerald-400' },
  pending: { label: 'На модерации', lightCls: 'bg-[#fcf9e8] text-[#996800]', darkCls: 'bg-amber-500/15 text-amber-300' },
  rejected: { label: 'Отклонён', lightCls: 'bg-[#fef2f2] text-[#dc2626]', darkCls: 'bg-red-500/15 text-red-300' },
};

/**
 * Блок «Отзывы» в редакторе анкеты (/dashboard/models/[id]/edit):
 * создание отзыва на эту анкету, публикация/снятие с публикации и удаление.
 * Находится вне <form id="edit-model-form">, чтобы не смешиваться с сохранением анкеты.
 */
export function AdminModelReviewsSection({
  modelId,
  isPublished,
  light,
  className,
}: {
  modelId: string;
  isPublished?: boolean;
  light: boolean;
  className: string;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [reviews, setReviews] = useState<ModerationReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [authorName, setAuthorName] = useState('');
  const [text, setText] = useState('');
  const [publish, setPublish] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await api.getModerationReviews({ modelId });
      setReviews(Array.isArray(rows) ? rows : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить отзывы');
      setReviews([]);
    } finally {
      setLoading(false);
    }
  }, [modelId]);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedText = text.trim();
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
      setAuthorName('');
      setText('');
      setPublish(true);
      setComposerOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить отзыв');
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = async (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выполнить действие');
    } finally {
      setBusyId(null);
    }
  };

  const remove = (r: ModerationReviewItem) => {
    if (!window.confirm(`Удалить отзыв от «${r.authorName}»?`)) return;
    void runAction(r.id, () => api.deleteReview(r.id));
  };

  return (
    <section className={className} aria-label="Отзывы модели" data-qa="admin-model-reviews">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2
            className={`text-xs font-bold uppercase tracking-wide ${light ? 'text-[#1b1712]' : 'text-gray-400'}`}
            style={light ? undefined : { fontFamily: 'Unbounded, sans-serif' }}
          >
            Отзывы
          </h2>
          <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${light ? 'bg-[#f5f2ec] text-[#57534e]' : 'bg-white/10 text-gray-300'}`}>
            {reviews.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setComposerOpen((v) => !v);
            setError(null);
          }}
          className={`flex items-center gap-1.5 rounded px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide transition-colors ${
            light
              ? 'border border-[#94700f] bg-[#94700f] text-white hover:bg-[#6b4f05]'
              : 'border border-[#d4af37]/30 bg-[#d4af37]/10 text-[#d4af37] hover:bg-[#d4af37]/15'
          }`}
          data-qa="admin-add-review-toggle"
        >
          {composerOpen ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
          {composerOpen ? 'Скрыть форму' : 'Добавить отзыв'}
        </button>
      </div>

      <p className={`mb-3 text-[10px] leading-relaxed ${light ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>
        Текстовые отзывы на этой анкете (без ответа девушки). Отзывы, оставленные гостями на сайте, появляются здесь со статусом «На модерации».
        {!isPublished ? ' Анкета пока не опубликована — отзывы станут видны на сайте после её публикации.' : ''}
      </p>

      {error ? <div className={`${t.noticeErr} mb-3 !p-2.5 !text-xs`}>{error}</div> : null}

      {composerOpen ? (
        <form
          onSubmit={submit}
          className={`mb-4 flex flex-col gap-2.5 rounded-lg border p-3 ${light ? 'border-[#e7e5e4] bg-[#faf8f4]' : 'border-white/[0.08] bg-black/20'}`}
          data-qa="admin-review-composer"
        >
          <label className="flex flex-col gap-1">
            <span className={`text-[9px] font-medium uppercase ${light ? 'text-[#44403c]' : 'text-gray-400'}`}>Имя автора (необязательно)</span>
            <input
              type="text"
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
              maxLength={60}
              placeholder="Аноним"
              className={t.inputXs}
              data-qa="admin-review-author"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={`text-[9px] font-medium uppercase ${light ? 'text-[#44403c]' : 'text-gray-400'}`}>Текст отзыва *</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Текст отзыва (от 10 до 2000 символов)…"
              className={`${t.textareaXs} !min-h-[72px]`}
              required
              data-qa="admin-review-text"
            />
          </label>
          <label className={`flex cursor-pointer items-center gap-2 text-[11px] ${light ? 'text-[#292524]' : 'text-[#e0dcd5]'}`}>
            <input
              type="checkbox"
              checked={publish}
              onChange={(e) => setPublish(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#d4af37]"
              data-qa="admin-review-publish"
            />
            Сразу опубликовать на анкете (иначе — отправить на модерацию)
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={submitting}
              className={`${t.btnPrimary} !px-3 !py-1.5 !text-xs`}
              data-qa="admin-review-submit"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              {publish ? 'Опубликовать' : 'Отправить на модерацию'}
            </button>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              disabled={submitting}
              className={`${t.btnSecondary} !px-3 !py-1.5 !text-xs`}
            >
              Отмена
            </button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <p className={`text-xs ${t.muted}`}>Загрузка отзывов…</p>
      ) : reviews.length === 0 ? (
        <div className={`flex items-center gap-2.5 rounded-lg border border-dashed px-3 py-4 ${light ? 'border-[#d6d3d1] text-[#57534e]' : 'border-white/[0.08] text-[#a8a29e]'}`}>
          <MessageSquareText className="h-4 w-4 shrink-0 opacity-60" />
          <p className="text-[11px]">Отзывов пока нет. Нажмите «Добавить отзыв», чтобы разместить первый.</p>
        </div>
      ) : (
        <div className="space-y-2.5" data-qa="admin-model-reviews-list">
          {reviews.map((r) => {
            const busy = busyId === r.id;
            const status = STATUS_LABEL[r.status ?? 'pending'] ?? STATUS_LABEL.pending;
            return (
              <article
                key={r.id}
                className={`flex flex-col gap-2 rounded-lg border p-3 ${light ? 'border-[#e7e5e4] bg-white' : 'border-white/[0.07] bg-black/15'}`}
                data-qa="admin-model-review-item"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-semibold ${light ? 'text-[#1b1712]' : 'text-white'}`}>{r.authorName}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold ${light ? status.lightCls : status.darkCls}`}>
                      {status.label}
                    </span>
                  </div>
                  <span className={`text-[10px] ${t.muted}`}>
                    {formatDateTimeRu(r.createdAt, { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>

                <p className={`whitespace-pre-line text-xs leading-relaxed ${light ? 'text-[#292524]' : 'text-[#e0dcd5]'}`}>{r.text}</p>

                {rejectingId === r.id ? (
                  <RejectReasonPicker
                    reasons={REVIEW_REJECT_REASONS}
                    busy={busy}
                    title="Причина отклонения"
                    onCancel={() => setRejectingId(null)}
                    onConfirm={async (reason) => {
                      await runAction(r.id, () => api.moderateReview(r.id, 'rejected', reason));
                      setRejectingId(null);
                    }}
                  />
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {r.status !== 'approved' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runAction(r.id, () => api.moderateReview(r.id, 'approved'))}
                        className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10px] font-semibold transition-colors disabled:opacity-50 ${
                          light
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                        }`}
                        data-qa="admin-review-approve"
                      >
                        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                        Опубликовать
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runAction(r.id, () => api.moderateReview(r.id, 'pending'))}
                        className={`${t.btnSecondary} !px-2.5 !py-1 !text-[10px]`}
                        data-qa="admin-review-unpublish"
                      >
                        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <EyeOff className="h-3 w-3" />}
                        Снять с публикации
                      </button>
                    )}
                    {r.status === 'pending' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setRejectingId(r.id)}
                        className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10px] font-semibold transition-colors disabled:opacity-50 ${
                          light
                            ? 'border-red-300 bg-white text-red-600 hover:bg-red-50'
                            : 'border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                        }`}
                        data-qa="admin-review-reject"
                      >
                        <X className="h-3 w-3" />
                        Отклонить
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => remove(r)}
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10px] font-semibold transition-colors disabled:opacity-50 ${
                        light
                          ? 'border-[#e7e5e4] bg-white text-[#57534e] hover:border-red-300 hover:text-red-600'
                          : 'border-white/[0.08] text-gray-400 hover:border-red-500/30 hover:text-red-300'
                      }`}
                      data-qa="admin-review-delete"
                    >
                      <Trash2 className="h-3 w-3" />
                      Удалить
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
