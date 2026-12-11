'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { agencyReviewsApi } from '@/lib/agency-reviews-api';
import { REVIEW_CHARACTERISTICS } from '@/lib/review-characteristics';

/** Сегодня в локальном часовом поясе — YYYY-MM-DD для <input type="date">. */
function localTodayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Отзыв агентства для режима правки — поля заполняются его значениями. */
export interface AgencyReviewEditing {
  id: string;
  authorName: string;
  rating: number;
  comment?: string | null;
  characteristics?: string[] | null;
  createdAt: string;
}

interface Props {
  modelId: string;
  modelName: string;
  /** Передан — модалка в режиме правки (PATCH /reviews/staff/:id), иначе создание. */
  editing?: AgencyReviewEditing | null;
  onClose: () => void;
}

export function AgencyReviewDialog({ modelId, modelName, editing, onClose }: Props) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const today = localTodayIso();
  const [authorName, setAuthorName] = useState(() => editing?.authorName ?? '');
  const [rating, setRating] = useState(() => editing?.rating ?? 5);
  const [comment, setComment] = useState(() => editing?.comment ?? '');
  const [characteristics, setCharacteristics] = useState<string[]>(() => editing?.characteristics ?? []);
  const [reviewDate, setReviewDate] = useState(() => (editing ? editing.createdAt.slice(0, 10) : today));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggleCharacteristic = (value: string) =>
    setCharacteristics((prev) => (prev.includes(value) ? prev.filter((c) => c !== value) : [...prev, value]));

  const submit = async () => {
    if (!authorName.trim()) {
      setFeedback({ ok: false, text: 'Укажите имя' });
      return;
    }
    if (!reviewDate || reviewDate > today) {
      setFeedback({ ok: false, text: 'Дата не может быть в будущем' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    const payload = {
      authorName: authorName.trim(),
      rating,
      comment: comment.trim(),
      characteristics,
      reviewDate,
    };
    try {
      if (editing) {
        await agencyReviewsApi.updateStaffReview(editing.id, payload);
      } else {
        await agencyReviewsApi.createStaffReview({ ...payload, modelId });
      }
      // Успех — закрываем модалку; родитель перезагрузит список, статус («ок» / «ожид.») виден там.
      onClose();
      return;
    } catch (e: unknown) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : 'Не удалось сохранить отзыв' });
    } finally {
      setBusy(false);
    }
  };

  const previewName = authorName.trim() || 'Имя';
  const ratingBtn = (active: boolean) =>
    `h-8 min-w-[2rem] rounded text-xs font-semibold transition-colors ${
      active
        ? L
          ? 'bg-[#2271b1] text-white'
          : 'bg-[#d4af37]/25 text-[#d4af37]'
        : L
          ? 'bg-[#f0f0f1] text-[#646970] hover:bg-[#dcdcde]'
          : 'bg-white/[0.06] text-white/35 hover:bg-white/[0.1]'
    }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Отзыв от агентства — ${modelName}`}
        onClick={(e) => e.stopPropagation()}
        className={`${t.card} max-h-[90vh] w-full max-w-md overflow-y-auto p-5`}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className={t.h3}>{editing ? 'Редактировать отзыв' : 'Отзыв от агентства'}</h2>
            <p className={`mt-0.5 text-xs ${t.muted}`}>{modelName}</p>
          </div>
          <button type="button" onClick={onClose} className={`rounded p-1 ${t.muted}`} aria-label="Закрыть">
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className={`mb-3 block ${t.label}`}>
          Имя автора
          <input
            type="text"
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            maxLength={60}
            placeholder="Ваше имя"
            className={`mt-1 ${t.input}`}
          />
        </label>

        <div className={`mb-1 ${t.label}`}>Оценка</div>
        <div className="mb-3 flex gap-1" role="group" aria-label="Оценка">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" onClick={() => setRating(n)} className={ratingBtn(n <= rating)} aria-pressed={n === rating}>
              {n}
            </button>
          ))}
        </div>

        <label className={`mb-3 block ${t.label}`}>
          Текст отзыва
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="Текст отзыва…"
            className={`mt-1 resize-none ${t.textarea}`}
          />
        </label>

        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Характеристики">
          {REVIEW_CHARACTERISTICS.map((c) => {
            const active = characteristics.includes(c.value);
            return (
              <button
                key={c.value}
                type="button"
                onClick={() => toggleCharacteristic(c.value)}
                aria-pressed={active}
                className={`rounded-full px-2.5 py-1 text-[11px] transition-colors ${active ? t.chipActive : t.chipInactive}`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <label className={`mb-4 block ${t.label}`}>
          Дата отзыва
          <input
            type="date"
            value={reviewDate}
            max={today}
            onChange={(e) => setReviewDate(e.target.value)}
            className={`mt-1 ${L ? '' : '[color-scheme:dark]'} ${t.input}`}
          />
        </label>

        {/* Превью: как отзыв будет подписан */}
        <div className={`mb-4 rounded-lg border p-3 ${L ? 'border-[#dcdcde] bg-[#f6f7f7]' : 'border-white/[0.08] bg-black/40'}`}>
          <div className={`mb-1 text-[10px] uppercase tracking-wide ${t.muted}`}>Превью</div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className={L ? 'text-[#1d2327]' : 'text-white/80'}>
              {previewName}
            </span>
            <span className={L ? 'text-[#dba617]' : 'text-[#d4af37]'}>{'★'.repeat(rating)}{'☆'.repeat(5 - rating)}</span>
          </div>
          {comment.trim() ? <p className={`mt-1 text-xs ${t.muted}`}>{comment.trim()}</p> : null}
          {characteristics.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1">
              {REVIEW_CHARACTERISTICS.filter((c) => characteristics.includes(c.value)).map((c) => (
                <span
                  key={c.value}
                  className={`rounded-full border px-2 py-0.5 text-[10px] ${
                    L ? 'border-[#c3c4c7] text-[#50575e]' : 'border-white/[0.1] text-white/55'
                  }`}
                >
                  {c.label}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <button type="button" disabled={busy} onClick={submit} className={`${t.btnPrimary} w-full justify-center disabled:opacity-50`}>
          {busy ? 'Сохранение…' : editing ? 'Сохранить изменения' : 'Опубликовать отзыв'}
        </button>
        {feedback ? (
          <p className={`mt-2 text-xs ${feedback.ok ? 'text-emerald-500' : 'text-red-500'}`}>{feedback.text}</p>
        ) : null}
      </div>
    </div>
  );
}
