'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import api, { type PublicModelReview } from '@/lib/api-client';

interface ReviewEntry {
  id: string;
  authorName: string;
  text: string;
}

/** Стартовые текстовые отзывы на странице анкеты; ниже выводятся одобренные модератором отзывы из БД. */
const INITIAL_MODEL_REVIEWS: ReviewEntry[] = [
  {
    id: 'initial-anon',
    authorName: 'Аноним',
    text: 'Это не мастер, это волшебница. Идеальная фигура, мягкие ручки, безупречное чувство тела. Лучшее, что я пробовал. Обязательно вернусь.',
  },
  {
    id: 'initial-svyat',
    authorName: 'Свят',
    text: 'Девушка реальная, похожа на фото, только волосы светлые. Общается вежливо, на связи сама. Принимает в чистой студии. Фигура спортивная, формы отличные. Массаж добросовестный, проминает тщательно. Эротика — мило.',
  },
  {
    id: 'initial-guest',
    authorName: 'Гость',
    text: 'Не салон! Девушка соответствует фото, квартира чистая. Стройная, но руки сильные. Массаж обалденный, заключительная часть тоже на высоте. Советую',
  },
];

export function ModelReviewsSection({
  modelId,
  modelName,
  className = '',
}: {
  modelId: string;
  modelName: string;
  className?: string;
}) {
  const [approved, setApproved] = useState<PublicModelReview[]>([]);
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getModelReviews(modelId)
      .then((rows) => {
        if (!cancelled && Array.isArray(rows)) setApproved(rows);
      })
      .catch(() => {
        // Отзывы из БД необязательны для отображения страницы — остаются стартовые.
      });
    return () => {
      cancelled = true;
    };
  }, [modelId]);

  const reviews: ReviewEntry[] = [
    ...INITIAL_MODEL_REVIEWS,
    ...approved.map((r) => ({ id: r.id, authorName: r.authorName, text: r.text })),
  ];

  return (
    <section aria-label="Отзывы" className={className} data-qa="model-reviews">
      <h2 className="pub-text font-body text-[21px] font-medium md:text-[24px]">Отзывы</h2>

      <div className="mt-5 grid grid-cols-1 gap-5 md:mt-6 md:grid-cols-3 md:gap-10">
        {reviews.map((review) => (
          <article
            key={review.id}
            className="pub-border border-t pt-4 first:border-t-0 first:pt-0 md:border-t-0 md:pt-0"
            data-qa="model-review-item"
          >
            <p className="pub-text font-body text-[15px] font-semibold">{review.authorName}</p>
            <p className="pub-text-2 mt-2 whitespace-pre-line font-body text-[14px] leading-relaxed">{review.text}</p>
          </article>
        ))}
      </div>

      <div className="mt-8 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="pub-btn-primary w-full px-8 py-3.5 text-[16px] sm:w-auto"
          data-qa="leave-review-button"
        >
          Оставить отзыв
        </button>
        <p className="pub-text-faint mt-2.5 text-center font-body text-[12px]">Проверяет модератор</p>
      </div>

      {formOpen ? (
        <ReviewFormModal modelId={modelId} modelName={modelName} onClose={() => setFormOpen(false)} />
      ) : null}
    </section>
  );
}

function ReviewFormModal({
  modelId,
  modelName,
  onClose,
}: {
  modelId: string;
  modelName: string;
  onClose: () => void;
}) {
  const [authorName, setAuthorName] = useState('');
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = authorName.trim();
    const trimmedText = text.trim();
    if (trimmedName.length > 60) {
      setError('Имя должно быть не длиннее 60 символов');
      return;
    }
    if (trimmedText.length < 10) {
      setError('Напишите отзыв чуть подробнее — минимум 10 символов');
      return;
    }
    if (trimmedText.length > 2000) {
      setError('Текст отзыва должен быть не длиннее 2000 символов');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.submitModelReview({
        modelId,
        ...(trimmedName ? { authorName: trimmedName } : {}),
        text: trimmedText,
      });
      setDone(true);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (/-> 429\b/.test(raw)) {
        setError('Слишком много отправок подряд. Попробуйте чуть позже.');
      } else if (/-> 404\b/.test(raw)) {
        setError('Анкета сейчас недоступна для отзывов.');
      } else if (/-> 400\b/.test(raw)) {
        setError('Проверьте имя (до 60 символов) и текст отзыва (от 10 до 2000 символов).');
      } else {
        setError('Не удалось отправить отзыв. Проверьте соединение и попробуйте ещё раз.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Оставить отзыв">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="pub-surface pub-border relative z-10 w-full max-w-md rounded-t-2xl border shadow-2xl sm:rounded-2xl">
        <div className="pub-border flex items-start justify-between border-b px-5 py-4">
          <div className="min-w-0">
            <h3 className="pub-text font-display text-[16px] font-semibold">Оставить отзыв</h3>
            <p className="pub-text-muted mt-1 truncate font-body text-xs">{modelName} · Проверяет модератор</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="pub-text-muted hover:pub-text -mr-1.5 rounded-lg p-1.5 transition-colors"
            aria-label="Закрыть"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {done ? (
          <div className="px-5 py-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500">
              <Check className="h-6 w-6" />
            </div>
            <h4 className="pub-text font-display text-[16px] font-semibold">Отзыв отправлен</h4>
            <p className="pub-text-muted mt-2 font-body text-sm leading-relaxed">
              Спасибо! После проверки модератором отзыв появится на странице анкеты.
            </p>
            <button type="button" onClick={onClose} className="pub-btn-secondary mt-6 px-6 py-2.5 text-sm">
              Закрыть
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4 px-5 py-5">
            <label className="flex flex-col gap-1.5">
              <span className="pub-text-muted font-body text-xs">Ваше имя (необязательно)</span>
              <input
                type="text"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                maxLength={60}
                placeholder="Аноним"
                className="pub-input"
                data-qa="review-author-input"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="pub-text-muted font-body text-xs">Текст отзыва *</span>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={5}
                maxLength={2000}
                placeholder="Расскажите о встрече…"
                className="pub-input min-h-[120px] resize-y leading-relaxed"
                required
                data-qa="review-text-input"
              />
            </label>

            <p className="pub-text-faint font-body text-xs leading-relaxed">
              Отзыв появится на странице только после одобрения модератором. Не указывайте телефон и другие контакты.
            </p>

            {error ? (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 font-body text-xs text-red-500" role="alert">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="pub-btn-primary mt-1 w-full px-6 py-3 text-[15px]"
              data-qa="review-submit-button"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {submitting ? 'Отправляем…' : 'Отправить на модерацию'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
