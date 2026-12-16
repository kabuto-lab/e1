'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Check, FileText, Image as ImageIcon, Loader2, Play, X } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { formatDateTimeRu } from '@/lib/format-date';
import {
  MEDIA_REJECT_REASONS,
  type ModerationMediaItem,
} from '@/lib/moderation-reasons';
import { RejectReasonPicker } from './RejectReasonPicker';
import { MediaLightbox } from './MediaLightbox';

/**
 * Сетка остальных медиа на проверке (портфолио и документы без заявки на верификацию).
 * Крупный просмотр object-contain, лайтбокс внутри страницы и чипсы причин отклонения.
 */
export function MediaModerationGrid({
  media,
  busyId,
  onApprove,
  onReject,
}: {
  media: ModerationMediaItem[];
  busyId: string | null;
  onApprove: (m: ModerationMediaItem) => Promise<void>;
  onReject: (m: ModerationMediaItem, reason: string) => Promise<void>;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (media.length === 0) {
    return (
      <div className={`${t.card} flex flex-col items-center justify-center gap-3 px-6 py-16 text-center`}>
        <ImageIcon className={`h-10 w-10 ${L ? 'text-emerald-600' : 'text-emerald-400'}`} />
        <p className={`font-display text-base font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
          Нет медиа на проверке
        </p>
        <p className={`max-w-md text-sm ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>
          Все загруженные фотографии, видео и документы уже проверены.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" data-qa="media-moderation-grid">
        {media.map((m, idx) => (
          <div key={m.id} className={`${t.card} flex flex-col overflow-hidden`}>
            {m.albumCategory === 'verified' || m.albumCategory === 'verification_video' ? (
              <div className={`px-3 pt-2 text-[10px] font-semibold uppercase tracking-wide ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`}>
                {m.albumCategory === 'verified' ? 'Верификационное фото' : 'Видео-верификация'}
              </div>
            ) : null}
            <div className="relative m-3 mb-2 flex h-52 items-center justify-center overflow-hidden rounded-lg bg-black/50">
              {m.fileType === 'photo' && m.cdnUrl ? (
                <button type="button" onClick={() => setLightboxIndex(idx)} className="relative block h-full w-full" title="Открыть полный размер">
                  <Image src={m.cdnUrl} alt="" fill unoptimized className="object-contain" sizes="(max-width: 640px) 100vw, 33vw" />
                </button>
              ) : m.fileType === 'video' && m.cdnUrl ? (
                <video src={m.cdnUrl} controls className="h-full w-full object-contain" />
              ) : (
                <FileText className="h-12 w-12 text-white/60" />
              )}
            </div>
            <div className="flex flex-1 flex-col gap-2 px-3 pb-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link
                    href={m.modelId ? `/dashboard/models/${m.modelId}/photos` : '/dashboard/models'}
                    className={`block truncate text-sm font-semibold ${t.link}`}
                  >
                    {m.displayName || 'Модель'}
                  </Link>
                  <p className={`text-[11px] ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>
                    {formatDateTimeRu(m.createdAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
                <span className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${L ? 'bg-[#f5f2ec] text-[#57534e]' : 'bg-white/10 text-gray-300'}`}>
                  {m.fileType === 'video' ? <Play className="h-3 w-3" /> : m.fileType === 'document' ? <FileText className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}
                  {m.fileType === 'video' ? 'Видео' : m.fileType === 'document' ? 'Файл' : 'Фото'}
                </span>
              </div>

              {m.albumCategory === 'verification_video' && m.metadata?.gesture ? (
                <p className={`rounded px-2 py-1 text-[11px] ${L ? 'bg-[#fdfaf2] text-[#94700f]' : 'bg-[#d4af37]/10 text-[#e0c25a]'}`}>
                  Жест: {m.metadata.gesture}
                </p>
              ) : null}

              {rejectingId === m.id ? (
                <RejectReasonPicker
                  reasons={MEDIA_REJECT_REASONS}
                  busy={busyId === `m-${m.id}`}
                  onCancel={() => setRejectingId(null)}
                  onConfirm={async (reason) => {
                    await onReject(m, reason);
                    setRejectingId(null);
                  }}
                />
              ) : (
                <div className="mt-auto flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === `m-${m.id}`}
                    onClick={() => onApprove(m)}
                    className={`flex flex-1 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      L
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                    }`}
                  >
                    {busyId === `m-${m.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    Одобрить
                  </button>
                  <button
                    type="button"
                    disabled={busyId === `m-${m.id}`}
                    onClick={() => setRejectingId(m.id)}
                    className={`flex flex-1 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      L
                        ? 'border-red-300 bg-white text-red-600 hover:bg-red-50'
                        : 'border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                    }`}
                  >
                    <X className="h-3.5 w-3.5" />
                    Отклонить
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {lightboxIndex !== null ? (
        <MediaLightbox
          items={media}
          index={lightboxIndex}
          busy={!!busyId}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
          onApprove={async (item) => {
            await onApprove(item);
            if (lightboxIndex >= media.length - 1) setLightboxIndex(null);
          }}
          onReject={(item) => {
            setLightboxIndex(null);
            setRejectingId(item.id);
          }}
        />
      ) : null}
    </>
  );
}
