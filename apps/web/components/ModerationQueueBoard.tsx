'use client';

/**
 * Три колонки очереди модерации: анкеты, фото, видео/документы.
 * Используется на /dashboard и на /dashboard/moderation.
 */

import { useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import Link from 'next/link';
import { Check, X, User, Image as ImageIcon, Film, FileText, RefreshCw, AlertCircle } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { api } from '@/lib/api-client';
import { cascadeProfileDecision, pendingMediaIdsForProfile, type ProfileDecision } from '@/lib/profile-moderation-cascade';

import Image from 'next/image';
export interface ModProfile {
  id: string;
  displayName: string;
  slug: string;
  verificationStatus: string;
  createdAt: string;
  mainPhotoUrl?: string | null;
  isPublished?: boolean;
}

export interface ModMedia {
  id: string;
  modelId: string | null;
  cdnUrl: string | null;
  fileType: string;
  mimeType?: string;
  createdAt: string;
  displayName?: string | null;
  slug?: string | null;
  metadata?: { originalName?: string; gesture?: string } | null;
  albumCategory?: string | null;
}

function verificationLabel(s: string) {
  switch (s) {
    case 'pending':
      return 'Ожидает проверки';
    case 'video_required':
      return 'Нужно видео';
    case 'document_required':
      return 'Нужны документы';
    default:
      return s;
  }
}

export type ModerationQueueBoardVariant = 'page' | 'dashboard';

export function ModerationQueueBoard({
  variant = 'page',
  className = '',
}: {
  variant?: ModerationQueueBoardVariant;
  className?: string;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [profiles, setProfiles] = useState<ModProfile[]>([]);
  const [media, setMedia] = useState<ModMedia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setError(null);
    setLoading(true);
    const startedAt = Date.now();
    try {
      const data = await api.getModerationQueue();
      setProfiles(Array.isArray(data.profiles) ? (data.profiles as ModProfile[]) : []);
      setMedia(Array.isArray(data.media) ? (data.media as ModMedia[]) : []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить очередь');
      setProfiles([]);
      setMedia([]);
    } finally {
      const elapsed = Date.now() - startedAt;
      if (elapsed < 400) await new Promise((resolve) => setTimeout(resolve, 400 - elapsed));
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const photos = useMemo(() => media.filter((m) => m.fileType === 'photo'), [media]);
  const videos = useMemo(() => media.filter((m) => m.fileType === 'video'), [media]);
  const documents = useMemo(() => media.filter((m) => m.fileType === 'document'), [media]);

  const accentLink = L ? 'text-[#2271b1] hover:underline' : 'text-[#d4af37] hover:underline';

  const sectionShell =
    `${t.formSection} flex min-h-0 flex-col overflow-hidden ` +
    (variant === 'page'
      ? 'max-h-[min(72vh,640px)] min-h-[200px]'
      : 'min-h-[220px] max-h-[min(65vh,560px)] xl:h-full xl:max-h-none');

  const scrollList = 'min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-1';

  // Очередь перезагружаем и после ошибки: каскад по анкете мог успеть обработать часть файлов.
  // Ошибку выставляем после loadQueue — он сам сбрасывает error в начале.
  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusyId(id);
    let failure: string | null = null;
    try {
      await fn();
    } catch (e: unknown) {
      failure = e instanceof Error ? e.message : 'Ошибка';
    }
    try {
      await loadQueue();
    } finally {
      if (failure) setError(failure);
      setBusyId(null);
    }
  };

  const decideProfile = (p: ModProfile, decision: ProfileDecision) =>
    run(`p-${p.id}`, async () => {
      const { failedMediaIds } = await cascadeProfileDecision(p.id, decision, pendingMediaIdsForProfile(p.id, media), {
        setProfile: (id, d) => api.moderateProfileVerification(id, d),
        approveMedia: (id) => api.approveProfileMedia(id),
        rejectMedia: (id, reason) => api.rejectProfileMedia(id, reason),
      });
      if (failedMediaIds.length > 0) {
        throw new Error(`Не удалось обработать ${failedMediaIds.length} файлов`);
      }
    });

  const colTitle = (icon: ReactNode, title: string, count: number) => (
    <div className="mb-3 flex shrink-0 items-center justify-between gap-2 border-b border-current/10 pb-2">
      <div
        className={`flex items-center gap-2 text-xs font-bold uppercase tracking-wide ${L ? 'text-[#1d2327]' : 'text-white'}`}
      >
        <span className={L ? 'text-[#2271b1]' : 'text-[#d4af37]'}>{icon}</span>
        {title}
      </div>
      <span
        className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${L ? 'bg-[#f0f0f1] text-[#50575e]' : 'bg-white/10 text-gray-400'}`}
      >
        {count}
      </span>
    </div>
  );

  const gridClass =
    variant === 'dashboard'
      ? 'grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 min-[1660px]:h-[calc(100dvh-11.5rem)] min-[1660px]:grid-cols-3 min-[1660px]:gap-4 min-[1660px]:items-stretch'
      : 'grid grid-cols-1 gap-4 md:grid-cols-2 min-[1660px]:grid-cols-3';

  const showBlurb = variant === 'dashboard';

  return (
    <div className={`flex min-h-0 flex-col font-body ${className}`}>
      <div
        className={`mb-4 flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center ${showBlurb ? 'sm:justify-between' : 'sm:justify-end'}`}
      >
        {showBlurb ? (
          <p className={`text-sm ${t.muted}`}>
            Анкеты на верификацию и медиа — в одном месте. На широком экране три колонки, каждая со своей
            прокруткой.
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => loadQueue()}
          disabled={loading}
          className={`inline-flex shrink-0 items-center justify-center gap-2 self-start rounded border px-4 py-2 text-sm font-semibold sm:self-auto ${t.btnSecondary}`}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Обновить очередь
        </button>
      </div>

      {error && (
        <div
          className={`mb-4 flex shrink-0 items-start gap-2 rounded-md border px-3 py-2 text-sm ${
            L ? 'border-[#d63638] bg-[#fcf0f1] text-[#d63638]' : 'border-red-500/40 bg-red-500/10 text-red-300'
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {loading && profiles.length === 0 && media.length === 0 ? (
        <div className={`py-16 text-center text-sm ${t.muted}`}>Загрузка очереди…</div>
      ) : (
        <div className={gridClass}>
          <section className={sectionShell} aria-label="Анкеты на верификацию">
            {colTitle(<User className="h-4 w-4" />, 'Анкеты', profiles.length)}
            <div className={scrollList}>
              {profiles.length === 0 ? (
                <p className={`text-xs ${t.muted}`}>Нет анкет в очереди верификации.</p>
              ) : (
                profiles.map((p) => (
                  <div
                    key={p.id}
                    className={`rounded-lg border p-2.5 ${L ? 'border-[#dcdcde] bg-[#fcfcfc]' : 'border-white/[0.08] bg-black/20'}`}
                  >
                    <div className="mb-1 flex items-start justify-between gap-2">
                      <div>
                        <Link href={`/dashboard/models/${p.id}/edit`} className={`text-sm font-semibold ${accentLink}`}>
                          {p.displayName}
                        </Link>
                        <div className={`text-[10px] ${t.muted}`}>{p.slug}</div>
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                          L ? 'bg-[#fcf9e8] text-[#996800]' : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {verificationLabel(p.verificationStatus)}
                      </span>
                    </div>
                    <div className={`mb-2 text-[10px] ${t.muted}`}>
                      {new Date(p.createdAt).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}
                      {(() => {
                        const n = pendingMediaIdsForProfile(p.id, media).length;
                        return n > 0 ? (
                          <span title="Решение по анкете применится и к её файлам на модерации">{` · + ${n} файлов`}</span>
                        ) : null;
                      })()}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === `p-${p.id}`}
                        onClick={() => decideProfile(p, 'verified')}
                        className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1.5 text-[11px] font-semibold ${
                          L
                            ? 'border-[#00a32a] bg-[#edfaef] text-[#00a32a]'
                            : 'border-green-500/30 bg-green-500/15 text-green-400'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Верифицировать
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `p-${p.id}`}
                        onClick={() => decideProfile(p, 'rejected')}
                        className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1.5 text-[11px] font-semibold ${
                          L
                            ? 'border-[#d63638] bg-[#fcf0f1] text-[#d63638]'
                            : 'border-red-500/30 bg-red-500/15 text-red-400'
                        }`}
                      >
                        <X className="h-3.5 w-3.5" />
                        Отклонить
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className={sectionShell} aria-label="Фото на модерации">
            {colTitle(<ImageIcon className="h-4 w-4" />, 'Фото', photos.length)}
            <div className={scrollList}>
              {photos.length === 0 ? (
                <p className={`text-xs ${t.muted}`}>Нет фото в статусе «на проверке».</p>
              ) : (
                photos.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg border p-2.5 ${L ? 'border-[#dcdcde] bg-[#fcfcfc]' : 'border-white/[0.08] bg-black/20'}`}
                  >
                    {m.albumCategory === 'verified' && (
                      <div
                        className={`mb-2 inline-block rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                          L ? 'bg-[#fcf9e8] text-[#996800]' : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        Верификационное фото
                      </div>
                    )}
                    {m.cdnUrl ? (
                      /* object-contain, а не cover: модератор должен видеть фото целиком
                         (у верификационного проверяются лицо + лист + дата, cover резал
                         вертикальные селфи до центральной полосы). Клик — полный размер
                         в новой вкладке. */
                      <div className="mb-2 overflow-hidden rounded-md border border-black/10">
                        <a href={m.cdnUrl} target="_blank" rel="noopener noreferrer" title="Открыть фото целиком в новой вкладке">
                          <Image unoptimized width={0} height={0} src={m.cdnUrl} alt="" className="max-h-64 w-full bg-black/40 object-contain" />
                        </a>
                      </div>
                    ) : null}
                    <div className={`mb-2 text-[11px] ${L ? 'text-[#2c3338]' : 'text-gray-300'}`}>
                      {m.displayName || 'Модель'}{' '}
                      {m.modelId ? (
                        <Link href={`/dashboard/models/${m.modelId}/photos`} className={accentLink}>
                          (фото)
                        </Link>
                      ) : null}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === `m-${m.id}`}
                        onClick={() => run(`m-${m.id}`, () => api.approveProfileMedia(m.id))}
                        className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1.5 text-[11px] font-semibold ${
                          L
                            ? 'border-[#00a32a] bg-[#edfaef] text-[#00a32a]'
                            : 'border-green-500/30 bg-green-500/15 text-green-400'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Одобрить
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `m-${m.id}`}
                        onClick={() => {
                          const reason = window.prompt('Причина отклонения (необязательно):') ?? '';
                          run(`m-${m.id}`, () => api.rejectProfileMedia(m.id, reason || 'Content violates guidelines'));
                        }}
                        className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1.5 text-[11px] font-semibold ${
                          L
                            ? 'border-[#d63638] bg-[#fcf0f1] text-[#d63638]'
                            : 'border-red-500/30 bg-red-500/15 text-red-400'
                        }`}
                      >
                        <X className="h-3.5 w-3.5" />
                        Отклонить
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className={sectionShell} aria-label="Видео и документы">
            {colTitle(<Film className="h-4 w-4" />, 'Видео и файлы', videos.length + documents.length)}
            <div className={scrollList}>
              {videos.length === 0 && documents.length === 0 ? (
                <p className={`text-xs ${t.muted}`}>Нет видео или документов на модерации.</p>
              ) : (
                <>
                  {videos.map((m) => (
                    <div
                      key={m.id}
                      className={`mb-2 rounded-lg border p-2.5 ${L ? 'border-[#dcdcde] bg-[#fcfcfc]' : 'border-white/[0.08] bg-black/20'}`}
                    >
                      <div className="mb-2 flex items-center gap-2 text-[11px]">
                        <Film className="h-4 w-4 shrink-0 opacity-70" />
                        <span className={L ? 'text-[#2c3338]' : 'text-gray-300'}>
                          {m.albumCategory === 'verification_video' ? 'Видео-верификация' : 'Видео'} · {m.displayName || 'Модель'}
                        </span>
                      </div>
                      {m.albumCategory === 'verification_video' && m.metadata?.gesture && (
                        <div
                          className={`mb-2 rounded px-2 py-1.5 text-[11px] ${
                            L ? 'bg-[#fcf9e8] text-[#996800]' : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          <div className="text-[9px] font-semibold uppercase tracking-wide opacity-80">Заданный жест</div>
                          {m.metadata.gesture}
                        </div>
                      )}
                      {m.cdnUrl && (
                        <div className="mb-2 overflow-hidden rounded-md border border-black/10">
                          <video src={m.cdnUrl} controls className="h-36 w-full bg-black object-contain" />
                        </div>
                      )}
                      {m.modelId ? (
                        <div className={`mb-2 text-[10px] ${t.muted}`}>
                          <Link href={`/dashboard/models/${m.modelId}/photos`} className={accentLink}>
                            Открыть медиа модели
                          </Link>
                        </div>
                      ) : null}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === `m-${m.id}`}
                          onClick={() => run(`m-${m.id}`, () => api.approveProfileMedia(m.id))}
                          className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1.5 text-[11px] font-semibold ${
                            L
                              ? 'border-[#00a32a] bg-[#edfaef] text-[#00a32a]'
                              : 'border-green-500/30 bg-green-500/15 text-green-400'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Одобрить
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `m-${m.id}`}
                          onClick={() => {
                            const reason = window.prompt('Причина отклонения (необязательно):') ?? '';
                            run(`m-${m.id}`, () => api.rejectProfileMedia(m.id, reason || 'Content violates guidelines'));
                          }}
                          className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1.5 text-[11px] font-semibold ${
                            L
                              ? 'border-[#d63638] bg-[#fcf0f1] text-[#d63638]'
                              : 'border-red-500/30 bg-red-500/15 text-red-400'
                          }`}
                        >
                          <X className="h-3.5 w-3.5" />
                          Отклонить
                        </button>
                      </div>
                    </div>
                  ))}
                  {documents.map((m) => (
                    <div
                      key={m.id}
                      className={`mb-2 rounded-lg border p-2.5 ${L ? 'border-[#dcdcde] bg-[#fcfcfc]' : 'border-white/[0.08] bg-black/20'}`}
                    >
                      <div className="mb-2 flex items-center gap-2 text-[11px]">
                        <FileText className="h-4 w-4 shrink-0 opacity-70" />
                        <span className={L ? 'text-[#2c3338]' : 'text-gray-300'}>
                          {m.metadata?.originalName || 'Документ'} · {m.displayName || 'Модель'}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === `m-${m.id}`}
                          onClick={() => run(`m-${m.id}`, () => api.approveProfileMedia(m.id))}
                          className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1.5 text-[11px] font-semibold ${
                            L
                              ? 'border-[#00a32a] bg-[#edfaef] text-[#00a32a]'
                              : 'border-green-500/30 bg-green-500/15 text-green-400'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Одобрить
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `m-${m.id}`}
                          onClick={() => {
                            const reason = window.prompt('Причина отклонения (необязательно):') ?? '';
                            run(`m-${m.id}`, () => api.rejectProfileMedia(m.id, reason || 'Content violates guidelines'));
                          }}
                          className={`flex flex-1 items-center justify-center gap-1 rounded border px-2 py-1.5 text-[11px] font-semibold ${
                            L
                              ? 'border-[#d63638] bg-[#fcf0f1] text-[#d63638]'
                              : 'border-red-500/30 bg-red-500/15 text-red-400'
                          }`}
                        >
                          <X className="h-3.5 w-3.5" />
                          Отклонить
                        </button>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>

        </div>
      )}
    </div>
  );
}
