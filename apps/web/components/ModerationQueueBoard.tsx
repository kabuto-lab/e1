'use client';

/**
 * Очередь модерации: вкладки «Верификация личности» (мастер–деталь по анкетам),
 * «Медиа на проверке» и «Отзывы».
 * Используется на /dashboard и на /dashboard/moderation.
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { UserCheck, Images, MessageSquareText, RefreshCw, AlertCircle } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { api, type ModerationReviewItem } from '@/lib/api-client';
import { ymModelVerificationSuccess } from '@/lib/metrika';
import { cascadeProfileDecision, pendingMediaIdsForProfile, type ProfileDecision } from '@/lib/profile-moderation-cascade';
import {
  isVerificationMedia,
  type ModerationMediaItem,
} from '@/lib/moderation-reasons';
import { VerificationWorkspace, type VerificationProfile } from '@/components/moderation/VerificationWorkspace';
import { MediaModerationGrid } from '@/components/moderation/MediaModerationGrid';
import { ReviewsModerationList } from '@/components/moderation/ReviewsModerationList';

export type ModProfile = VerificationProfile;
export type ModMedia = ModerationMediaItem;
export type ModReview = ModerationReviewItem;
export type ModerationTab = 'verification' | 'media' | 'reviews';

export type ModerationQueueBoardVariant = 'page' | 'dashboard';

export function ModerationQueueBoard({
  variant: _variant = 'page',
  className = '',
  initialTab = 'verification',
}: {
  variant?: ModerationQueueBoardVariant;
  className?: string;
  initialTab?: ModerationTab;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [profiles, setProfiles] = useState<ModProfile[]>([]);
  const [media, setMedia] = useState<ModMedia[]>([]);
  const [reviews, setReviews] = useState<ModReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ModerationTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadQueue = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const data = await api.getModerationQueue();
      setProfiles(Array.isArray(data.profiles) ? (data.profiles as ModProfile[]) : []);
      setMedia(Array.isArray(data.media) ? (data.media as ModMedia[]) : []);
      setReviews(Array.isArray(data.reviews) ? data.reviews : []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить очередь');
      setProfiles([]);
      setMedia([]);
      setReviews([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const modelIdsInQueue = useMemo(() => new Set(profiles.map((p) => p.id)), [profiles]);

  // Медиа без заявки на верификацию: портфолио/документы уже верифицированных анкет
  // или файлы без анкеты. Верификационные файлы анкет из очереди смотрим в карточке анкеты.
  const standaloneMedia = useMemo(
    () =>
      media.filter(
        (m) =>
          (!m.modelId || !modelIdsInQueue.has(m.modelId)) &&
          (!isVerificationMedia(m) || !m.modelId || !modelIdsInQueue.has(m.modelId)),
      ),
    [media, modelIdsInQueue],
  );

  // Очередь перезагружаем и после ошибки: каскад по анкете мог успеть обработать часть файлов.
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

  const decideProfile = (p: ModProfile, decision: ProfileDecision, reason?: string, hideContacts?: boolean) =>
    run(`p-${p.id}`, async () => {
      const { failedMediaIds } = await cascadeProfileDecision(
        p.id,
        decision,
        pendingMediaIdsForProfile(p.id, media),
        {
          setProfile: async (id, d, r, hc) => {
            const result = await api.moderateProfileVerification(id, d, r, hc);
            if (d === 'verified') ymModelVerificationSuccess(id);
            return result;
          },
          approveMedia: (id) => api.approveProfileMedia(id),
          rejectMedia: (id, r) => api.rejectProfileMedia(id, r),
        },
        reason,
        hideContacts,
      );
      if (failedMediaIds.length > 0) {
        throw new Error(`Не удалось обработать ${failedMediaIds.length} файлов`);
      }
    });

  const decideMedia = (m: ModMedia, decision: 'approved' | 'rejected', reason?: string) =>
    run(`m-${m.id}`, () =>
      decision === 'approved'
        ? api.approveProfileMedia(m.id)
        : api.rejectProfileMedia(m.id, reason || 'Content violates guidelines'),
    );

  const decideReview = (r: ModReview, decision: 'approved' | 'rejected', reason?: string) =>
    run(`r-${r.id}`, () => api.moderateReview(r.id, decision, reason));

  return (
    <div className={`flex min-h-0 flex-col font-body ${className}`} data-qa="moderation-queue-board">
      <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className={`inline-flex rounded-lg border p-1 ${L ? 'border-[#e7e5e4] bg-[#f5f2ec]' : 'border-white/[0.08] bg-[#0f0e0d]'}`}>
          <button
            type="button"
            onClick={() => setActiveTab('verification')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-semibold transition-colors ${
              activeTab === 'verification'
                ? L
                  ? 'bg-white text-[#1b1712] shadow-sm'
                  : 'bg-[#d4af37]/15 text-[#e0c25a]'
                : L
                  ? 'text-[#57534e] hover:text-[#1b1712]'
                  : 'text-[#a8a29e] hover:text-white'
            }`}
            data-qa="tab-verification"
          >
            <UserCheck className="h-4 w-4" />
            Верификация личности
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                profiles.length > 0
                  ? L
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-amber-400/15 text-amber-300'
                  : L
                    ? 'bg-[#f5f2ec] text-[#78716c]'
                    : 'bg-white/10 text-gray-400'
              }`}
            >
              {profiles.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('media')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-semibold transition-colors ${
              activeTab === 'media'
                ? L
                  ? 'bg-white text-[#1b1712] shadow-sm'
                  : 'bg-[#d4af37]/15 text-[#e0c25a]'
                : L
                  ? 'text-[#57534e] hover:text-[#1b1712]'
                  : 'text-[#a8a29e] hover:text-white'
            }`}
            data-qa="tab-media"
          >
            <Images className="h-4 w-4" />
            Медиа на проверке
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                L ? 'bg-[#faf8f4] text-[#57534e]' : 'bg-white/10 text-gray-400'
              }`}
            >
              {standaloneMedia.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reviews')}
            className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-semibold transition-colors ${
              activeTab === 'reviews'
                ? L
                  ? 'bg-white text-[#1b1712] shadow-sm'
                  : 'bg-[#d4af37]/15 text-[#e0c25a]'
                : L
                  ? 'text-[#57534e] hover:text-[#1b1712]'
                  : 'text-[#a8a29e] hover:text-white'
            }`}
            data-qa="tab-reviews"
          >
            <MessageSquareText className="h-4 w-4" />
            Отзывы
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                reviews.length > 0
                  ? L
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-amber-400/15 text-amber-300'
                  : L
                    ? 'bg-[#f5f2ec] text-[#78716c]'
                    : 'bg-white/10 text-gray-400'
              }`}
            >
              {reviews.length}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => loadQueue()}
          disabled={loading}
          className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold ${t.btnSecondary}`}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Обновить
        </button>
      </div>

      {error && (
        <div
          className={`mb-4 flex shrink-0 items-start gap-2 rounded-md border px-3 py-2 text-sm ${
            L ? 'border-[#dc2626] bg-[#fef2f2] text-[#dc2626]' : 'border-red-500/40 bg-red-500/10 text-red-300'
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {loading && profiles.length === 0 && media.length === 0 && reviews.length === 0 ? (
        <div className={`${t.card} py-16 text-center text-sm ${t.muted}`}>Загрузка очереди…</div>
      ) : activeTab === 'verification' ? (
        <VerificationWorkspace
          profiles={profiles}
          media={media}
          busyId={busyId}
          onDecideProfile={decideProfile}
          onDecideMedia={decideMedia}
        />
      ) : activeTab === 'media' ? (
        <MediaModerationGrid media={standaloneMedia} busyId={busyId} onApprove={(m) => decideMedia(m, 'approved')} onReject={(m, r) => decideMedia(m, 'rejected', r)} />
      ) : (
        <ReviewsModerationList
          reviews={reviews}
          busyId={busyId}
          onApprove={(r) => decideReview(r, 'approved')}
          onReject={(r, reason) => decideReview(r, 'rejected', reason)}
          onChanged={loadQueue}
        />
      )}
    </div>
  );
}
