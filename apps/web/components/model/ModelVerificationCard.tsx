'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { Calendar, CheckCircle2, Clock, FileText, Loader2, Upload, User, Video, X, XCircle } from 'lucide-react';
import { api, resolveUploadMimeType } from '@/lib/api-client';
import type { ModelProfile } from '@/types/model';
import { VideoGestureRecorder } from '@/components/VideoGestureRecorder';

const STATUS_LABEL: Record<ModelProfile['verificationStatus'], string> = {
  verified: 'Анкета верифицирована',
  pending: 'Анкета на проверке',
  video_required: 'Нужно видео',
  document_required: 'Нужны документы',
  rejected: 'Анкета отклонена',
};

/**
 * Верификация личности модели (фото с листом и датой + видео с жестом).
 * Живёт последним шагом мастера анкеты (/model/profile?step=verification).
 */
export function ModelVerificationCard({
  profile,
  onVerifiedChange,
}: {
  profile: ModelProfile;
  onVerifiedChange?: (status: ModelProfile['verificationStatus']) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [verificationPhotoUrl, setVerificationPhotoUrl] = useState<string | null>(null);
  const [verificationVideoUrl, setVerificationVideoUrl] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    api.getProfileMedia(profile.id)
      .then((media) => {
        setVerificationPhotoUrl(media.find((m) => m.albumCategory === 'verified' && m.cdnUrl?.trim())?.cdnUrl ?? null);
        setVerificationVideoUrl(media.find((m) => m.albumCategory === 'verification_video' && m.cdnUrl?.trim())?.cdnUrl ?? null);
      })
      .catch(() => {});
  }, [profile.id]);

  useEffect(() => {
    if (!lightboxUrl) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxUrl(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [lightboxUrl]);

  const uploadVerificationPhoto = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const mimeType = resolveUploadMimeType(file);
      const { uploadUrl, cdnUrl, mediaId } = await api.generatePresignedUrl({
        fileName: file.name,
        mimeType: mimeType as any,
        fileSize: file.size,
        modelId: profile.id,
      });
      await api.uploadToMinIO(uploadUrl, file, mimeType);
      await api.confirmUpload(mediaId, {
        cdnUrl,
        modelId: profile.id,
        metadata: { originalName: file.name },
        isPublicVisible: false,
        albumCategory: 'verified',
      });
      setVerificationPhotoUrl(cdnUrl);
      onVerifiedChange?.(profile.verificationStatus);
    } catch (err: any) {
      setUploadError(err.message ?? 'Ошибка загрузки');
    }
    setUploading(false);
  };

  if (profile.verificationStatus === 'verified') {
    return (
      <div className="mc-ok-badge flex items-start gap-3 rounded-xl border p-5">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="font-body text-sm">
          <p className="font-semibold">Личность подтверждена</p>
          <p className="mc-text-2 mt-1">Модератор проверил фото и видео. Анкета допущена к размещению и продвижению в каталоге.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5" data-qa="model-verification-step">
      {profile.verificationStatus === 'rejected' ? (
        <div className="mc-err-badge flex items-start gap-3 rounded-xl border p-4">
          <XCircle className="mc-err mt-0.5 h-5 w-5 shrink-0" />
          <div className="font-body text-sm">
            <p className="mc-err font-medium">Верификация отклонена</p>
            {profile.verificationRejectionReason ? (
              <p className="mc-text mt-1">
                <span className="mc-text-2">Причина: </span>
                {profile.verificationRejectionReason}
              </p>
            ) : null}
            <p className="mc-text-2 mt-0.5">Исправьте материалы и загрузите их повторно ниже — анкета снова попадёт на проверку.</p>
          </div>
        </div>
      ) : null}

      <div className="mc-card overflow-hidden rounded-2xl">
        <div className="mc-warn-badge flex items-center gap-3 border-b px-5 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400/15 mc-warn">
            <Clock className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <p className="mc-text font-display text-sm font-semibold">{STATUS_LABEL[profile.verificationStatus]}</p>
            <p className="mc-text-muted mt-0.5 font-body text-xs">Шаг 1 из 2 — верификационное фото</p>
          </div>
        </div>

        <div className="space-y-5 p-5 font-body">
          <p className="mc-text-2 text-sm">
            Чтобы подтвердить, что фотографии принадлежат вам, загрузите верификационное фото — на нём одновременно должны быть хорошо видны:
          </p>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <RequirementItem icon={User} label="Ваше лицо" />
            <RequirementItem icon={FileText} label={<>Лист с надписью «My&nbsp;Muse»</>} />
            <RequirementItem icon={Calendar} label="Текущая дата" />
          </div>

          <p className="mc-text-muted text-xs">
            Фото должно быть чётким, без фильтров и обработки — надпись и дата должны хорошо читаться. Водяной знак на верификационные материалы не накладывается.
          </p>

          <div>
            <p className="mc-text-faint mb-2 font-display text-xs font-semibold uppercase tracking-wide">Пример правильного фото</p>
            <div className="flex flex-wrap gap-3">
              {['/images/models/magnific_generate-a-verification-s_Doh5jdrpcl.jpg', '/images/models/magnific_generate-a-verification-s_rgJ2WL5xtc.jpg'].map((src) => (
                <Image
                  key={src}
                  unoptimized
                  width={0}
                  height={0}
                  src={src}
                  alt="Пример верификационного фото"
                  onClick={() => setLightboxUrl(src)}
                  className="mc-border h-20 w-20 shrink-0 cursor-zoom-in rounded-lg border object-cover transition-opacity hover:opacity-80 sm:h-24 sm:w-24"
                />
              ))}
            </div>
          </div>

          <div className="mc-border border-t pt-5">
            <div className="flex flex-wrap items-center gap-3">
              {verificationPhotoUrl ? (
                <Image
                  unoptimized
                  width={0}
                  height={0}
                  src={verificationPhotoUrl}
                  alt="Загруженное верификационное фото"
                  onClick={() => setLightboxUrl(verificationPhotoUrl)}
                  className="mc-border h-20 w-20 shrink-0 cursor-zoom-in rounded-lg border object-cover transition-opacity hover:opacity-80 sm:h-24 sm:w-24"
                />
              ) : null}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadVerificationPhoto(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-4 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-[#c49a2b] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {uploading ? 'Загрузка…' : verificationPhotoUrl ? 'Загрузить другое фото' : 'Загрузить верификационное фото'}
              </button>

              {!uploading && verificationPhotoUrl ? (
                <span className="mc-ok inline-flex items-center gap-1.5 text-xs font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Фото загружено
                </span>
              ) : null}

              {uploadError ? <span className="mc-err text-xs">{uploadError}</span> : null}
            </div>
          </div>
        </div>
      </div>

      <div className="mc-card overflow-hidden rounded-2xl">
        <div className="mc-warn-badge flex items-center gap-3 border-b px-5 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-400/15 mc-warn">
            <Video className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <p className="mc-text font-display text-sm font-semibold">Видео-подтверждение</p>
            <p className="mc-text-muted mt-0.5 font-body text-xs">Шаг 2 из 2 — запись с камеры</p>
          </div>
        </div>

        <div className="space-y-5 p-5 font-body">
          <p className="mc-text-2 text-sm">
            Запишите короткое видео прямо с камеры и повторите жест, который мы покажем — это подтверждает, что анкету ведёте именно вы.
          </p>

          {verificationVideoUrl ? (
            <div className="mc-border flex flex-wrap items-center gap-3 border-t pt-5">
              <video src={verificationVideoUrl} controls className="mc-border h-40 w-auto max-w-full shrink-0 rounded-lg border bg-black object-contain" />
              <span className="mc-ok inline-flex items-center gap-1.5 text-xs font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Видео загружено
              </span>
            </div>
          ) : (
            <VideoGestureRecorder modelId={profile.id} onUploaded={(url) => setVerificationVideoUrl(url)} />
          )}

          <p className="mc-text-muted text-xs">
            После загрузки фото и видео модератор проверит анкету. После успешной верификации анкета получит подтверждение и сможет выходить в каталог.
          </p>
        </div>
      </div>

      {lightboxUrl && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Просмотр верификационного фото"
          data-qa-verification-lightbox
          className="fixed inset-0 z-[100] flex cursor-pointer items-center justify-center bg-black/70 p-4 sm:p-8"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Закрыть"
            className="fixed right-4 top-4 z-[101] flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <Image unoptimized width={0} height={0} style={{ width: 'auto', height: 'auto' }} src={lightboxUrl} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
        </div>,
        document.body,
      )}
    </div>
  );
}

function RequirementItem({ icon: Icon, label }: { icon: React.ElementType; label: React.ReactNode }) {
  return (
    <div className="mc-border mc-surface-2 flex items-center gap-2.5 rounded-lg border px-3 py-2.5">
      <div className="mc-gold flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#d4af37]/10">
        <Icon className="h-3.5 w-3.5" />
      </div>
      <span className="mc-text-2 text-sm">{label}</span>
    </div>
  );
}
