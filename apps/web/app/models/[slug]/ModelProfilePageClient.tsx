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
import { REVIEW_CHARACTERISTICS } from '@/lib/review-characteristics';
import { Cake, Check, Clock, Copy, Heart, MapPin, MessageCircle, MessageSquare, Pencil, Phone, Play, Ruler, Send, Weight, X } from 'lucide-react';
import { normalizeMaxUrl, normalizeTelegramUrl, normalizeWhatsappUrl } from '@/lib/model-contacts';
import { Footer } from '@/components/Footer';
import type { HeroSliderTypography } from '@/lib/hero-slider-typography';
import { publicMediaUrl } from '@/lib/public-media-url';
import { useMassageMode } from '@/hooks/useMassageMode';
import { type MassageMaster, type MassageServiceProgram } from '@/lib/api-client';
import { GuestBookingModal } from '@/components/GuestBookingModal';
import { ymGoal } from '@/lib/metrika';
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
  contactTelegram?: string | null;
  contactWhatsapp?: string | null;
  contactMax?: string | null;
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

const MOBILE_GALLERY_PAGE_SIZE = 6;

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
  const [revealedPhone, setRevealedPhone] = useState<string | null>(null);
  const [phoneRequested, setPhoneRequested] = useState(false);
  const [phoneLoading, setPhoneLoading] = useState(false);
  const [phoneCopied, setPhoneCopied] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  /* Свайп-карусель фото на мобильной версии: бесшовный цикл без клонов,
   * переход программный через requestAnimationFrame. */
  const mobileTrackRef = useRef<HTMLDivElement>(null);
  const swipeRef = useRef<{ startX: number | null; dx: number }>({ startX: null, dx: 0 });
  /** Подавляет click-лайтбокс после свайпа, чтобы жест не открывал лайтбокс. */
  const suppressPhotoClickRef = useRef(false);
  const mobileCarouselAnimatingRef = useRef(false);

  const galleryColRef = useRef<HTMLDivElement>(null);
  const infoColRef = useRef<HTMLDivElement>(null);
  const [desktopStickyTops, setDesktopStickyTops] = useState<{ gallery: number; info: number } | null>(null);

  /**
   * Десктопная анкета: фотографии скроллятся сразу вместе со страницей.
   * Колонка прилипает только когда её НИЗ доходит до низа viewport
   * (top = 100dvh - height - 16px): при длинной галерее на экране остаётся
   * низ описания, пока фотки скроллятся дальше; при длинном описании —
   * на экране остаётся вся короткая галерея.
   */
  useEffect(() => {
    if (loading || !profile || massage.enabled) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const measure = () => {
      if (!mq.matches) {
        setDesktopStickyTops(null);
        return;
      }
      const vh = window.innerHeight;
      const headerRem = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-height')) || 5.5;
      const topOffset = headerRem * 16 + 20;
      const gallery = galleryColRef.current?.offsetHeight ?? 0;
      const info = infoColRef.current?.offsetHeight ?? 0;
      // Короткая колонка прилипает к верху под шапкой (и на старте не проваливается вниз),
      // длинная — скроллится сразу и прилипает низом к низу экрана.
      setDesktopStickyTops({
        gallery: Math.round(Math.min(topOffset, vh - gallery - 16)),
        info: Math.round(Math.min(topOffset, vh - info - 16)),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (galleryColRef.current) ro.observe(galleryColRef.current);
    if (infoColRef.current) ro.observe(infoColRef.current);
    mq.addEventListener('change', measure);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      mq.removeEventListener('change', measure);
      window.removeEventListener('resize', measure);
    };
  }, [loading, profile, massage.enabled]);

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
      router.push('/#catalog');
    }
  }, [router]);

  /** «Написать» — списаться с моделью в чате платформы. Без аккаунта — на логин с возвратом в чат. */
  const handleMessageModel = useCallback(() => {
    if (!profile?.userId) return;
    if (!authUser) {
      const returnTo = `/cabinet/messages?with=${profile.userId}`;
      router.push(`/login?redirect=${encodeURIComponent(returnTo)}`);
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

  /** Показать телефон по клику (как на референсе) — без привязки к брони. */
  const handleRevealPhone = useCallback(async () => {
    if (!profile?.id || phoneLoading || phoneRequested) return;
    setPhoneLoading(true);
    try {
      const res = await fetch(apiUrl(`/models/${encodeURIComponent(slug)}/phone`));
      const data = res.ok ? ((await res.json()) as { phone?: string | null }) : null;
      const phone = typeof data?.phone === 'string' && data.phone.trim() ? data.phone.trim() : null;
      setRevealedPhone(phone);
      setPhoneRequested(true);
      if (phone) {
        api.recordModelContactEvent(profile.id, 'click');
        ymGoal('phone_reveal', { modelId: profile.id });
      }
    } catch {
      setPhoneRequested(true);
    } finally {
      setPhoneLoading(false);
    }
  }, [profile?.id, slug, phoneLoading, phoneRequested]);

  const copyRevealedPhone = useCallback(async () => {
    if (!revealedPhone) return;
    try {
      await navigator.clipboard.writeText(revealedPhone);
    } catch {
      window.prompt('Скопируйте телефон:', revealedPhone);
    }
    setPhoneCopied(true);
    setTimeout(() => setPhoneCopied(false), 1500);
  }, [revealedPhone]);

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
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Лайтбоксы закрываются по Esc сами — анкету в этот момент не закрываем.
        if (lightboxOpen || videoLightboxUrl) return;
        closeProfileView();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [lightboxOpen, videoLightboxUrl, closeProfileView]);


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


  /** Модель, просматривающая свою собственную анкету, не должна видеть кнопки связи и показа телефона. */
  const isOwnProfile = authUser?.role === 'model' && !!profile?.userId && authUser.id === profile.userId;

  if (massage.enabled) {
    if (masterLoading) {
      return (
        <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
          <Header variant="page" />
          <div className="flex flex-1 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#d4af37]/30 border-t-[#d4af37]" />
          </div>
        </div>
      );
    }
    if (masterError || !master) {
      return (
        <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
          <Header variant="page" />
          <div className="flex flex-1 flex-col items-center justify-center gap-4">
            <div className="font-display text-lg text-white/60">{masterError || 'Мастер не найден'}</div>
            <Link href="/#catalog" className="btn-secondary">Вернуться к мастерам</Link>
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
        <Header variant="page" />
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
            onClose={() => setShowMasterBooking(false)}
          />
        ) : null}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
        <Header variant="page" />
        <div className="flex flex-1 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#d4af37]/30 border-t-[#d4af37]" />
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
        <Header variant="page" />
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <div className="font-display text-lg text-white/60">{error || 'Модель не найдена'}</div>
          <Link href="/#catalog" className="btn-secondary">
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

  /* touch-action: pan-y — вертикальный скролл страницы остаётся нативным,
   * горизонтальный жест мы забираем себе для перелистывания фото. */
  const setMobileTrackPosition = (position: number, animate: boolean) => {
    const track = mobileTrackRef.current;
    if (!track) return;
    track.style.transition = animate ? 'transform 200ms ease-out' : 'none';
    track.style.transform = `translateX(${-position * 100}%)`;
  };

  const animateToPhoto = (index: number) => {
    const n = allPhotos.length;
    if (n <= 1 || mobileCarouselAnimatingRef.current) return;
    const track = mobileTrackRef.current;
    if (!track) return;
    mobileCarouselAnimatingRef.current = true;
    setMobileTrackPosition(index, true);
    const onDone = () => {
      track.removeEventListener('transitionend', onDone);
      mobileCarouselAnimatingRef.current = false;
      setActivePhoto(index);
    };
    track.addEventListener('transitionend', onDone);
  };

  const wrapAnimateToPhoto = (visualIndex: number, realIndex: number) => {
    const n = allPhotos.length;
    if (n <= 1 || mobileCarouselAnimatingRef.current) return;
    const track = mobileTrackRef.current;
    if (!track) return;
    mobileCarouselAnimatingRef.current = true;
    setMobileTrackPosition(visualIndex, true);
    const onDone = () => {
      track.removeEventListener('transitionend', onDone);
      setActivePhoto(realIndex);
      setMobileTrackPosition(realIndex, false);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          mobileCarouselAnimatingRef.current = false;
        });
      });
    };
    track.addEventListener('transitionend', onDone);
  };

  /** Шаг по кругу в заданном направлении; wrap делается программно без клонов. */
  const stepPhoto = (dir: 1 | -1) => {
    const n = allPhotos.length;
    if (n <= 1) return;
    if (dir === 1 && activePhoto === n - 1) {
      wrapAnimateToPhoto(n, 0);
      return;
    }
    if (dir === -1 && activePhoto === 0) {
      wrapAnimateToPhoto(-1, n - 1);
      return;
    }
    animateToPhoto((activePhoto + dir + n) % n);
  };

  const onHeroTouchStart = (e: React.TouchEvent) => {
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
    if (track) track.style.transform = `translateX(calc(${-activePhoto * 100}% + ${dx}px))`;
  };

  const onHeroTouchEnd = () => {
    const { startX, dx } = swipeRef.current;
    swipeRef.current.startX = null;
    if (startX == null) return;
    const n = allPhotos.length;
    const track = mobileTrackRef.current;
    if (track) track.style.transition = 'transform 200ms ease-out';
    if (n <= 1) {
      if (track) track.style.transform = `translateX(${-activePhoto * 100}%)`;
      return;
    }
    if (Math.abs(dx) > 10) {
      suppressPhotoClickRef.current = true;
      setTimeout(() => { suppressPhotoClickRef.current = false; }, 350);
    }
    if (dx <= -60) stepPhoto(1);
    else if (dx >= 60) stepPhoto(-1);
    else if (track) track.style.transform = `translateX(${-activePhoto * 100}%)`;
  };

  const city = pa?.city?.trim() || '';
  const mobileGalleryPhotos = allPhotos.slice(1);
  const mobileGalleryPages: typeof mobileGalleryPhotos[] = [];
  for (let i = 0; i < mobileGalleryPhotos.length; i += MOBILE_GALLERY_PAGE_SIZE) {
    mobileGalleryPages.push(mobileGalleryPhotos.slice(i, i + MOBILE_GALLERY_PAGE_SIZE));
  }

  const primaryAttrs = [
    pa?.age ? { label: 'Возраст', value: `${pa.age}`, icon: Cake } : null,
    pa?.height ? { label: 'Рост, см', value: `${pa.height}`, icon: Ruler } : null,
    pa?.weight ? { label: 'Вес, кг', value: `${pa.weight}`, icon: Weight } : null,
    pa?.bustSize ? { label: 'Грудь', value: `${pa.bustSize}`, icon: Heart } : null,
  ].filter((x): x is { label: string; value: string; icon: typeof Cake } => x !== null);

  const detailAttrs = [
    pa?.hairColor && { label: 'Цвет волос', value: pa.hairColor },
    pa?.eyeColor && { label: 'Цвет глаз', value: pa.eyeColor },
  ].filter(Boolean) as { label: string; value: string }[];

  const statusInfo = profile.availabilityStatus ? AVAILABILITY_BADGE[profile.availabilityStatus] : null;
  const statusText = profile.availabilityStatus
    ? profile.availabilityStatus === 'offline' && profile.nextAvailableAt
      ? `Свободна с ${formatNextAvailable(profile.nextAvailableAt)}`
      : AVAILABILITY_CLIENT_LABEL[profile.availabilityStatus as keyof typeof AVAILABILITY_CLIENT_LABEL] ?? statusInfo?.label
    : null;

  const renderSchedule = () => {
    if (!statusText) return null;
    return (
      <div className="pub-card flex items-center gap-3 rounded-2xl px-5 py-4">
        <Clock className="pub-gold h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden />
        <p className="pub-text-muted font-body text-[15px]">
          Режим работы: <span className="pub-text font-medium">{statusText}</span>
        </p>
      </div>
    );
  };

  const renderPhoneBlock = () => {
    if (isOwnProfile) return null;
    if (!phoneRequested) {
      return (
        <button
          type="button"
          onClick={handleRevealPhone}
          disabled={phoneLoading}
          className="pub-btn-secondary h-[50px] w-full max-w-[420px] !rounded-2xl !text-[16px]"
        >
          <Phone className="h-5 w-5" strokeWidth={2} aria-hidden />
          {phoneLoading ? 'Загрузка…' : 'Показать телефон'}
        </button>
      );
    }
    if (!revealedPhone) {
      return (
        <div className="pub-card pub-text-muted flex h-[50px] w-full max-w-[420px] items-center gap-2.5 rounded-2xl px-4 font-body text-sm">
          <Phone className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
          Телефон не указан — напишите в чат на сайте или мессенджер
        </div>
      );
    }
    const telHref = `tel:${revealedPhone.replace(/[^+\d]/g, '')}`;
    return (
      <div className="pub-card flex h-[54px] w-full max-w-[420px] items-center justify-between gap-3 rounded-2xl px-4">
        <a href={telHref} className="pub-gold font-body text-[19px] font-semibold tracking-wide transition-opacity hover:opacity-80">
          {revealedPhone}
        </a>
        <div className="flex items-center gap-2">
          <a href={telHref} className="pub-btn-primary !h-9 !rounded-xl !px-3.5 !text-xs">
            Позвонить
          </a>
          <button
            type="button"
            onClick={copyRevealedPhone}
            aria-label="Скопировать телефон"
            title="Скопировать"
            className="pub-text-muted inline-flex h-9 w-9 items-center justify-center rounded-xl transition-opacity hover:opacity-100"
          >
            {phoneCopied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>
      </div>
    );
  };

  const renderMessengerTiles = () => {
    const telegramUrl = normalizeTelegramUrl(profile.contactTelegram);
    const maxUrl = normalizeMaxUrl(profile.contactMax);
    const whatsappUrl = normalizeWhatsappUrl(profile.contactWhatsapp);

    const tileClass =
      'pub-border-gold pub-tile pub-hover-gold flex h-[96px] flex-col items-center justify-center gap-2 rounded-2xl border-2 transition-colors';

    return (
      <div className="grid max-w-[420px] grid-cols-2 gap-3">
        <button
          type="button"
          onClick={handleMessageModel}
          className={tileClass}
        >
          <MessageCircle className="pub-gold h-7 w-7" strokeWidth={1.7} aria-hidden />
          <span className="pub-text-2 font-body text-[13px]">Чат на сайте</span>
        </button>

        {telegramUrl ? (
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => api.recordModelContactEvent(profile.id, 'telegram')}
            className={tileClass}
          >
            <Send className="pub-gold h-7 w-7" strokeWidth={1.7} aria-hidden />
            <span className="pub-text-2 font-body text-[13px]">Telegram</span>
          </a>
        ) : null}

        {maxUrl ? (
          <a
            href={maxUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => api.recordModelContactEvent(profile.id, 'click')}
            className={tileClass}
          >
            <MessageSquare className="pub-gold h-7 w-7" strokeWidth={1.7} aria-hidden />
            <span className="pub-text-2 font-body text-[13px]">MAX</span>
          </a>
        ) : null}

        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => api.recordModelContactEvent(profile.id, 'click')}
            className={tileClass}
          >
            <Phone className="pub-gold h-7 w-7" strokeWidth={1.7} aria-hidden />
            <span className="pub-text-2 font-body text-[13px]">WhatsApp</span>
          </a>
        ) : null}
      </div>
    );
  };

  const renderPrimaryAttrs = (large = false) => {
    if (!primaryAttrs.length) return null;
    return (
      <div className="grid grid-cols-4 gap-2">
        {primaryAttrs.map(({ label, value, icon: Icon }) => (
          <div key={label} className="flex min-w-0 flex-col items-center px-1 py-1 text-center">
            <Icon className={`pub-gold mb-2 ${large ? 'h-6 w-6' : 'h-5 w-5'}`} strokeWidth={1.6} aria-hidden />
            <span className={`font-body font-semibold tabular-nums leading-none pub-text ${large ? 'text-[30px]' : 'text-[26px]'}`}>
              {value}
            </span>
            <span className="pub-text-muted mt-1.5 font-body text-[11px] leading-tight">{label}</span>
          </div>
        ))}
      </div>
    );
  };

  const renderDetailAttrs = () => {
    if (!detailAttrs.length) return null;
    return (
      <dl className="space-y-2.5">
        {detailAttrs.map(({ label, value }) => (
          <div key={label} className="flex items-baseline justify-between gap-3 font-body text-sm">
            <dt className="pub-text-muted">{label}</dt>
            <dd className="pub-text text-right">{value}</dd>
          </div>
        ))}
      </dl>
    );
  };

  const renderVideos = () => {
    if (!allVideos.length) return null;
    return (
      <div>
        <h3 className="pub-text mb-3 font-body text-[17px] font-medium">Видео</h3>
        <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-hide">
          {allVideos.map((video) => (
            <button
              key={video.id}
              type="button"
              onClick={() => setVideoLightboxUrl(video.url)}
              className="pub-border group relative aspect-[9/16] w-[112px] shrink-0 overflow-hidden rounded-2xl border bg-black"
              aria-label="Смотреть видео"
            >
              <video src={video.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
              <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/10">
                <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/60 text-[#d4af37] backdrop-blur-sm">
                  <Play className="h-4 w-4 fill-current" strokeWidth={0} />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderLocationAndPrice = () => (
    <section className="pub-card rounded-2xl p-5">
      <div>
        <h2 className="pub-text font-body text-[19px] font-medium">Частная модель</h2>
        {city ? (
          <Link
            href={`/models?city=${encodeURIComponent(city)}`}
            className="pub-gold mt-1.5 inline-flex items-center gap-1.5 font-body text-sm transition-opacity hover:opacity-80"
          >
            <MapPin className="h-4 w-4" strokeWidth={2} aria-hidden />
            {city} · все анкеты города
          </Link>
        ) : null}
      </div>
      <div className="pub-border mt-4 space-y-2.5 border-t pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="pub-text-muted font-body text-sm">Базовая программа · 1 час</span>
          <span className="pub-gold font-body text-[22px] font-semibold tabular-nums">
            {profile.rateHourly ? `${formatPrice(profile.rateHourly)} ₽` : 'По запросу'}
          </span>
        </div>
        {profile.rateOvernight ? (
          <div className="flex items-baseline justify-between gap-3">
            <span className="pub-text-muted font-body text-sm">Ночь</span>
            <span className="pub-text font-body text-lg font-medium tabular-nums">
              {formatPrice(profile.rateOvernight)} ₽
            </span>
          </div>
        ) : null}
      </div>
    </section>
  );

  const renderPrograms = () => {
    if (!showProgramsUi) return null;
    return (
      <section id="model-programs" aria-label="Программы и услуги">
        <h2 className="pub-text mb-4 font-body text-[21px] font-medium">Программы</h2>
        <ModelProgramsList programs={modelPrograms} variant="reference" />
      </section>
    );
  };

  const renderReviews = (variant: 'sidebar' | 'mobile') => {
    if (!showReviewsUi) return null;
    return (
      <section id="model-reviews" aria-label="Отзывы">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="pub-text font-body text-[21px] font-medium">Отзывы</h2>
          {reviewPayload && Number(reviewPayload.totalReviews) > 0 ? (
            <span className="pub-text-muted font-body text-sm">
              ★ <span className="pub-gold font-semibold">{reviewPayload.averageRating}</span> · {reviewPayload.totalReviews}
            </span>
          ) : null}
        </div>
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
                variant={variant}
              />
            ) : null
          }
        />
      </section>
    );
  };

  return (
    <div className="pub-page min-h-[100dvh]">
      <Header
        variant="page"
        afterLoginCta={
          isAdmin ? (
            <Link
              href={`/dashboard/models/${profile.id}/edit`}
              className="pub-gold whitespace-nowrap font-body text-[11px] font-semibold uppercase tracking-[0.12em] transition-opacity hover:opacity-80"
            >
              Редактировать
            </Link>
          ) : null
        }
      />

      {/* ================= DESKTOP: галерея слева + шапка/контент справа ================= */}
      <div className="hidden lg:block">
        <div className="mx-auto w-full max-w-[1140px] px-6 pt-[calc(var(--site-header-height)+22px)]">
          <nav className="pub-text-faint mb-5 flex items-center gap-2 font-body text-xs" aria-label="Хлебные крошки">
            <Link href="/" className="transition-opacity hover:opacity-100">Главная</Link>
            <span>/</span>
            <Link href="/#catalog" className="transition-opacity hover:opacity-100">Модели</Link>
            {city ? (
              <>
                <span>/</span>
                <Link href={`/?city=${encodeURIComponent(city)}#catalog`} className="transition-opacity hover:opacity-100">{city}</Link>
              </>
            ) : null}
            <span>/</span>
            <span className="pub-text-muted">{profile.displayName}</span>
          </nav>

          <div className="grid grid-cols-[300px_minmax(0,1fr)] items-start gap-10 pb-20 xl:grid-cols-[320px_minmax(0,1fr)]">
            {/* Левая колонка — вертикальная галерея (.sideleft) */}
            <div
              ref={galleryColRef}
              className="flex min-w-0 flex-col gap-4 lg:sticky"
              style={desktopStickyTops ? { top: `${desktopStickyTops.gallery}px` } : undefined}
            >
              {allPhotos.length > 0 ? (
                allPhotos.map((photo, i) => (
                  <button
                    key={`${photo.full}-${i}`}
                    type="button"
                    onClick={() => openLightbox(i)}
                    className="pub-border pub-surface-2 group relative block w-full cursor-zoom-in overflow-hidden rounded-[20px] border text-left"
                    aria-label={`Открыть фото ${i + 1}`}
                  >
                    <Image
                      src={photo.full}
                      alt={`${profile.displayName} — фото ${i + 1}`}
                      width={600}
                      height={800}
                      unoptimized={isProxyUrl(photo.full)}
                      onError={(e) => { e.currentTarget.style.opacity = '0'; }}
                      className="h-auto w-full object-contain transition-transform duration-500 group-hover:scale-[1.015]"
                      priority={i === 0}
                    />
                  </button>
                ))
              ) : (
                <div className="pub-border pub-surface-2 overflow-hidden rounded-[20px] border">
                  <Image src="/placeholder-model.svg" alt={profile.displayName} width={600} height={800} className="h-auto w-full object-contain" priority />
                </div>
              )}
            </div>

            {/* Правая колонка — шапка анкеты (.single-girl-header) + .bov */}
            <div
              ref={infoColRef}
              className="min-w-0 max-w-[680px] lg:sticky"
              style={desktopStickyTops ? { top: `${desktopStickyTops.info}px` } : undefined}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="pub-text break-words font-body text-[32px] font-semibold leading-tight">
                    {profile.displayName}
                  </h1>
                  <p className="pub-text-muted mt-1 font-body text-[15px]">
                    {city ? (
                      <Link href={`/?city=${encodeURIComponent(city)}#catalog`} className="transition-opacity hover:opacity-100">
                        {city}
                      </Link>
                    ) : (
                      'Город не указан'
                    )}
                    {pa?.age ? ` · ${pa.age} лет` : ''} · частная модель
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <ModelFavoriteButton
                    slug={profile.slug}
                    displayName={profile.displayName}
                    modelId={profile.id}
                    allowGuest
                    size="sm"
                  />
                  {isAdmin ? (
                    <Link
                      href={`/dashboard/models/${profile.id}/edit`}
                      aria-label="Редактировать анкету"
                      className="pub-border pub-gold inline-flex h-8 w-8 items-center justify-center rounded-full border transition-opacity hover:opacity-80"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
                    </Link>
                  ) : null}
                </div>
              </div>

              <div className="pub-divider my-5 h-px" />
              {!isOwnProfile ? (
                <div className="flex flex-col gap-3">
                  {renderPhoneBlock()}
                  {renderMessengerTiles()}
                </div>
              ) : null}

              <div className="pub-divider my-6 h-px" />
              {renderPrimaryAttrs(true)}
              {detailAttrs.length ? <div className="mt-5">{renderDetailAttrs()}</div> : null}
              {allVideos.length ? <div className="mt-6">{renderVideos()}</div> : null}

              <div className="pub-divider my-7 h-px" />
              {renderLocationAndPrice()}
              <div className="mt-4">{renderSchedule()}</div>

              {profile.biography ? (
                <section className="mt-7">
                  <h2 className="pub-text mb-3 font-body text-[21px] font-medium">О себе</h2>
                  <p className="pub-text-2 whitespace-pre-line font-body text-[15px] leading-relaxed">{profile.biography}</p>
                </section>
              ) : null}

              {showProgramsUi ? <div className="mt-8">{renderPrograms()}</div> : null}
              {showReviewsUi ? <div className="mt-8">{renderReviews('sidebar')}</div> : null}
            </div>
          </div>
        </div>
        <Footer />
      </div>

      {/* ================= MOBILE: как мобильная версия референса ================= */}
      <div className="lg:hidden">
        <div className="pt-[var(--site-header-height)]">
          {/* Строка заголовка: назад + имя + статус + избранное */}
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={closeProfileView}
                aria-label="Назад в каталог"
                className="pub-border pub-surface pub-text-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-lg"
              >
                ‹
              </button>
              <h1 className="pub-text min-w-0 truncate font-body text-[23px] font-semibold">
                {profile.displayName}
                {pa?.age ? <span className="pub-text-2 font-normal">, {pa.age}</span> : null}
              </h1>
            </div>
            <ModelFavoriteButton
              slug={profile.slug}
              displayName={profile.displayName}
              modelId={profile.id}
              allowGuest
              size="sm"
              className="shrink-0"
            />
          </div>

          {/* Полноширинное hero-фото 3:4 (~520px на 390px) — кроп в паритете с каталогом */}
          <div
            className="relative aspect-[3/4] max-h-[540px] w-full overflow-hidden bg-black"
            style={{ touchAction: 'pan-y' }}
            onTouchStart={onHeroTouchStart}
            onTouchMove={onHeroTouchMove}
            onTouchEnd={onHeroTouchEnd}
          >
            {allPhotos.length > 0 ? (
              <div
                ref={mobileTrackRef}
                className="absolute inset-0 flex will-change-transform"
                style={{ transform: `translateX(${-activePhoto * 100}%)` }}
              >
                {allPhotos.map((photo, i) => (
                  <div key={`${photo.full}-${i}`} className="relative h-full w-full flex-shrink-0 overflow-hidden">
                    <Image
                      src={photo.full}
                      alt={`${profile.displayName} — фото ${i + 1}`}
                      fill
                      sizes="100vw"
                      unoptimized={isProxyUrl(photo.full)}
                      onError={(e) => { e.currentTarget.style.opacity = '0'; }}
                      className="cursor-zoom-in object-cover"
                      onClick={() => { if (!suppressPhotoClickRef.current) openLightbox(i); }}
                      priority={i === 0}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <Image src="/placeholder-model.svg" alt={profile.displayName} fill className="object-contain" priority />
            )}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/65 to-transparent" />
            <div className="absolute bottom-10 left-4 z-[6] flex items-center gap-2">
              {city ? (
                <span className="rounded-full bg-black/55 px-2.5 py-1 font-body text-xs text-white/90 backdrop-blur-sm">
                  {city}
                </span>
              ) : null}
            </div>

            <div className="absolute right-3 top-3 z-[7] flex items-center gap-2">
              {allPhotos.length > 0 ? (
                <div className="pointer-events-none rounded-full bg-black/55 px-2.5 py-1 font-body text-xs tabular-nums text-white/85 backdrop-blur-sm">
                  {activePhoto + 1}/{allPhotos.length}
                </div>
              ) : null}
              {isAdmin ? (
                <Link
                  href={`/dashboard/models/${profile.id}/edit`}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-[#d4af37] backdrop-blur-sm"
                  aria-label="Редактировать анкету"
                >
                  <Pencil className="h-4 w-4" strokeWidth={2} aria-hidden />
                </Link>
              ) : null}
            </div>

            {allPhotos.length > 1 ? (
              <>
                <button
                  type="button"
                  onClick={() => stepPhoto(-1)}
                  className="absolute left-3 top-1/2 z-[6] flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-lg text-white/90 backdrop-blur-sm"
                  aria-label="Предыдущее фото"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => stepPhoto(1)}
                  className="absolute right-3 top-1/2 z-[6] flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-lg text-white/90 backdrop-blur-sm"
                  aria-label="Следующее фото"
                >
                  ›
                </button>
              </>
            ) : null}
          </div>

          {/* Карточка параметров с закруглённым верхом, заходящая на фото (-28px) */}
          {primaryAttrs.length > 0 ? (
            <div className="pub-surface relative z-[3] -mt-7 rounded-t-[28px] px-3 pb-5 pt-6 shadow-[0_-10px_24px_-16px_rgba(0,0,0,0.4)]">
              {renderPrimaryAttrs(true)}
            </div>
          ) : null}

          {/* Галерея после большого фото: блоки 3×2 (~86% ширины), справа виден кусочек следующего фото */}
          {mobileGalleryPages.length > 0 ? (
            <div className="pt-4">
              <div className="flex gap-3 overflow-x-auto overscroll-x-contain pr-4 scrollbar-hide">
                {mobileGalleryPages.map((pagePhotos, pageIdx) => (
                  <div key={pageIdx} className="grid w-[95%] shrink-0 grid-cols-3 gap-2 first:ml-4">
                    {pagePhotos.map((photo, idx) => {
                      const realIndex = 1 + pageIdx * MOBILE_GALLERY_PAGE_SIZE + idx;
                      return (
                        <button
                          key={`${photo.thumb}-${realIndex}`}
                          type="button"
                          onClick={() => openLightbox(realIndex)}
                          className="pub-surface-2 pub-border group relative aspect-[3/4] overflow-hidden rounded-xl border"
                          aria-label={`Открыть фото ${realIndex + 1}`}
                        >
                          <Image
                            src={photo.thumb}
                            alt={`${profile.displayName} — фото ${realIndex + 1}`}
                            fill
                            sizes="33vw"
                            unoptimized={isProxyUrl(photo.thumb)}
                            className="object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {allVideos.length ? <div className="px-4 pt-5">{renderVideos()}</div> : null}

          {/* Блок .bov2: мессенджеры, цена, режим работы */}
          <div className="flex flex-col gap-5 px-4 pt-6">
            {!isOwnProfile ? (
              <div className="flex flex-col gap-3">
                {renderPhoneBlock()}
                {renderMessengerTiles()}
              </div>
            ) : null}

            {renderLocationAndPrice()}
            {renderSchedule()}

            {detailAttrs.length ? (
              <div className="pub-card rounded-2xl p-4">{renderDetailAttrs()}</div>
            ) : null}

            {profile.biography ? (
              <section className="pub-border border-t pt-5">
                <h2 className="pub-text mb-3 font-body text-[20px] font-medium">О себе</h2>
                <p className="pub-text-2 whitespace-pre-line font-body text-[15px] leading-relaxed">{profile.biography}</p>
              </section>
            ) : null}

            {showProgramsUi ? <div className="pub-border border-t pt-5">{renderPrograms()}</div> : null}
            {showReviewsUi ? <div className="pub-border border-t pt-5">{renderReviews('mobile')}</div> : null}
          </div>
        </div>

        <div className="mt-8">
          <Footer />
        </div>

      </div>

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
            <li key={r.id} className="flex flex-col gap-1.5 pub-border pub-tile rounded-xl border px-3 py-2.5">
              <div className="flex shrink-0 items-center justify-between gap-1.5">
                <span className="font-body text-[11px] font-medium pub-text-muted">{r.clientLabel ?? 'Клиент'}</span>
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
                    <span key={i} className={i < Math.min(5, Math.max(0, r.rating)) ? 'text-[#d4af37]' : 'pub-text-faint'}>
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
                <p className="font-body text-[13px] leading-snug pub-text-2 line-clamp-4">{r.comment.trim()}</p>
              ) : null}
              {r.characteristics && r.characteristics.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {r.characteristics.map((c) => (
                    <span key={c} className="rounded-full border pub-border pub-text-muted px-2 py-0.5 font-body text-[10px]">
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
      ? 'mt-3 pub-border border-t pt-3'
      : 'mt-4 pub-border border-t pt-4';
  const field =
    'w-full rounded-lg border border-white/[0.1] pub-border pub-surface-2 pub-text px-2.5 py-2 font-body text-[12px] placeholder:opacity-50 outline-none focus:border-[#d4af37]/40';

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
              n <= rating ? 'bg-[#d4af37]/25 text-[#d4af37]' : 'pub-pill pub-text-muted hover:opacity-80'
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
                  : 'pub-border pub-text-muted hover:opacity-80'
              }`}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      <label className="mb-2 block font-body text-[10px] pub-text-muted">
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
          className="mt-2 w-full font-body text-[11px] pub-text-muted transition-opacity duration-200 hover:opacity-100"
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
