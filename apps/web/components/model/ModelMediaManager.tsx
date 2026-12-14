'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { api, resolveUploadMimeType } from '@/lib/api-client';
import { publicMediaUrl } from '@/lib/public-media-url';
import { AlertCircle, Loader2, Upload, Trash2, Eye, EyeOff, Star, Video } from 'lucide-react';
import { ModelProfile } from '@/types/model';

import Image from 'next/image';
interface MediaItem {
  id: string;
  cdnUrl: string;
  isPublicVisible: boolean;
  sortOrder: number;
  createdAt?: string;
  fileType: 'photo' | 'video' | 'document';
}

export function ModelMediaManager({
  compactHeader = false,
  onCountChange,
}: {
  /** Внутри мастера анкеты заголовок шага уже есть — скрываем дублирующий H1. */
  compactHeader?: boolean;
  onCountChange?: (photosCount: number) => void;
}) {
  const [profile, setProfile] = useState<ModelProfile | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null); // mediaId currently being acted on
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const photos = media.filter((m) => m.fileType !== 'video');
  const videos = media.filter((m) => m.fileType === 'video');

  const loadMedia = useCallback(async (profileId: string) => {
    const raw = await api.getProfileMedia(profileId);
    const sorted = raw
      .filter((m: any) => m.cdnUrl?.trim())
      .sort((a: any, b: any) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
    const mapped = sorted.map((m: any) => ({
      id: m.id,
      cdnUrl: m.cdnUrl,
      isPublicVisible: m.isPublicVisible !== false,
      sortOrder: m.sortOrder ?? 0,
      createdAt: m.createdAt ?? m.created_at,
      fileType: m.fileType ?? 'photo',
    }));
    setMedia(mapped);
    onCountChange?.(mapped.filter((m) => m.fileType !== 'video').length);
  }, [onCountChange]);

  useEffect(() => {
    api.getMyModelProfile().then(async (p) => {
      const normalized = p ? { ...p, mainPhotoUrl: p.mainPhotoUrl ? publicMediaUrl(p.mainPhotoUrl) : p.mainPhotoUrl } : p;
      setProfile(normalized);
      if (normalized) await loadMedia(normalized.id);
    }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [loadMedia]);

  const handleVideoUpload = async (file: File) => {
    if (!profile) return;
    setUploadingVideo(true);
    setError(null);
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
        sortOrder: media.length,
      });
      await loadMedia(profile.id);
    } catch (err: any) {
      setError(err.message ?? 'Ошибка загрузки');
    } finally {
      setUploadingVideo(false);
    }
  };

  /** Батч-загрузка фото: один спиннер на всю пачку, файлы грузятся строго по очереди. */
  const uploadPhotos = async (files: File[]) => {
    if (!profile || files.length === 0) return;
    setUploading(true);
    setError(null);

    let sortOrder = media.length;
    let hasMain = photos.length > 0 || !!profile.mainPhotoUrl;

    for (const file of files) {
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
          sortOrder: sortOrder++,
        });
        if (!hasMain) {
          await api.setMainPhoto(mediaId, profile.id);
          setProfile((p) => p ? { ...p, mainPhotoUrl: publicMediaUrl(cdnUrl) } : p);
          hasMain = true;
        }
      } catch (err: any) {
        setError(err.message ?? 'Ошибка загрузки');
      }
    }

    await loadMedia(profile.id);
    setUploading(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    void uploadPhotos(files);
    e.target.value = '';
  };

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleVideoUpload(file);
    e.target.value = '';
  };

  const handleSetMain = async (item: MediaItem) => {
    if (!profile || busy) return;
    setBusy(item.id);
    try {
      await api.setMainPhoto(item.id, profile.id);
      setProfile((p) => p ? { ...p, mainPhotoUrl: item.cdnUrl } : p);
    } catch (err: any) {
      setError(err.message ?? 'Ошибка');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleVisibility = async (item: MediaItem) => {
    if (busy) return;
    setBusy(item.id);
    const next = !item.isPublicVisible;
    setMedia((prev) => prev.map((m) => m.id === item.id ? { ...m, isPublicVisible: next } : m));
    try {
      await api.updateMediaVisibility(item.id, { isPublicVisible: next });
    } catch (err: any) {
      setMedia((prev) => prev.map((m) => m.id === item.id ? { ...m, isPublicVisible: !next } : m));
      setError(err.message ?? 'Ошибка');
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async (item: MediaItem) => {
    if (!profile || busy) return;
    setBusy(item.id);
    try {
      await api.deleteMedia(item.id);
      if (profile.mainPhotoUrl === item.cdnUrl) {
        setProfile((p) => p ? { ...p, mainPhotoUrl: null } : p);
      }
      await loadMedia(profile.id);
    } catch (err: any) {
      setError(err.message ?? 'Ошибка удаления');
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 font-body text-sm mc-text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        Загрузка…
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex items-start gap-3 rounded-xl border mc-warn-badge p-4">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div className="font-body text-sm mc-warn">
          <p className="font-medium">Анкета не привязана к аккаунту</p>
          <p className="mt-0.5 mc-warn">Обратитесь к менеджеру.</p>
        </div>
      </div>
    );
  }

  const isUnverified = profile.verificationStatus !== 'verified';

  return (
    <div className="space-y-6">
      <div className={`flex flex-wrap items-center gap-3 ${compactHeader ? 'justify-end' : 'justify-between'}`}>
        {!compactHeader ? (
          <div>
            <h1 className="font-display text-2xl font-bold mc-text">Фото и видео</h1>
            <p className="mt-1 font-body text-sm mc-text-faint">
              Портфолио анкеты. Первое фото — главное на карточке.
            </p>
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-2 rounded-xl border border-[#d4af37]/30 bg-[#d4af37]/10 px-4 py-2 font-body text-sm font-medium mc-gold transition-colors hover:bg-[#d4af37]/15 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {uploading ? 'Загрузка…' : 'Добавить фото'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/avif"
          className="hidden"
          onChange={handleFileChange}
        />
      </div>

      {isUnverified && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border mc-warn-badge px-4 py-3 font-body text-sm mc-warn">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Фото и видео можно загрузить уже сейчас — в каталоге и анкете они появятся после верификации и проверки модератором.
          </span>
          <Link href="/model#verification" className="font-semibold underline underline-offset-4">
            Пройти верификацию →
          </Link>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 font-body text-sm mc-err">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-400/50 hover:text-red-400">✕</button>
        </div>
      )}

      {photos.length === 0 && !uploading ? (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed mc-border mc-pill py-16 transition-colors mc-hover-gold hover:bg-[#d4af37]/[0.03]"
        >
          <Upload className="h-10 w-10 mc-text-faint" />
          <div className="text-center">
            <p className="font-display text-sm font-semibold mc-text-faint">Нет фотографий</p>
            <p className="mt-0.5 font-body text-xs mc-text-faint">Нажмите, чтобы загрузить первое</p>
          </div>
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((item) => {
            const isMain = Boolean(profile.mainPhotoUrl) && publicMediaUrl(profile.mainPhotoUrl) === publicMediaUrl(item.cdnUrl);
            const isBusy = busy === item.id;

            // aspect-[3/4] + object-cover ниже — тот же кроп, что в карточке каталога
            // (app/models/ModelsClientPage.tsx): модель видит фото ровно так, как оно
            // будет выглядеть в каталоге. Держать в паритете.
            return (
              <div key={item.id} className="group relative aspect-[3/4] overflow-hidden rounded-xl border mc-border mc-surface-2">
                <Image unoptimized width={0} height={0}
                  src={item.cdnUrl}
                  alt=""
                  className={`h-full w-full object-cover transition-opacity ${item.isPublicVisible ? '' : 'opacity-40'}`}
                />

                {/* Overlay on hover */}
                <div className="absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/40" />

                {/* Main badge */}
                {isMain && (
                  <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-[#d4af37] px-2 py-0.5 font-body text-[10px] font-bold text-black">
                    <Star className="h-2.5 w-2.5 fill-black" />
                    Главное
                  </div>
                )}

                {/* Hidden badge */}
                {!item.isPublicVisible && (
                  <div className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 font-body text-[10px] mc-text-muted">
                    Скрыто
                  </div>
                )}

                {/* Action buttons */}
                {isBusy ? (
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin mc-text" />
                  </div>
                ) : (
                  <div className="absolute bottom-2 right-2 flex flex-col gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
                    {!isMain && (
                      <button
                        type="button"
                        onClick={() => handleSetMain(item)}
                        title="Сделать главным"
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d4af37] text-black shadow-lg transition-opacity hover:bg-[#c9a830]"
                      >
                        <Star className="h-4 w-4 fill-black" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleVisibility(item)}
                      title={item.isPublicVisible ? 'Скрыть' : 'Показать'}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/70 mc-text shadow-lg backdrop-blur-sm transition-colors hover:bg-black/90"
                    >
                      {item.isPublicVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      title="Удалить"
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/70 mc-text shadow-lg backdrop-blur-sm transition-colors hover:bg-red-600/90"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {/* Upload cell */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="aspect-[3/4] flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed mc-border mc-text-faint transition-colors mc-hover-gold mc-hover-gold-text/50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:mc-border disabled:hover:mc-text/20"
          >
            {uploading
              ? <Loader2 className="h-6 w-6 animate-spin" />
              : <Upload className="h-6 w-6" />
            }
            <span className="font-body text-xs">{uploading ? 'Загрузка…' : 'Добавить'}</span>
          </button>
        </div>
      )}

      {photos.length > 0 && (
        <p className="font-body text-xs mc-text-faint">
          Наведите на фото, чтобы увидеть действия. Скрытые фото не показываются клиентам.
        </p>
      )}

      {/* ── Видео ── */}
      <div className="flex flex-wrap items-start justify-between gap-3 pt-4">
        <div>
          <h2 className="font-display text-lg font-bold mc-text">Видео</h2>
          <p className="mt-1 font-body text-sm mc-text-faint">
            Ролики для анкеты — проходят ту же модерацию, что и фото.
          </p>
        </div>
        <button
          type="button"
          onClick={() => videoInputRef.current?.click()}
          disabled={uploadingVideo}
          className="flex items-center gap-2 rounded-xl border border-[#d4af37]/30 bg-[#d4af37]/10 px-4 py-2 font-body text-sm font-medium mc-gold transition-colors hover:bg-[#d4af37]/15 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {uploadingVideo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Video className="h-4 w-4" />}
          {uploadingVideo ? 'Загрузка…' : 'Добавить видео'}
        </button>
        <input
          ref={videoInputRef}
          type="file"
          accept="video/mp4,video/webm"
          className="hidden"
          onChange={handleVideoFileChange}
        />
      </div>

      {videos.length === 0 && !uploadingVideo ? (
        <button
          type="button"
          onClick={() => videoInputRef.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed mc-border mc-pill py-16 transition-colors mc-hover-gold hover:bg-[#d4af37]/[0.03]"
        >
          <Video className="h-10 w-10 mc-text-faint" />
          <div className="text-center">
            <p className="font-display text-sm font-semibold mc-text-faint">Нет видео</p>
            <p className="mt-0.5 font-body text-xs mc-text-faint">Нажмите, чтобы загрузить первое</p>
          </div>
        </button>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {videos.map((item) => {
            const isBusy = busy === item.id;
            return (
              <div key={item.id} className="group relative aspect-video overflow-hidden rounded-xl border mc-border mc-surface-2">
                <video
                  src={item.cdnUrl}
                  controls
                  className={`h-full w-full object-cover transition-opacity ${item.isPublicVisible ? '' : 'opacity-40'}`}
                />

                {!item.isPublicVisible && (
                  <div className="pointer-events-none absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 font-body text-[10px] mc-text-muted">
                    Скрыто
                  </div>
                )}

                {isBusy ? (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
                    <Loader2 className="h-6 w-6 animate-spin mc-text" />
                  </div>
                ) : (
                  <div className="absolute bottom-2 right-2 flex gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => handleToggleVisibility(item)}
                      title={item.isPublicVisible ? 'Скрыть' : 'Показать'}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/70 mc-text shadow-lg backdrop-blur-sm transition-colors hover:bg-black/90"
                    >
                      {item.isPublicVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      title="Удалить"
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/70 mc-text shadow-lg backdrop-blur-sm transition-colors hover:bg-red-600/90"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {videos.length > 0 && (
        <p className="font-body text-xs mc-text-faint">
          Скрытые видео не показываются клиентам.
        </p>
      )}
    </div>
  );
}
