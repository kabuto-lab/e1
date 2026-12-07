'use client';

import Image from 'next/image';
import { useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/Header';
import { apiUrl } from '@/lib/api-url';
import api from '@/lib/api-client';
import { agencyReviewsApi } from '@/lib/agency-reviews-api';
import { isConfirmedBookingReview, loadProfileReviewCatalog, stripAgencySuffix } from '@/lib/agency-reviews';
import { useAuth } from '@/components/AuthProvider';
import { ModelFavoriteButton } from '@/components/ModelFavoriteButton';
import { BookingTonModal } from '@/components/BookingTonModal';
import { REVIEW_CHARACTERISTICS } from '@/components/ReviewModal';
import { Pencil, X, Play, Copy, Check } from 'lucide-react';
import { resolveHeroSliderTypography, type HeroSliderTypography } from '@/lib/hero-slider-typography';
import { publicMediaUrl } from '@/lib/public-media-url';
import { useMassageMode } from '@/hooks/useMassageMode';
import { type MassageMaster, type MassageServiceProgram } from '@/lib/api-client';
import { GuestBookingModal } from '@/components/GuestBookingModal';
import { openTelegramLink, ymGoal } from '@/lib/metrika';
import { formatPrice } from '@/lib/format-price';
import { AVAILABILITY_CLIENT_LABEL, AVAILABILITY_DOT_COLOR } from '@/lib/availability';
import { ModelProgramsList } from '@/components/ModelProgramsList';
import type { ModelProgram } from '@/types/model';

interface ModelProfile {
  id: string;
  userId?: string | null;
  displayName: string;
  slug: string;
  biography?: string;
  verificationStatus: string;
  eliteStatus: boolean;
  isPublished: boolean;
  availabilityStatus?: string;
  nextAvailableAt?: string | null;
  physicalAttributes?: {
    age?: number;
    height?: number;
    weight?: number;
    bustSize?: number;
    bustType?: string;
    bodyType?: string;
    temperament?: string;
    sexuality?: string;
    hairColor?: string;
    eyeColor?: string;
    city?: string;
  };
  rateHourly?: number;
  rateOvernight?: number;
  mainPhotoUrl?: string;
  heroSliderTypography?: HeroSliderTypography | null;
  programs?: ModelProgram[];
  photos?: Array<{
    id: string;
    url: string;
    isVisible?: boolean;
    albumCategory?: string;
    sortOrder?: number;
    fileType?: string;
  }>;
}

interface ApiReview {
  id: string;
  rating: number;
  comment?: string | null;
  characteristics?: string[];
  isVerified?: boolean;
  isAgent?: boolean;
  clientLabel?: string;
  createdAt: string;
  moderationStatus?: 'pending' | 'approved' | 'rejected' | null;
}

interface ModelReviewsApi {
  averageRating: string;
  totalReviews: number;
  reviews: ApiReview[];
  canManageAgencyReviews?: boolean;
}

const BODY_TYPE_RU: Record<string, string> = {
  slim: 'Стройная', curvy: 'Пышная', bbw: 'Плюс', pear: 'Груша', fit: 'Спортивная',
};
const BUST_TYPE_RU: Record<string, string> = { natural: 'Натуральная', silicone: 'Силикон' };
const TEMPERAMENT_RU: Record<string, string> = { gentle: 'Нежный', active: 'Активный', adaptable: 'Гибкий' };

const AVAILABILITY_BADGE: Record<string, { label: string; dot: string; cls: string }> = {
  online: { label: AVAILABILITY_CLIENT_LABEL.online, dot: AVAILABILITY_DOT_COLOR.online, cls: 'bg-emerald-400/15 text-emerald-300' },
  in_shift: { label: AVAILABILITY_CLIENT_LABEL.in_shift, dot: AVAILABILITY_DOT_COLOR.in_shift, cls: 'bg-sky-400/15 text-sky-300' },
  busy: { label: AVAILABILITY_CLIENT_LABEL.busy, dot: AVAILABILITY_DOT_COLOR.busy, cls: 'bg-amber-400/15 text-amber-300' },
  offline: { label: AVAILABILITY_CLIENT_LABEL.offline, dot: AVAILABILITY_DOT_COLOR.offline, cls: 'bg-white/10 text-white/50' },
};

function formatNextAvailable(iso: string): string {
  const d = new Date(iso);
  const isToday = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return isToday ? time : `${d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}, ${time}`;
}

function isProxyUrl(url?: string) {
  return !!url && (url.startsWith('/pic-proxy/') || url.startsWith('/img-proxy/'));
}

function buildAllPhotos(profile: ModelProfile): { thumb: string; full: string }[] {
  const photosOnly = profile.photos?.filter((p) => p.fileType !== 'video') ?? [];
  return photosOnly.map((p) => {
    const u = publicMediaUrl(p.url);
    return { thumb: u, full: u };
  });
}

function buildAllVideos(profile: ModelProfile): { id: string; url: string }[] {
  const videosOnly = profile.photos?.filter((p) => p.fileType === 'video') ?? [];
  return videosOnly.map((p) => ({ id: p.id, url: publicMediaUrl(p.url) }));
}

function ModelTrustBadges({ profile }: { profile: ModelProfile }) {
  const showElite = profile.eliteStatus;
  const showVerified = profile.verificationStatus === 'verified';
  if (!showElite && !showVerified) return null;
  return (
    <div className="flex shrink-0 items-center gap-2">
      {showElite ? <span className="badge badge-gold whitespace-nowrap">Элитная</span> : null}
      {showVerified ? (
        <span className="badge badge-success" aria-label="Верифицирована">
          ✓
        </span>
      ) : null}
    </div>
  );
}

export function ModelProfilePageClient({
  slug,
  initialProfile,
  initialMedia,
}: {
  slug: string;
  initialProfile?: ModelProfile | null;
  initialMedia?: Array<{ id: string; url: string; isVisible?: boolean; albumCategory?: string; sortOrder?: number; fileType?: string }>;
}) {
  const { isAdmin, user: authUser } = useAuth();
  const router = useRouter();
  const massage = useMassageMode();
  const [master, setMaster] = useState<MassageMaster | null>(null);
  const [masterLoading, setMasterLoading] = useState(true);
  const [masterError, setMasterError] = useState<string | null>(null);
  const [programs, setPrograms] = useState<MassageServiceProgram[]>([]);
  const [showMasterBooking, setShowMasterBooking] = useState(false);

  useEffect(() => {
    if (!massage.enabled) return;
    let cancelled = false;
    setMasterLoading(true);
    setMasterError(null);
    api
      .getMassageMasterBySlug(slug)
      .then((m) => {
        if (cancelled) return;
        setMaster(m);
        return api.getMassagePrograms(m.id);
      })
      .then((p) => {
        if (!cancelled && p) setPrograms(p);
      })
      .catch(() => {
        if (!cancelled) setMasterError('Мастер не найден');
      })
      .finally(() => {
        if (!cancelled) setMasterLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [massage.enabled, slug]);

  const [profile, setProfile] = useState<ModelProfile | null>(() => {
    if (!initialProfile) return null;
    if (initialMedia && initialMedia.length > 0) {
      return { ...initialProfile, photos: initialMedia };
    }
    return initialProfile;
  });
  const [loading, setLoading] = useState(!initialProfile);
  const [error, setError] = useState<string | null>(null);
  const [activePhoto, setActivePhoto] = useState(0);
  const [videoLightboxUrl, setVideoLightboxUrl] = useState<string | null>(null);
  const [reviewPayload, setReviewPayload] = useState<ModelReviewsApi | null>(null);
  /** Роль из JWT — для формы отзыва агентства и кнопок правки/удаления (права проверяет сервер). */
  const [viewerRole, setViewerRole] = useState<string | null>(null);
  const [editingReview, setEditingReview] = useState<ApiReview | null>(null);
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [bookingModalVisible, setBookingModalVisible] = useState(false);
  const [showContactChoice, setShowContactChoice] = useState(false);
  const [contactChoiceVisible, setContactChoiceVisible] = useState(false);
  const [unlockedContacts, setUnlockedContacts] = useState<{
    contactTelegram: string | null;
    contactPhone: string | null;
    contactWhatsapp: string | null;
  } | null>(null);
  const [showUnlockedContacts, setShowUnlockedContacts] = useState(false);
  const [unlockedContactsVisible, setUnlockedContactsVisible] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  /** null пока не проверено — кнопка «В Telegram» не блокируется, чтобы не мигать disabled на загрузке. */
  const [telegramAvailable, setTelegramAvailable] = useState<boolean | null>(null);

  /* Свайп-карусель фото на мобильной версии: бесшовный цикл через клоны крайних
   * слайдов ([last, ...photos, first]), позиция трека — всегда active+1. */
  const mobileTrackRef = useRef<HTMLDivElement>(null);
  const swipeRef = useRef<{ startX: number | null; dx: number }>({ startX: null, dx: 0 });
  /** Подавляет click-лайтбокс после свайпа, чтобы жест не открывал лайтбокс. */
  const suppressPhotoClickRef = useRef(false);
  /** Мгновенный переход с клона на настоящий слайд после wrap-анимации. */
  const wrapResetRef = useRef<'first' | 'last' | null>(null);
  const wrapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (massage.enabled || !profile?.id) return;
    let cancelled = false;
    api.getModelTelegramAvailability(profile.id)
      .then(({ available }) => { if (!cancelled) setTelegramAvailable(available); })
      .catch(() => { if (!cancelled) setTelegramAvailable(true); });
    return () => { cancelled = true; };
  }, [massage.enabled, profile?.id]);

  /** Просмотр анкеты для статистики модели — дедуп по IP+дню на бэкенде, best-effort. */
  useEffect(() => {
    if (massage.enabled || !profile?.id) return;
    api.recordModelView(profile.id);
  }, [massage.enabled, profile?.id]);

  const openLightbox = useCallback((i: number) => {
    setLightboxIndex(i);
    setLightboxOpen(true);
  }, []);

  /** Назад в каталог: back() вместо push() сохраняет уже отрисованный список каталога
   *  (порядок карточек, позицию скролла) вместо ремонта страницы с новым запросом.
   *  Фоллбек на push — для прямых заходов на анкету (шаринг/поиск), когда истории нет. */
  const closeProfileView = useCallback(() => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push('/models');
    }
  }, [router]);

  /** «Написать» — списаться с моделью до оплаты/брони. Без аккаунта — на логин. */
  const handleMessageModel = useCallback(() => {
    if (!profile?.userId) return;
    if (!authUser) {
      router.push('/login');
      return;
    }
    ymGoal('platform_message_click', { modelId: profile.id });
    api.recordModelContactEvent(profile.id, 'platform');
    const base =
      authUser.role === 'model' ? '/model/messages' :
      authUser.role === 'client' ? '/cabinet/messages' :
      '/dashboard/messages';
    router.push(`${base}?with=${profile.userId}`);
  }, [authUser, profile, router]);

  const handleOpenBooking = useCallback(() => {
    if (!authUser) {
      router.push(`/login?redirect=${encodeURIComponent(`/models/${slug}`)}`);
      return;
    }
    setShowBookingModal(true);
    requestAnimationFrame(() => setBookingModalVisible(true));
  }, [authUser, router, slug]);

  const closeBookingModal = useCallback(() => {
    setBookingModalVisible(false);
    setTimeout(() => setShowBookingModal(false), 300);
  }, []);

  const openContactChoice = useCallback(() => {
    if (profile?.id) api.recordModelContactEvent(profile.id, 'click');
    setShowContactChoice(true);
    requestAnimationFrame(() => setContactChoiceVisible(true));
  }, [profile?.id]);

  const closeContactChoice = useCallback(() => {
    setContactChoiceVisible(false);
    setTimeout(() => setShowContactChoice(false), 300);
  }, []);

  const openUnlockedContacts = useCallback(() => {
    setShowUnlockedContacts(true);
    requestAnimationFrame(() => setUnlockedContactsVisible(true));
  }, []);

  const closeUnlockedContacts = useCallback(() => {
    setUnlockedContactsVisible(false);
    setTimeout(() => setShowUnlockedContacts(false), 300);
  }, []);

  // Контакты уже оплатившего клиента — доступны, только если найдётся подходящая бронь
  // (см. ModelsService.getContactsForUser — provider-agnostic, отрабатывает и для TON, и для T-Bank).
  // 403 для всех остальных — тихо игнорируем, кнопка просто не появляется.
  useEffect(() => {
    if (authUser?.role !== 'client' || !slug) {
      setUnlockedContacts(null);
      return;
    }
    let cancelled = false;
    api
      .getModelContacts(slug)
      .then((c) => { if (!cancelled) setUnlockedContacts(c); })
      .catch(() => { if (!cancelled) setUnlockedContacts(null); });
    return () => { cancelled = true; };
  }, [authUser?.role, slug]);

  /** «В Telegram» из модалки выбора — одноразовый deep-link на бота (relay-чат). Требует авторизации. */
  const handleTelegramContact = useCallback(async () => {
    if (!profile?.id || telegramAvailable === false) return;
    closeContactChoice();
    if (!authUser) {
      router.push(`/login?redirect=${encodeURIComponent(`/models/${slug}`)}`);
      return;
    }
    try {
      const { deepLink } = await api.getModelTelegramContactToken(profile.id);
      if (deepLink) {
        ymGoal('telegram_contact_click', { modelId: profile.id });
        api.recordModelContactEvent(profile.id, 'telegram');
        openTelegramLink(deepLink);
      }
    } catch {
      // тихо игнорируем — платформенный чат остаётся доступным вариантом
    }
  }, [profile, closeContactChoice, authUser, router, slug, telegramAvailable]);

  const loadProfile = useCallback(async () => {
    try {
      const response = await fetch(apiUrl(`/models/${slug}`));
      if (!response.ok) {
        throw new Error(response.status === 404 ? 'Модель не найдена' : 'Ошибка загрузки');
      }
      const data = await response.json();
      if (!data) throw new Error('Модель не найдена');
      if (typeof data.mainPhotoUrl === 'string' && data.mainPhotoUrl) {
        data.mainPhotoUrl = publicMediaUrl(data.mainPhotoUrl);
      }

      try {
        const mediaRes = await fetch(apiUrl(`/media/model/${data.id}`));
        if (mediaRes.ok) {
          const mediaFiles = await mediaRes.json();
          const visiblePhotos = mediaFiles
            .filter((m: any) => m.cdnUrl)
            .map((m: any) => ({
              id: m.id,
              url: publicMediaUrl(m.cdnUrl),
              isVisible: m.isPublicVisible,
              albumCategory: m.albumCategory,
              sortOrder: m.sortOrder,
              fileType: m.fileType,
            }));
          if (visiblePhotos.length > 0) {
            data.photos = visiblePhotos;
          }
        }
      } catch {
        // media fetch is non-critical, fall back to demo photos
      }

      setProfile(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    if (massage.enabled || initialProfile) return;
    loadProfile();
  }, [massage.enabled, initialProfile, loadProfile]);

  // Esc закрывает анкету и возвращает в каталог — но только если не открыт лайтбокс
  // фото или одна из модалок поверх анкеты (сначала Esc должен закрыть именно их).
  useEffect(() => {
    const anyOverlayOpen = lightboxOpen || showContactChoice || showBookingModal || showUnlockedContacts || videoLightboxUrl;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (anyOverlayOpen) {
          if (showContactChoice) closeContactChoice();
          else if (showUnlockedContacts) closeUnlockedContacts();
          else if (videoLightboxUrl) setVideoLightboxUrl(null);
          return;
        }
        closeProfileView();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [lightboxOpen, showContactChoice, showBookingModal, showUnlockedContacts, videoLightboxUrl, closeProfileView, closeContactChoice, closeUnlockedContacts]);


  const reviewsRequest = useRef(0);
  /** Гостям только одобренные; сотрудникам — ещё свои ожидающие агентские отзывы. */
  const reloadReviews = useCallback(async () => {
    if (!profile?.id) return;
    const request = ++reviewsRequest.current;
    try {
      const data = await loadProfileReviewCatalog(profile.id, viewerRole, agencyReviewsApi);
      if (request === reviewsRequest.current) setReviewPayload(data);
    } catch {
      if (request === reviewsRequest.current) setReviewPayload(null);
    }
  }, [profile?.id, viewerRole]);

  useEffect(() => {
    reloadReviews();
  }, [reloadReviews]);

  const showReviewsUi = reviewPayload !== null;
  const listReviews = reviewPayload?.reviews ?? [];

  useEffect(() => {
    try {
      const raw = localStorage.getItem('accessToken');
      if (!raw) {
        setViewerRole(null);
        return;
      }
      const token = raw.replace(/^"|"$/g, '');
      const payload = JSON.parse(atob(token.split('.')[1])) as { role?: string };
      setViewerRole(payload.role ?? null);
    } catch {
      setViewerRole(null);
    }
  }, []);

  const staffReviewer = viewerRole !== null && AGENCY_REVIEW_ROLES.has(viewerRole)
    && reviewPayload?.canManageAgencyReviews === true;

  const handleDeleteReview = useCallback(
    async (review: ApiReview) => {
      if (!window.confirm('Удалить отзыв?')) return;
      try {
        await agencyReviewsApi.deleteReview(review.id);
        if (editingReview?.id === review.id) setEditingReview(null);
        await reloadReviews();
      } catch (e: unknown) {
        window.alert(e instanceof Error ? e.message : 'Не удалось удалить отзыв');
      }
    },
    [editingReview?.id, reloadReviews],
  );

  const reviewActions = staffReviewer
    ? {
        onEdit: (r: ApiReview) => setEditingReview(r),
        onDelete: viewerRole === 'admin' ? handleDeleteReview : undefined,
      }
    : undefined;

  const handleReviewSaved = useCallback(() => {
    setEditingReview(null);
    void reloadReviews();
  }, [reloadReviews]);

  const heroTy = resolveHeroSliderTypography(profile?.heroSliderTypography ?? null);

  /** Модель, просматривающая свою собственную анкету, не должна видеть "Связаться"/"Забронировать". */
  const isOwnProfile = authUser?.role === 'model' && !!profile?.userId && authUser.id === profile.userId;

  if (massage.enabled) {
    if (masterLoading) {
      return (
        <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
          <Header variant="page" segment={{ crumbs: [{ label: 'Загрузка…' }] }} />
          <div className="flex flex-1 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#d4af37]/30 border-t-[#d4af37]" />
          </div>
        </div>
      );
    }
    if (masterError || !master) {
      return (
        <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
          <Header variant="page" segment={{ crumbs: [{ href: '/models', label: 'Мастера' }] }} />
          <div className="flex flex-1 flex-col items-center justify-center gap-4">
            <div className="font-display text-lg text-white/60">{masterError || 'Мастер не найден'}</div>
            <Link href="/models" className="btn-secondary">Вернуться к мастерам</Link>
          </div>
        </div>
      );
    }
    const masterImage = publicMediaUrl(master.mainPhotoUrl);
    const masterStatus =
      master.availabilityStatus === 'busy'
        ? 'Занят'
        : master.availabilityStatus === 'unavailable'
          ? 'Недоступен'
          : 'Свободен';
    return (
      <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
        <Header
          variant="page"
          segment={{ crumbs: [{ href: '/models', label: 'Мастера' }, { label: master.displayName }] }}
        />
        <div className="mx-auto w-full max-w-[1000px] px-6 py-10">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
            <div
              className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-black"
            >
              {masterImage ? (
                <Image
                  src={masterImage}
                  alt={master.displayName}
                  fill
                  unoptimized={isProxyUrl(masterImage)}
                  onError={(e) => { e.currentTarget.style.opacity = '0'; }}
                  className="object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-6xl opacity-20">👤</div>
              )}
              {master.isPopular ? <div className="badge badge-gold absolute right-4 top-4">Популярный мастер</div> : null}
            </div>

            <div className="flex flex-col">
              <h1 className="font-display text-3xl font-extrabold text-white">{master.displayName}</h1>
              <span className="mt-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 font-body text-xs text-white/70">
                {masterStatus}
              </span>
              {master.priceFrom ? (
                <p className="mt-4 font-display text-xl font-bold text-gradient-gold">
                  от {Math.round(Number(master.priceFrom)).toLocaleString('ru-RU')} ₽
                </p>
              ) : null}
              {master.description ? (
                <p className="mt-4 font-body text-sm leading-relaxed text-white/60 whitespace-pre-line">
                  {master.description}
                </p>
              ) : null}

              {programs.length > 0 ? (
                <div className="mt-6 border-t border-white/[0.06] pt-5">
                  <h2 className="mb-3 font-display text-xs font-bold uppercase tracking-[0.12em] text-white/45">
                    Программы
                  </h2>
                  <ul className="flex flex-col gap-2.5">
                    {programs.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="font-body text-sm font-medium text-white">{p.name}</p>
                          {p.description ? (
                            <p className="mt-0.5 font-body text-xs text-white/35">{p.description}</p>
                          ) : null}
                        </div>
                        <span className="shrink-0 font-display text-sm font-bold text-[#d4af37]">
                          {Math.round(Number(p.price)).toLocaleString('ru-RU')} ₽
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => setShowMasterBooking(true)}
                disabled={master.availabilityStatus === 'unavailable'}
                className="btn-primary mt-6 !py-3 !text-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="site-header-cta-enter__label !text-sm">Забронировать</span>
              </button>
            </div>
          </div>
        </div>

        {showMasterBooking ? (
          <GuestBookingModal
            modelId={master.id}
            modelName={master.displayName}
            variant="massage"
            onClose={() => setShowMasterBooking(false)}
          />
        ) : null}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
        <Header
          variant="page"
          segment={{ crumbs: [{ label: 'Загрузка…' }] }}
        />
        <div className="flex flex-1 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#d4af37]/30 border-t-[#d4af37]" />
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
        <Header variant="page" segment={{ crumbs: [{ href: '/models', label: 'Модели' }] }} />
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <div className="font-display text-lg text-white/60">{error || 'Модель не найдена'}</div>
          <Link href="/models" className="btn-secondary">
            Вернуться к моделям
          </Link>
        </div>
      </div>
    );
  }

  const allPhotos = buildAllPhotos(profile);
  const allVideos = buildAllVideos(profile);
  const modelPrograms = profile.programs ?? [];
  const pa = profile.physicalAttributes;

  const showProgramsUi = modelPrograms.length > 0;

  const attrs = [
    pa?.age && { label: 'Возраст', value: `${pa.age}` },
    pa?.height && { label: 'Рост', value: `${pa.height} см` },
    pa?.weight && { label: 'Вес', value: `${pa.weight} кг` },
    pa?.bustSize && { label: 'Грудь', value: `${pa.bustSize}` },
    pa?.bustType && { label: 'Тип', value: BUST_TYPE_RU[pa.bustType] || pa.bustType },
    pa?.bodyType && { label: 'Тело', value: BODY_TYPE_RU[pa.bodyType] || pa.bodyType },
    pa?.temperament && { label: 'Темп.', value: TEMPERAMENT_RU[pa.temperament] || pa.temperament },
  ].filter(Boolean) as { label: string; value: string }[];

  /* touch-action: pan-y — вертикальный скролл страницы остаётся нативным,
   * горизонтальный жест мы забираем себе для перелистывания фото. */
  const finishWrapReset = () => {
    const pending = wrapResetRef.current;
    if (!pending) return;
    wrapResetRef.current = null;
    if (wrapTimerRef.current) {
      clearTimeout(wrapTimerRef.current);
      wrapTimerRef.current = null;
    }
    const track = mobileTrackRef.current;
    const n = allPhotos.length;
    if (track) {
      track.style.transition = 'none';
      track.style.transform = `translateX(${pending === 'first' ? -100 : -n * 100}%)`;
    }
    setActivePhoto(pending === 'first' ? 0 : n - 1);
    requestAnimationFrame(() => {
      const t = mobileTrackRef.current;
      if (t) t.style.transition = 'transform 200ms ease-out';
    });
  };

  const scheduleWrapFallback = () => {
    if (wrapTimerRef.current) clearTimeout(wrapTimerRef.current);
    wrapTimerRef.current = setTimeout(finishWrapReset, 260);
  };

  /** Шаг по кругу в заданном направлении; wrap определяется направлением жеста,
   * а не совпадением индексов (иначе при n=2 влево/вправо путаются). */
  const stepPhoto = (dir: 1 | -1) => {
    const n = allPhotos.length;
    const track = mobileTrackRef.current;
    if (n <= 1) return;
    if (track) track.style.transition = 'transform 200ms ease-out';
    if (dir === 1 && activePhoto === n - 1) {
      wrapResetRef.current = 'first';
      if (track) track.style.transform = `translateX(${-(n + 1) * 100}%)`;
      scheduleWrapFallback();
      return;
    }
    if (dir === -1 && activePhoto === 0) {
      wrapResetRef.current = 'last';
      if (track) track.style.transform = 'translateX(0%)';
      scheduleWrapFallback();
      return;
    }
    setActivePhoto((activePhoto + dir + n) % n);
  };

  /** Прыжок на конкретный слайд (превью-полоска): граничные соседние пары
   * идут через wrap-анимацию, остальное — прямой проезд. */
  const goToIndex = (i: number) => {
    const n = allPhotos.length;
    const track = mobileTrackRef.current;
    if (n <= 1 || i === activePhoto) return;
    const isNeighbor = Math.abs(i - activePhoto) === 1;
    if (track) track.style.transition = 'transform 200ms ease-out';
    if (isNeighbor && activePhoto === n - 1 && i === 0) {
      wrapResetRef.current = 'first';
      if (track) track.style.transform = `translateX(${-(n + 1) * 100}%)`;
      scheduleWrapFallback();
      return;
    }
    if (isNeighbor && activePhoto === 0 && i === n - 1) {
      wrapResetRef.current = 'last';
      if (track) track.style.transform = 'translateX(0%)';
      scheduleWrapFallback();
      return;
    }
    setActivePhoto(i);
  };

  const onHeroTouchStart = (e: React.TouchEvent) => {
    if (wrapResetRef.current) finishWrapReset(); // новый жест во время wrap-анимации
    if (allPhotos.length <= 1) return;
    swipeRef.current.startX = e.touches[0].clientX;
    swipeRef.current.dx = 0;
    const track = mobileTrackRef.current;
    if (track) track.style.transition = 'none';
  };

  const onHeroTouchMove = (e: React.TouchEvent) => {
    const { startX } = swipeRef.current;
    if (startX == null) return;
    const dx = e.touches[0].clientX - startX;
    swipeRef.current.dx = dx;
    const track = mobileTrackRef.current;
    if (track) track.style.transform = `translateX(calc(${-(activePhoto + 1) * 100}% + ${dx}px))`;
  };

  const onHeroTouchEnd = () => {
    const { startX, dx } = swipeRef.current;
    swipeRef.current.startX = null;
    if (startX == null) return;
    const n = allPhotos.length;
    const track = mobileTrackRef.current;
    if (track) track.style.transition = 'transform 200ms ease-out';
    if (n <= 1) {
      if (track) track.style.transform = `translateX(${-(activePhoto + 1) * 100}%)`;
      return;
    }
    if (Math.abs(dx) > 10) {
      suppressPhotoClickRef.current = true;
      setTimeout(() => { suppressPhotoClickRef.current = false; }, 350);
    }
    if (dx <= -60) stepPhoto(1);
    else if (dx >= 60) stepPhoto(-1);
    else if (track) track.style.transform = `translateX(${-(activePhoto + 1) * 100}%)`;
  };

  return (
    <div className="flex min-h-[100dvh] flex-col overflow-x-hidden bg-[#0a0a0a] pt-[var(--site-header-height)] lg:h-screen lg:overflow-hidden">
      <Header
        variant="page"
        segment={{
          crumbs: [{ href: '/models', label: 'Модели' }, { label: profile.displayName }],
        }}
        afterLoginCta={
          isAdmin ? (
            <Link
              href={`/dashboard/models/${profile.id}/edit`}
              className="whitespace-nowrap font-body text-[11px] font-semibold uppercase tracking-[0.12em] text-[#d4af37]/90 transition-colors hover:text-[#d4af37] focus:outline-none focus-visible:text-[#d4af37]"
            >
              Редактировать
            </Link>
          ) : null
        }
      />

      {/* ===== DESKTOP ===== */}
      <div className="flex-1 hidden lg:flex min-h-0">
        {/* Левая половина: большое фото + превью-полоска под ним (как на мобиле) */}
        <div className="flex w-1/2 min-h-0 flex-col bg-black">
          <PanPhotoViewer
            photos={allPhotos}
            activePhoto={activePhoto}
            setActivePhoto={setActivePhoto}
            onOpenLightbox={openLightbox}
          />
          {allPhotos.length > 0 || allVideos.length > 0 ? (
            <div className="flex-shrink-0 border-t border-white/[0.06] bg-[#0a0a0a]">
              <div className="flex gap-1 overflow-x-auto p-2 scrollbar-hide">
                {allPhotos.map((photo, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setActivePhoto(i)}
                    className={`relative h-20 w-16 flex-shrink-0 overflow-hidden rounded-lg transition-all duration-200 ${
                      activePhoto === i ? 'opacity-100 ring-2 ring-[#d4af37]' : 'opacity-50 hover:opacity-100'
                    }`}
                  >
                    <Image
                      src={photo.thumb}
                      alt={`${profile.displayName} ${i + 1}`}
                      fill
                      unoptimized={isProxyUrl(photo.thumb)}
                      onError={(e) => { e.currentTarget.style.opacity = '0'; }}
                      className="object-cover"
                    />
                  </button>
                ))}
                {allVideos.map((video) => (
                  <button
                    key={video.id}
                    type="button"
                    onClick={() => setVideoLightboxUrl(video.url)}
                    className="group relative h-20 w-16 flex-shrink-0 overflow-hidden rounded-lg opacity-80 transition-opacity duration-200 hover:opacity-100"
                  >
                    <video
                      src={video.url}
                      muted
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/10">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-[#d4af37]">
                        <Play className="h-3 w-3 fill-current" strokeWidth={0} />
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Правая колонка — единый скролл, блоки идут друг за другом (как на мобиле) */}
        <div className="flex w-1/2 min-h-0 flex-col bg-black">
          {/* pb-[90px] — отступ под плавающую кнопку «Чат с оператором» на десктопе */}
          <div className="profile-mock-gold-scroll min-h-0 flex-1 overflow-y-auto pb-[90px]">
            {/* Имя, статус, параметры */}
            <div className="border-b border-white/[0.06] bg-[#0a0a0a] px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h1 className="min-w-0 truncate font-display text-2xl font-bold text-white">
                      {profile.displayName}
                    </h1>
                    <ModelFavoriteButton
                      slug={profile.slug}
                      displayName={profile.displayName}
                      modelId={profile.id}
                      className="shrink-0"
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {profile.availabilityStatus && AVAILABILITY_BADGE[profile.availabilityStatus] && (
                      <span className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 font-body text-xs font-medium ${AVAILABILITY_BADGE[profile.availabilityStatus].cls}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${AVAILABILITY_BADGE[profile.availabilityStatus].dot}`} />
                        {profile.availabilityStatus === 'offline' && profile.nextAvailableAt
                          ? `Свободна с ${formatNextAvailable(profile.nextAvailableAt)}`
                          : AVAILABILITY_BADGE[profile.availabilityStatus].label}
                      </span>
                    )}
                    <ModelTrustBadges profile={profile} />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeProfileView}
                  aria-label="Закрыть анкету"
                  title="Закрыть (Esc)"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.04] text-white/70 transition-colors hover:border-[#d4af37]/45 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/45"
                >
                  <X className="h-4 w-4" strokeWidth={2} aria-hidden />
                </button>
              </div>
              {attrs.length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-1.5">
                  {attrs.map(({ label, value }) => (
                    <div key={label} className="rounded-lg border border-white/[0.06] bg-white/[0.03] px-2.5 py-2">
                      <div className="font-body text-[10px] uppercase tracking-wide text-white/30">{label}</div>
                      <div className="mt-0.5 truncate font-body text-sm font-medium text-white/90">{value}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Тарифы + действия */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] bg-[#0a0a0a] px-5 py-3">
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
                {profile.rateHourly ? (
                  <div className="flex w-full max-w-[16rem] items-baseline justify-between gap-2">
                    <span className="shrink-0 font-body text-[10px] uppercase tracking-wide text-white/30">Час</span>
                    <span className="min-w-0 truncate text-right font-display text-sm font-bold tabular-nums text-[#d4af37]">
                      {formatPrice(profile.rateHourly)} ₽
                    </span>
                  </div>
                ) : null}
                {profile.rateOvernight ? (
                  <div className="flex w-full max-w-[16rem] items-baseline justify-between gap-2">
                    <span className="shrink-0 font-body text-[10px] uppercase tracking-wide text-white/30">Ночь</span>
                    <span className="min-w-0 truncate text-right font-display text-sm font-bold tabular-nums text-[#d4af37]">
                      {formatPrice(profile.rateOvernight)} ₽
                    </span>
                  </div>
                ) : null}
                {!profile.rateHourly && !profile.rateOvernight ? (
                  <span className="font-body text-xs text-white/25">Тарифы уточняйте</span>
                ) : null}
              </div>
              {!isOwnProfile && (
                <div className="flex shrink-0 items-center gap-2">
                  {unlockedContacts && (
                    <button
                      type="button"
                      onClick={openUnlockedContacts}
                      className="btn-secondary !px-4 !py-2.5 !text-sm !border-[#d4af37]/40 !text-[#d4af37]"
                    >
                      Контакты
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openContactChoice}
                    className="btn-secondary !px-4 !py-2.5 !text-sm"
                  >
                    Связаться
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenBooking}
                    disabled={profile.availabilityStatus === 'busy'}
                    title={profile.availabilityStatus === 'busy' ? 'Сейчас недоступна для бронирования' : undefined}
                    className="btn-primary !px-5 !py-2.5 !text-sm disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span className="site-header-cta-enter__label !text-sm">Забронировать</span>
                  </button>
                </div>
              )}
            </div>

            {/* О себе */}
            {profile.biography && (
              <div className="border-t border-white/[0.06] bg-[#0c0c0c] px-5 py-4">
                <h3 className="font-display mb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">
                  О себе
                </h3>
                <p className="font-body whitespace-pre-line text-sm text-white/70">{profile.biography}</p>
              </div>
            )}

            {/* Программы и услуги */}
            {showProgramsUi ? (
              <section
                id="model-programs"
                aria-label="Программы и услуги"
                className="border-t border-white/[0.06] bg-[#0c0c0c] px-5 py-4"
              >
                <h3 className="mb-3 font-display text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">
                  Программы
                </h3>
                <ModelProgramsList programs={modelPrograms} variant="sidebar" />
              </section>
            ) : null}

            {/* Отзывы */}
            {showReviewsUi ? (
              <div id="model-reviews" className="border-t border-white/[0.06] bg-[#0c0c0c] px-5 py-4">
                <h3 className="font-display mb-3 text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">
                  Отзывы
                </h3>
                {reviewPayload ? (
                  <ReviewsSummaryOnly averageRating={reviewPayload.averageRating} totalReviews={reviewPayload.totalReviews} />
                ) : null}
                <PublicReviewsSection
                  reviews={listReviews}
                  showTitle={false}
                  actions={reviewActions}
                  staffComposer={
                    staffReviewer ? (
                      <StaffReviewComposer
                        key={editingReview?.id ?? 'new'}
                        modelId={profile.id}
                        viewerRole={viewerRole}
                        editing={editingReview}
                        onSaved={handleReviewSaved}
                        onCancelEdit={() => setEditingReview(null)}
                        variant="sidebar"
                      />
                    ) : null
                  }
                />
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* ===== MOBILE ===== */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:hidden">
        <div
          className="relative min-h-[min(52dvh,480px)] w-full flex-1 bg-black lg:min-h-0"
          style={{ touchAction: 'pan-y' }}
          onTouchStart={onHeroTouchStart}
          onTouchMove={onHeroTouchMove}
          onTouchEnd={onHeroTouchEnd}
        >
          {allPhotos.length > 0 && (
            <div
              ref={mobileTrackRef}
              className="absolute inset-0 flex will-change-transform"
              style={{ transform: `translateX(${-(activePhoto + 1) * 100}%)` }}
              onTransitionEnd={(e) => {
                if (e.target === e.currentTarget && e.propertyName === 'transform') finishWrapReset();
              }}
            >
              {[allPhotos[allPhotos.length - 1], ...allPhotos, allPhotos[0]].map((photo, i, arr) => {
                const n = allPhotos.length;
                const origIndex = i === 0 ? n - 1 : i === arr.length - 1 ? 0 : i - 1;
                return (
                  <div key={`${photo.full}-${i}`} className="relative h-full w-full flex-shrink-0 overflow-hidden">
                    {/* Блюр-подложка из самого фото — вместо пустых полос при contain */}
                    <div
                      aria-hidden
                      className="absolute inset-0 scale-125 bg-cover bg-center opacity-60 blur-2xl"
                      style={{ backgroundImage: `url('${photo.thumb}')` }}
                    />
                    <Image
                      src={photo.full}
                      alt=""
                      fill
                      unoptimized={isProxyUrl(photo.full)}
                      onError={(e) => { e.currentTarget.style.opacity = '0'; }}
                      className="relative h-full w-full object-contain cursor-zoom-in"
                      onClick={() => { if (!suppressPhotoClickRef.current) openLightbox(origIndex); }}
                      priority={origIndex === activePhoto}
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="absolute right-3 top-3 z-[7] flex items-center gap-2">
            {allPhotos.length > 0 && (
              <div
                className="pointer-events-none font-body text-xs tabular-nums text-white/85 bg-black/55 px-2.5 py-1 rounded-full backdrop-blur-sm"
                aria-hidden
              >
                {activePhoto + 1}/{allPhotos.length}
              </div>
            )}
            <button
              type="button"
              onClick={closeProfileView}
              aria-label="Закрыть анкету"
              title="Закрыть (Esc)"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.12] bg-black/55 text-white/85 backdrop-blur-sm transition-colors hover:border-[#d4af37]/45 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/45"
            >
              <X className="h-4 w-4" strokeWidth={2} aria-hidden />
            </button>
          </div>

          {isAdmin ? (
            <Link
              href={`/dashboard/models/${profile.id}/edit`}
              className="absolute left-3 top-3 z-[7] inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.12] bg-black/55 text-[#d4af37] backdrop-blur-sm transition-colors hover:border-[#d4af37]/45 hover:bg-black/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af37]/45"
              aria-label={`Редактировать профиль ${profile.displayName}`}
            >
              <Pencil className="h-4 w-4" strokeWidth={2} aria-hidden />
            </Link>
          ) : null}
          {allPhotos.length > 1 ? (
            <>
              <button
                type="button"
                onClick={() => stepPhoto(-1)}
                className="absolute left-2 top-1/2 z-[6] flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-lg text-white/90 backdrop-blur-sm transition-colors hover:bg-black/75"
                aria-label="Предыдущее фото"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => stepPhoto(1)}
                className="absolute right-2 top-1/2 z-[6] flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-lg text-white/90 backdrop-blur-sm transition-colors hover:bg-black/75"
                aria-label="Следующее фото"
              >
                ›
              </button>
            </>
          ) : null}

          <div
            className="pointer-events-auto absolute bottom-0 left-0 right-0 z-10 bg-gradient-to-t from-black/80 to-transparent p-4 pt-12"
            style={{ fontFamily: heroTy.fontFamily }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <h2
                  className="min-w-0 flex-1 truncate text-xl font-bold drop-shadow-sm"
                  style={{ color: heroTy.textColor }}
                >
                  {profile.displayName}
                </h2>
                <ModelFavoriteButton
                  slug={profile.slug}
                  displayName={profile.displayName}
                  modelId={profile.id}
                  className="shrink-0"
                />
              </div>
              <ModelTrustBadges profile={profile} />
            </div>
            {attrs.length > 0 && (
              <div
                className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-body text-xs"
                style={{ color: heroTy.metaColor }}
              >
                {attrs.slice(0, 3).map(({ label, value }) => (
                  <span key={label}>
                    {label}: <span className="opacity-90">{value}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex-shrink-0 bg-[#0a0a0a] border-t border-white/[0.06]">
          <div className="flex overflow-x-auto gap-1 p-2 scrollbar-hide">
            {allPhotos.map((photo, i) => (
              <button
                key={i}
                onClick={() => goToIndex(i)}
                className={`relative flex-shrink-0 w-16 h-20 rounded-lg overflow-hidden transition-all duration-200 ${
                  activePhoto === i ? 'ring-2 ring-[#d4af37] opacity-100' : 'opacity-50'
                }`}
              >
                <Image
                  src={photo.thumb}
                  alt={`${i + 1}`}
                  fill
                  unoptimized={isProxyUrl(photo.thumb)}
                  onError={(e) => { e.currentTarget.style.opacity = '0'; }}
                  className="object-cover"
                />
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] bg-[#0a0a0a] px-4 py-3 max-[525px]:flex-col">
          <div className="min-w-0 flex flex-1 flex-col justify-center gap-1 max-[525px]:w-full max-[525px]:justify-between">
            {profile.rateHourly ? (
              <div className="flex w-full max-w-[14rem] items-baseline justify-between gap-2 sm:max-w-none max-[525px]:max-w-full">
                <span className="shrink-0 font-body text-[10px] uppercase tracking-wide text-white/30">Час</span>
                <span className="min-w-0 truncate text-right font-display text-sm font-bold tabular-nums text-[#d4af37]">
                  {formatPrice(profile.rateHourly)} ₽
                </span>
              </div>
            ) : null}
            {profile.rateOvernight ? (
              <div className="flex w-full max-w-[14rem] items-baseline justify-between gap-2 sm:max-w-none max-[525px]:max-w-full">
                <span className="shrink-0 font-body text-[10px] uppercase tracking-wide text-white/30">Ночь</span>
                <span className="min-w-0 truncate text-right font-display text-sm font-bold tabular-nums text-[#d4af37]">
                  {formatPrice(profile.rateOvernight)} ₽
                </span>
              </div>
            ) : null}
            {!profile.rateHourly && !profile.rateOvernight ? (
              <span className="font-body text-xs text-white/25">Тарифы уточняйте</span>
            ) : null}
          </div>
          {!isOwnProfile && (
            <div className="flex shrink-0 items-center gap-2 self-center max-[525px]:w-full justify-between">
              {unlockedContacts && (
                <button
                  type="button"
                  onClick={openUnlockedContacts}
                  className="btn-secondary !px-4 !py-2.5 !text-sm !border-[#d4af37]/40 !text-[#d4af37]"
                >
                  Контакты
                </button>
              )}
              <button
                type="button"
                onClick={openContactChoice}
                className="btn-secondary !px-4 !py-2.5 !text-sm"
              >
                Связаться
              </button>
              <button
                type="button"
                onClick={handleOpenBooking}
                disabled={profile.availabilityStatus === 'busy'}
                title={profile.availabilityStatus === 'busy' ? 'Сейчас недоступна для бронирования' : undefined}
                className="btn-primary !px-5 !py-2.5 !text-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="site-header-cta-enter__label !text-sm">Забронировать</span>
              </button>
            </div>
          )}
        </div>

        {profile.biography && (
          <div className="flex-shrink-0 border-t border-white/[0.06] bg-[#0c0c0c] px-4 py-4">
            <h3 className="font-display mb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">
              О себе
            </h3>
            <p className="font-body whitespace-pre-line text-sm text-white/70">{profile.biography}</p>
          </div>
        )}

        {modelPrograms.length > 0 ? (
          <section
            id="model-programs"
            aria-label="Программы и услуги"
            className="flex-shrink-0 border-t border-white/[0.06] bg-[#0c0c0c] px-4 py-5 lg:hidden"
          >
            <h3 className="mb-3 font-display text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">
              Программы
            </h3>
            <ModelProgramsList programs={modelPrograms} variant="mobile" />
          </section>
        ) : null}

        {showReviewsUi ? (
          <div
            id="model-reviews"
            className="flex-shrink-0 border-t border-white/[0.06] bg-[#0c0c0c] px-4 py-5 lg:hidden"
          >
            <h3 className="font-display mb-3 text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">
              Отзывы
            </h3>
            {reviewPayload ? (
              <ReviewsSummaryOnly averageRating={reviewPayload.averageRating} totalReviews={reviewPayload.totalReviews} />
            ) : null}
            <PublicReviewsSection
              reviews={listReviews}
              className=""
              showTitle={false}
              actions={reviewActions}
              staffComposer={
                staffReviewer ? (
                  <StaffReviewComposer
                    key={editingReview?.id ?? 'new'}
                    modelId={profile.id}
                    viewerRole={viewerRole}
                    editing={editingReview}
                    onSaved={handleReviewSaved}
                    onCancelEdit={() => setEditingReview(null)}
                    variant="mobile"
                  />
                ) : null
              }
            />
          </div>
        ) : null}

        {/* Отступ под плавающую кнопку «Чат с оператором», чтобы она не перекрывала контент внизу */}
        <div className="h-[76px] flex-shrink-0" aria-hidden="true" />
      </div>

      {showContactChoice && (
        <>
          <div
            className={`fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm transition-opacity duration-300 ${contactChoiceVisible ? 'opacity-100' : 'opacity-0'}`}
            onClick={closeContactChoice}
          />

          {/* Mobile: bottom sheet */}
          <div
            className={`fixed inset-x-0 bottom-0 z-[101] sm:hidden transition-transform duration-300 ease-out ${contactChoiceVisible ? 'translate-y-0' : 'translate-y-full'}`}
          >
            <div className="rounded-t-[1.5rem] border-t border-white/[0.08] bg-[#141414] px-6 pt-3 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-2xl">
              <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-white/15" />
              <ContactChoiceContent onTelegram={handleTelegramContact} onPlatform={() => { closeContactChoice(); handleMessageModel(); }} telegramDisabled={telegramAvailable === false} />
            </div>
          </div>

          {/* Desktop: centered */}
          <div
            className="fixed inset-0 z-[101] hidden items-center justify-center p-4 sm:flex"
            onClick={closeContactChoice}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#141414] p-7 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <ContactChoiceContent onTelegram={handleTelegramContact} onPlatform={() => { closeContactChoice(); handleMessageModel(); }} telegramDisabled={telegramAvailable === false} />
            </div>
          </div>
        </>
      )}

      {showUnlockedContacts && unlockedContacts && (
        <>
          <div
            className={`fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm transition-opacity duration-300 ${unlockedContactsVisible ? 'opacity-100' : 'opacity-0'}`}
            onClick={closeUnlockedContacts}
          />

          {/* Mobile: bottom sheet */}
          <div
            className={`fixed inset-x-0 bottom-0 z-[101] sm:hidden transition-transform duration-300 ease-out ${unlockedContactsVisible ? 'translate-y-0' : 'translate-y-full'}`}
          >
            <div className="rounded-t-[1.5rem] border-t border-white/[0.08] bg-[#141414] px-6 pt-3 pb-[max(1.75rem,env(safe-area-inset-bottom))] shadow-2xl">
              <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-white/15" />
              <UnlockedContactsContent contacts={unlockedContacts} modelName={profile?.displayName ?? 'Модель'} />
            </div>
          </div>

          {/* Desktop: centered */}
          <div
            className="fixed inset-0 z-[101] hidden items-center justify-center p-4 sm:flex"
            onClick={closeUnlockedContacts}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#141414] p-7 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <UnlockedContactsContent contacts={unlockedContacts} modelName={profile?.displayName ?? 'Модель'} />
            </div>
          </div>
        </>
      )}

      {showBookingModal && profile && (
        <BookingTonModal
          modelId={profile.id}
          modelSlug={slug}
          modelName={profile.displayName}
          rateHourly={profile.rateHourly ?? null}
          availabilityStatus={profile.availabilityStatus}
          nextAvailableAt={profile.nextAvailableAt}
          visible={bookingModalVisible}
          onClose={closeBookingModal}
        />
      )}

      {lightboxOpen && (
        <Lightbox
          photos={allPhotos}
          index={lightboxIndex}
          onChange={setLightboxIndex}
          onClose={() => setLightboxOpen(false)}
        />
      )}

      {videoLightboxUrl && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/96 backdrop-blur-sm"
          onClick={() => setVideoLightboxUrl(null)}
        >
          <video
            src={videoLightboxUrl}
            controls
            autoPlay
            playsInline
            className="max-h-[92dvh] max-w-[92vw] object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            onClick={() => setVideoLightboxUrl(null)}
            className="absolute left-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white/70 transition-colors hover:bg-black/80 hover:text-white"
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" strokeWidth={2} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}

function ContactChoiceContent({
  onTelegram,
  onPlatform,
  telegramDisabled,
}: {
  onTelegram: () => void;
  onPlatform: () => void;
  telegramDisabled?: boolean;
}) {
  return (
    <>
      <h3 className="font-display text-xl font-bold text-white">Как связаться?</h3>
      <p className="mt-1.5 font-body text-sm text-white/40">
        Выберите, где удобнее вести переписку с моделью.
      </p>
      <div className="mt-6 flex flex-col gap-3">
        <button
          type="button"
          onClick={onTelegram}
          disabled={telegramDisabled}
          title={telegramDisabled ? 'Модель временно недоступна в Telegram' : undefined}
          className="btn-secondary w-full !justify-center !py-3.5 !text-base disabled:cursor-not-allowed disabled:opacity-40"
        >
          {telegramDisabled ? 'Недоступно в Telegram' : 'Написать в Telegram'}
        </button>
        <button
          type="button"
          onClick={onPlatform}
          className="btn-primary w-full !justify-center !py-3.5 !text-base"
        >
          <span className="site-header-cta-enter__label !text-base">Написать на платформе</span>
        </button>
      </div>
    </>
  );
}

function UnlockedContactsCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt('Скопируйте:', text);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button type="button" onClick={copy} className="shrink-0 text-white/30 transition-colors hover:text-white/70">
      {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

function UnlockedContactsContent({
  contacts,
  modelName,
}: {
  contacts: { contactTelegram: string | null; contactPhone: string | null; contactWhatsapp: string | null };
  modelName: string;
}) {
  const rows: { label: string; value: string }[] = [
    contacts.contactPhone ? { label: 'Телефон', value: contacts.contactPhone } : null,
    contacts.contactTelegram ? { label: 'Telegram', value: contacts.contactTelegram } : null,
    contacts.contactWhatsapp ? { label: 'WhatsApp', value: contacts.contactWhatsapp } : null,
  ].filter((r): r is { label: string; value: string } => r !== null);

  return (
    <>
      <h3 className="font-display text-xl font-bold text-white">Контакты</h3>
      <p className="mt-1.5 font-body text-sm text-white/40">
        Доступны, потому что вы уже оплатили встречу с {modelName}.
      </p>
      <div className="mt-6 flex flex-col gap-2.5">
        {rows.length === 0 ? (
          <p className="font-body text-sm text-white/40">Модель пока не указала контакты.</p>
        ) : (
          rows.map((r) => (
            <div
              key={r.label}
              className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0a0a0a] px-4 py-3"
            >
              <div className="min-w-0">
                <div className="font-body text-[10px] uppercase tracking-wide text-white/35">{r.label}</div>
                <div className="truncate font-body text-sm text-white">{r.value}</div>
              </div>
              <UnlockedContactsCopyButton text={r.value} />
            </div>
          ))
        )}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Desktop viewer: фото целиком (contain) + блюр-подложка            */
/* ------------------------------------------------------------------ */

function PanPhotoViewer({
  photos,
  activePhoto,
  setActivePhoto,
  onOpenLightbox,
}: {
  photos: { thumb: string; full: string }[];
  activePhoto: number;
  setActivePhoto: (i: number | ((p: number) => number)) => void;
  onOpenLightbox: (i: number) => void;
}) {
  const total = photos.length;
  const active = photos[activePhoto];

  return (
    <div
      className="relative min-h-0 flex-1 bg-black overflow-hidden cursor-zoom-in"
      onClick={(e) => {
        if (total === 0) return;
        if ((e.target as HTMLElement).closest('button')) return;
        onOpenLightbox(activePhoto);
      }}
    >
      {active ? (
        <>
          {/* Блюр-подложка из самого фото — вместо пустых полос при contain */}
          <div
            aria-hidden
            className="absolute inset-0 scale-125 bg-cover bg-center opacity-60 blur-2xl"
            style={{ backgroundImage: `url('${active.thumb}')` }}
          />
          <Image unoptimized width={0} height={0} loading="eager"
            key={active.full ?? activePhoto}
            src={active.full}
            alt=""
            onError={(e) => { e.currentTarget.style.opacity = '0'; }}
            className="absolute inset-0 h-full w-full object-contain"
          />
        </>
      ) : null}

      {/* Листать есть что, только если фото больше одного; при total = 0 «% total» давал NaN. */}
      {total > 1 ? (
        <>
          <button
            onClick={() => setActivePhoto((prev: number) => (prev - 1 + total) % total)}
            className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 flex items-center justify-center text-white/60 hover:text-white transition-all z-20"
          >
            ‹
          </button>
          <button
            onClick={() => setActivePhoto((prev: number) => (prev + 1) % total)}
            className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/80 flex items-center justify-center text-white/60 hover:text-white transition-all z-20"
          >
            ›
          </button>
        </>
      ) : null}

      <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
        {total > 0 ? (
          <div className="font-body text-xs text-white/40 bg-black/50 px-3 py-1 rounded-full">
            {activePhoto + 1} / {total}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ReviewsSummaryOnly({ averageRating, totalReviews }: { averageRating: string; totalReviews: number }) {
  return (
    <div className="mb-3 rounded-lg border border-white/[0.08] bg-black/35 px-3 py-3">
      <p className="font-body text-[13px] text-white/80">
        Средняя оценка{' '}
        <span className="font-display font-bold text-[#d4af37]">{averageRating}</span>
        <span className="text-white/40"> / 5</span>
      </p>
      <p className="mt-1 font-body text-[11px] text-white/40">
        Всего отзывов: <span className="tabular-nums text-white/60">{totalReviews}</span>
      </p>
    </div>
  );
}

/** Роли, которые пишут отзывы агентства (область — своя анкета и т.п. — проверяет сервер). */
const AGENCY_REVIEW_ROLES = new Set(['admin', 'moderator', 'manager', 'employee']);

function PublicReviewsSection({
  id,
  reviews,
  className,
  showTitle = true,
  staffComposer,
  actions,
}: {
  id?: string;
  reviews: ApiReview[];
  className?: string;
  showTitle?: boolean;
  staffComposer?: ReactNode;
  /** Кнопки на карточках отзывов агентства; onDelete — только для admin. */
  actions?: { onEdit: (r: ApiReview) => void; onDelete?: (r: ApiReview) => void };
}) {
  return (
    <section id={id} className={className} aria-label="Отзывы">
      {showTitle ? (
        <h3 className="font-display mb-3 text-[11px] font-bold uppercase tracking-[0.12em] text-white/45">Отзывы</h3>
      ) : null}
      {reviews.length === 0 ? (
        <p className="font-body text-xs text-white/35">Пока нет отзывов.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {reviews.map((r) => (
            <li key={r.id} className="flex flex-col gap-1.5 rounded-lg border border-white/[0.06] bg-black/40 px-2.5 py-2">
              <div className="flex shrink-0 items-center justify-between gap-1.5">
                <span className="font-body text-[11px] font-medium text-white/50">{r.clientLabel ?? 'Клиент'}</span>
                <div className="flex items-center gap-1.5">
                  {r.moderationStatus && r.moderationStatus !== 'approved' ? (
                    <span className="rounded px-1 py-px font-body text-[8px] font-semibold uppercase text-amber-300/90">
                      {r.moderationStatus === 'pending' ? 'модер.' : r.moderationStatus}
                    </span>
                  ) : null}
                  <time className="font-body text-[10px] tabular-nums text-white/30" dateTime={r.createdAt}>
                    {new Date(r.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}
                  </time>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] leading-none tracking-tight" aria-hidden>
                  {Array.from({ length: 5 }, (_, i) => (
                    <span key={i} className={i < Math.min(5, Math.max(0, r.rating)) ? 'text-[#d4af37]' : 'text-white/12'}>
                      ★
                    </span>
                  ))}
                </span>
                {/* У отзывов агентства брони нет — бейдж бронирования не показываем. */}
                {isConfirmedBookingReview(r) ? (
                  <span className="rounded-full bg-emerald-400/10 px-1.5 py-0.5 font-body text-[8px] font-medium uppercase tracking-wide text-emerald-300">
                    Подтверждённое бронирование
                  </span>
                ) : null}
              </div>
              {r.comment?.trim() ? (
                <p className="font-body text-[12px] leading-snug text-white/70 line-clamp-4">{r.comment.trim()}</p>
              ) : null}
              {r.characteristics && r.characteristics.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {r.characteristics.map((c) => (
                    <span key={c} className="rounded-full border border-white/[0.08] px-1.5 py-0.5 font-body text-[9px] text-white/45">
                      {REVIEW_CHARACTERISTICS.find((rc) => rc.value === c)?.label ?? c}
                    </span>
                  ))}
                </div>
              ) : null}
              {r.isAgent && actions ? (
                <div className="flex justify-end gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={() => actions.onEdit(r)}
                    className="font-body text-[10px] font-medium text-[#d4af37]/80 transition-colors duration-200 hover:text-[#d4af37]"
                  >
                    Редактировать
                  </button>
                  {actions.onDelete ? (
                    <button
                      type="button"
                      onClick={() => actions.onDelete?.(r)}
                      className="font-body text-[10px] font-medium text-red-400/70 transition-colors duration-200 hover:text-red-400"
                    >
                      Удалить
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {staffComposer}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Lightbox                                                           */
/* ------------------------------------------------------------------ */

function Lightbox({
  photos,
  index,
  onChange,
  onClose,
}: {
  photos: { full: string }[];
  index: number;
  onChange: (i: number) => void;
  onClose: () => void;
}) {
  const total = photos.length;

  useEffect(() => {
    const prev = () => onChange((index - 1 + total) % total);
    const next = () => onChange((index + 1) % total);
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', handler);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handler);
      document.body.style.overflow = '';
    };
  }, [index, total, onChange, onClose]);

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/96 backdrop-blur-sm"
      onClick={onClose}
    >
      <Image unoptimized width={0} height={0} style={{ width: 'auto', height: 'auto' }} loading="eager"
        src={photos[index]?.full ?? ''}
        alt=""
        onError={(e) => { e.currentTarget.style.opacity = '0'; }}
        className="max-h-[92dvh] max-w-[92vw] select-none object-contain drop-shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        draggable={false}
      />

      <div className="pointer-events-none absolute right-4 top-4 font-body text-xs tabular-nums text-white/50 bg-black/55 px-2.5 py-1 rounded-full">
        {index + 1} / {total}
      </div>

      <button
        type="button"
        onClick={onClose}
        className="absolute left-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white/70 transition-colors hover:bg-black/80 hover:text-white"
        aria-label="Закрыть"
      >
        ✕
      </button>

      {total > 1 && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onChange((index - 1 + total) % total); }}
          className="absolute left-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-xl text-white/70 transition-colors hover:bg-black/80 hover:text-white"
          aria-label="Предыдущее фото"
        >
          ‹
        </button>
      )}

      {total > 1 && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onChange((index + 1) % total); }}
          className="absolute right-4 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-xl text-white/70 transition-colors hover:bg-black/80 hover:text-white"
          aria-label="Следующее фото"
        >
          ›
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Staff review composer                                              */
/* ------------------------------------------------------------------ */

/** Сегодня в локальном часовом поясе — YYYY-MM-DD для <input type="date">. */
function localTodayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function StaffReviewComposer({
  modelId,
  viewerRole,
  editing,
  onSaved,
  onCancelEdit,
  variant,
}: {
  modelId: string;
  viewerRole: string | null;
  editing: ApiReview | null;
  onSaved: () => void;
  onCancelEdit: () => void;
  variant: 'sidebar' | 'mobile';
}) {
  const today = localTodayIso();
  const [authorName, setAuthorName] = useState(() => (editing ? stripAgencySuffix(editing.clientLabel) : ''));
  const [rating, setRating] = useState(() => editing?.rating ?? 5);
  const [comment, setComment] = useState(() => editing?.comment ?? '');
  const [characteristics, setCharacteristics] = useState<string[]>(() => editing?.characteristics ?? []);
  const [reviewDate, setReviewDate] = useState(() => (editing ? editing.createdAt.slice(0, 10) : today));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editing) boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [editing]);

  const publishesImmediately = viewerRole === 'admin' || viewerRole === 'moderator';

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
        setAuthorName('');
        setComment('');
        setRating(5);
        setCharacteristics([]);
        setReviewDate(today);
      }
      setFeedback({ ok: true, text: publishesImmediately ? 'Опубликовано' : 'Отправлено на модерацию' });
      onSaved();
    } catch (e: unknown) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : 'Не удалось сохранить отзыв' });
    } finally {
      setBusy(false);
    }
  };

  const box =
    variant === 'sidebar'
      ? 'mt-3 border-t border-white/[0.08] pt-3'
      : 'mt-4 border-t border-white/[0.08] pt-4';
  const field =
    'w-full rounded-lg border border-white/[0.1] bg-black/50 px-2.5 py-2 font-body text-[12px] text-white/90 placeholder:text-white/25 outline-none focus:border-[#d4af37]/40';

  return (
    <div ref={boxRef} className={box}>
      <p className="mb-2 font-body text-[10px] font-medium uppercase tracking-wide text-[#d4af37]/80">
        {editing ? 'Редактировать отзыв' : 'Добавить отзыв от агентства'}
      </p>
      <input
        type="text"
        value={authorName}
        onChange={(e) => setAuthorName(e.target.value)}
        maxLength={60}
        placeholder="Ваше имя"
        aria-label="Имя автора"
        className={`mb-2 ${field}`}
      />
      <div className="mb-2 flex gap-1" role="group" aria-label="Оценка">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setRating(n)}
            className={`h-8 min-w-[2rem] rounded font-body text-xs font-semibold transition-colors ${
              n <= rating ? 'bg-[#d4af37]/25 text-[#d4af37]' : 'bg-white/[0.06] text-white/35 hover:bg-white/[0.1]'
            }`}
            aria-pressed={n === rating}
          >
            {n}
          </button>
        ))}
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={3}
        maxLength={2000}
        placeholder="Текст отзыва…"
        className={`mb-2 resize-none ${field}`}
      />
      <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label="Характеристики">
        {REVIEW_CHARACTERISTICS.map((c) => {
          const active = characteristics.includes(c.value);
          return (
            <button
              key={c.value}
              type="button"
              onClick={() => toggleCharacteristic(c.value)}
              aria-pressed={active}
              className={`rounded-full border px-2 py-0.5 font-body text-[10px] transition-colors duration-200 ${
                active
                  ? 'border-[#d4af37]/50 bg-[#d4af37]/15 text-[#d4af37]'
                  : 'border-white/[0.1] text-white/45 hover:border-white/25'
              }`}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      <label className="mb-2 block font-body text-[10px] text-white/40">
        Дата отзыва
        <input
          type="date"
          value={reviewDate}
          max={today}
          onChange={(e) => setReviewDate(e.target.value)}
          className={`mt-1 [color-scheme:dark] ${field}`}
        />
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={submit}
        className="btn-primary w-full !py-2 !text-xs disabled:opacity-50"
      >
        <span className="site-header-cta-enter__label !text-xs">
          {busy ? 'Сохранение…' : editing ? 'Сохранить изменения' : 'Опубликовать отзыв'}
        </span>
      </button>
      {editing ? (
        <button
          type="button"
          onClick={onCancelEdit}
          className="mt-2 w-full font-body text-[11px] text-white/40 transition-colors duration-200 hover:text-white/70"
        >
          Отменить правку
        </button>
      ) : null}
      {feedback ? (
        <p className={`mt-2 font-body text-[11px] ${feedback.ok ? 'text-emerald-400/90' : 'text-red-400/90'}`}>
          {feedback.text}
        </p>
      ) : null}
    </div>
  );
}
