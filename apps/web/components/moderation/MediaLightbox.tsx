'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ModerationMediaItem } from '@/lib/moderation-reasons';

/**
 * Полноэкранный просмотр фото/видео внутри админки (без открытия новых вкладок):
 * Esc — закрыть, ←/→ — листать, A — одобрить, R — отклонить (если переданы обработчики).
 */
export function MediaLightbox({
  items,
  index,
  busy = false,
  onClose,
  onNavigate,
  onApprove,
  onReject,
}: {
  items: ModerationMediaItem[];
  index: number;
  busy?: boolean;
  onClose: () => void;
  onNavigate?: (nextIndex: number) => void;
  onApprove?: (item: ModerationMediaItem) => void;
  onReject?: (item: ModerationMediaItem) => void;
}) {
  const item = items[index];

  useEffect(() => {
    if (!item) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && onNavigate && index > 0) onNavigate(index - 1);
      if (e.key === 'ArrowRight' && onNavigate && index < items.length - 1) onNavigate(index + 1);
      if ((e.key === 'a' || e.key === 'A' || e.key === 'ф' || e.key === 'Ф') && onApprove && !busy) onApprove(item);
      if ((e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') && onReject && !busy) onReject(item);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [item, index, items.length, onClose, onNavigate, onApprove, onReject, busy]);

  if (!item?.cdnUrl || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex flex-col bg-black/90 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Просмотр медиа"
      data-qa="media-lightbox"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{item.displayName || 'Модель'}</p>
          <p className="text-xs text-white/60">
            {items.length > 1 ? `${index + 1} / ${items.length} · ` : ''}
            {item.albumCategory === 'verified'
              ? 'Верификационное фото'
              : item.albumCategory === 'verification_video'
                ? 'Видео-верификация'
                : item.fileType === 'video'
                  ? 'Видео'
                  : item.fileType === 'document'
                    ? 'Документ'
                    : 'Фото портфолио'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onApprove ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onApprove(item)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              Одобрить (A)
            </button>
          ) : null}
          {onReject ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onReject(item)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/90 px-3 py-2 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
              Отклонить (R)
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть просмотр"
            className="rounded-lg border border-white/15 bg-white/5 p-2 text-white hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-4">
        {items.length > 1 && index > 0 ? (
          <button
            type="button"
            onClick={() => onNavigate?.(index - 1)}
            aria-label="Предыдущее медиа"
            className="absolute left-4 z-10 rounded-full border border-white/15 bg-black/60 p-3 text-white hover:bg-black/90"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        ) : null}

        {item.fileType === 'video' ? (
          <video key={item.id} src={item.cdnUrl} controls autoPlay className="max-h-full max-w-full rounded-lg object-contain" />
        ) : item.fileType === 'document' ? (
          <a
            href={item.cdnUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-xl bg-white/10 px-6 py-4 text-sm text-white underline"
          >
            {item.metadata?.originalName || 'Открыть документ'}
          </a>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.cdnUrl} alt={item.displayName ?? ''} className="max-h-full max-w-full rounded-lg object-contain" />
        )}

        {items.length > 1 && index < items.length - 1 ? (
          <button
            type="button"
            onClick={() => onNavigate?.(index + 1)}
            aria-label="Следующее медиа"
            className="absolute right-4 z-10 rounded-full border border-white/15 bg-black/60 p-3 text-white hover:bg-black/90"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
