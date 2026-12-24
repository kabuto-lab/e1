'use client';

import Image from 'next/image';
import { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/Header';
import { apiUrl } from '@/lib/api-url';
import api from '@/lib/api-client';
import { useAuth } from '@/components/AuthProvider';
import { ModelFavoriteButton } from '@/components/ModelFavoriteButton';
import { EyeOff, MapPin, MessageSquare, Pencil, Phone, Play, Send, X } from 'lucide-react';
import { WhatsAppIcon } from '@/components/icons/WhatsAppIcon';
import { normalizeMaxUrl, normalizeTelegramUrl, normalizeWhatsappUrl, withGreetingParam } from '@/lib/model-contacts';
import { ymModelContactClick } from '@/lib/metrika';
import { Footer } from '@/components/Footer';
import type { HeroSliderTypography } from '@/lib/hero-slider-typography';
import { publicMediaUrl } from '@/lib/public-media-url';
import { useMassageMode } from '@/hooks/useMassageMode';
import { type MassageMaster, type MassageServiceProgram } from '@/lib/api-client';
import { GuestBookingModal } from '@/components/GuestBookingModal';
import { formatPrice } from '@/lib/format-price';
import { formatDateRu, formatMoneyRu, formatTimeRu, mskDateInputValue } from '@/lib/format-date';
import { AVAILABILITY_CLIENT_LABEL, AVAILABILITY_DOT_COLOR } from '@/lib/availability';
import { ModelProgramsList } from '@/components/ModelProgramsList';
import { ModelVisitOptions } from '@/components/model/ModelVisitOptions';
import { BodyTypeIcon } from '@/components/BodyTypeIcon';
import { CatalogSectionsBar } from '@/components/CatalogSectionsBar';
import { ModelReviewsSection } from '@/components/ModelReviewsSection';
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
  hasPhone?: boolean;
  contactsHidden?: boolean;
  isPlacementActive?: boolean;
  hasViewGrant?: boolean;
  viewToken?: string;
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

const MOBILE_GALLERY_PAGE_SIZE = 6;

const AVAILABILITY_BADGE: Record<string, { label: string; dot: string; cls: string }> = {
  online: { label: AVAILABILITY_CLIENT_LABEL.online, dot: AVAILABILITY_DOT_COLOR.online, cls: 'bg-emerald-400/15 text-emerald-300' },
  in_shift: { label: AVAILABILITY_CLIENT_LABEL.in_shift, dot: AVAILABILITY_DOT_COLOR.in_shift, cls: 'bg-sky-400/15 text-sky-300' },
  busy: { label: AVAILABILITY_CLIENT_LABEL.busy, dot: AVAILABILITY_DOT_COLOR.busy, cls: 'bg-amber-400/15 text-amber-300' },
  offline: { label: AVAILABILITY_CLIENT_LABEL.offline, dot: AVAILABILITY_DOT_COLOR.offline, cls: 'bg-white/10 text-white/65' },
};

function formatNextAvailable(iso: string): string {
  const isToday = mskDateInputValue(iso) === mskDateInputValue();
  const time = formatTimeRu(iso);
  return isToday ? time : `${formatDateRu(iso, { day: '2-digit', month: '2-digit' })}, ${time}`;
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
  const [revealedPhone, setRevealedPhone] = useState<string | null>(null);
  const [phoneLoading, setPhoneLoading] = useState(false);
  const [videoLightboxUrl, setVideoLightboxUrl] = useState<string | null>(null);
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
      // С сабхедером разделов сверху прилипает только он (хидер уезжает со скроллом).
      const bar = document.querySelector('[data-qa="catalog-sections-bar"]');
      const topOffset = bar ? bar.getBoundingClientRect().height + 16 : headerRem * 16 + 20;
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

  const loadProfile = useCallback(async () => {
    try {
      const queryToken = new URLSearchParams(window.location.search).get('t');
      const qs = queryToken ? `?t=${encodeURIComponent(queryToken)}` : '';
      const response = await fetch(apiUrl(`/models/${slug}${qs}`));
      if (!response.ok) {
        throw new Error(response.status === 404 ? 'Модель не найдена' : 'Ошибка загрузки');
      }
      const data = await response.json();
      if (!data) throw new Error('Модель не найдена');
      if (typeof data.mainPhotoUrl === 'string' && data.mainPhotoUrl) {
        data.mainPhotoUrl = publicMediaUrl(data.mainPhotoUrl);
      }
      // Пока анкета в каталоге, фиксируем в адресной строке ссылку с часовым токеном —
      // её можно скопировать и отправить клиенту, контакты будут доступны ещё час после выдачи.
      if (data.isPlacementActive === true && typeof data.viewToken === 'string' && data.viewToken) {
        window.history.replaceState(null, '', `${window.location.pathname}?t=${encodeURIComponent(data.viewToken)}${window.location.hash}`);
      }

      try {
        // Фото и видео показываем независимо от оплаченного показа — скрыты только контакты.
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

  // Если SSR отдал анкету, но медиа прийти не смогли (сбой server-side fetch на проде),
  // догружаем фото на клиенте — иначе анкета остаётся с плейсхолдером.
  useEffect(() => {
    if (massage.enabled || !initialProfile?.id || !initialMedia || initialMedia.length > 0) return;
    let cancelled = false;
    fetch(apiUrl(`/media/model/${initialProfile.id}`))
      .then((res) => (res.ok ? res.json() : []))
      .then((mediaFiles) => {
        if (cancelled || !Array.isArray(mediaFiles)) return;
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
          setProfile((prev) => (prev ? { ...prev, photos: visiblePhotos } : prev));
        }
      })
      .catch(() => { /* остаёмся на плейсхолдере */ });
    return () => { cancelled = true; };
  }, [massage.enabled, initialProfile, initialMedia]);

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
                  от {formatMoneyRu(master.priceFrom)} ₽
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
                          {formatMoneyRu(p.price)} ₽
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

  const BODY_TYPE_LABEL: Record<string, string> = {
    slim: 'Стройная',
    normal: 'Нормальная',
    fit: 'Нормальная',
    curvy: 'Аппетитная',
    bbw: 'Аппетитная',
    pear: 'Аппетитная',
  };
  const primaryAttrs: { label: string; value: string; icon?: string }[] = [
    pa?.age ? { label: 'Возраст', value: `${pa.age}` } : null,
    pa?.height ? { label: 'Рост, см', value: `${pa.height}` } : null,
    pa?.weight ? { label: 'Вес, кг', value: `${pa.weight}` } : null,
    pa?.bustSize ? { label: 'Грудь', value: `${pa.bustSize}` } : null,
    pa?.bodyType && BODY_TYPE_LABEL[pa.bodyType]
      ? { label: BODY_TYPE_LABEL[pa.bodyType], value: BODY_TYPE_LABEL[pa.bodyType], icon: pa.bodyType }
      : null,
  ].filter((x): x is { label: string; value: string; icon?: string } => x !== null);

  const handleRevealPhone = async () => {
    if (phoneLoading) return;
    setPhoneLoading(true);
    try {
      const res = await fetch(apiUrl(`/models/${encodeURIComponent(profile.slug)}/phone`));
      if (!res.ok) throw new Error('Не удалось получить телефон');
      const data = (await res.json()) as { phone?: string | null };
      if (data.phone) {
        setRevealedPhone(data.phone);
        void api.recordModelContactEvent(profile.id, 'phone');
      }
    } catch {
      // Номер мог быть удалён или показ завершился — просто оставляем кнопку без изменений.
    } finally {
      setPhoneLoading(false);
    }
  };

  const statusInfo = profile.availabilityStatus ? AVAILABILITY_BADGE[profile.availabilityStatus] : null;
  const statusText = profile.availabilityStatus
    ? profile.availabilityStatus === 'offline' && profile.nextAvailableAt
      ? `Свободна с ${formatNextAvailable(profile.nextAvailableAt)}`
      : AVAILABILITY_CLIENT_LABEL[profile.availabilityStatus as keyof typeof AVAILABILITY_CLIENT_LABEL] ?? statusInfo?.label
    : null;

  const renderSchedule = () => {
    if (!statusText) return null;
    return (
      <div className="pub-border mt-4 flex items-center gap-2 border-t pt-3.5 font-body text-[13px]">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusInfo?.dot ?? 'bg-white/40'}`} aria-hidden />
        <span className="pub-text-muted">Режим работы:</span>
        <span className="pub-text font-medium">{statusText}</span>
      </div>
    );
  };

  const renderMessengerTiles = () => {
    if (profile.isPlacementActive === false && !profile.hasViewGrant) {
      if (isOwnProfile) {
        return (
          <Link href="/model/placement" className="pub-btn-primary inline-flex !rounded-xl !px-5 !py-2.5 !text-sm">
            Оплатить размещение и открыть контакты
          </Link>
        );
      }
      return (
        <div
          data-qa="contacts-inactive-notice"
          className="pub-border pub-surface-2 pub-text-muted flex min-h-12 w-full max-w-[420px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-center font-body text-[13px]"
        >
          <EyeOff className="pub-gold h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden />
          Анкета в каталоге — контакты откроются в оплаченный день показа
        </div>
      );
    }
    if (profile.contactsHidden) {
      return (
        <div
          data-qa="contacts-hidden-notice"
          className="pub-border pub-surface-2 pub-text-muted flex min-h-12 w-full max-w-[420px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-center font-body text-[13px]"
        >
          <EyeOff className="pub-gold h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden />
          Анкета на сайте, контакты скоро будут открыты
        </div>
      );
    }
    const telegramUrl = withGreetingParam(normalizeTelegramUrl(profile.contactTelegram), profile.displayName);
    const maxUrl = normalizeMaxUrl(profile.contactMax);
    const whatsappUrl = withGreetingParam(normalizeWhatsappUrl(profile.contactWhatsapp), profile.displayName);

    const tileClass =
      'pub-border pub-tile pub-hover-gold flex h-12 items-center justify-center gap-2 rounded-xl border transition-colors';
    const phoneHref = revealedPhone ? `tel:${revealedPhone.replace(/[^\d+]/g, '')}` : null;

    return (
      <div className="grid w-full max-w-[420px] grid-cols-2 gap-2.5">
        {profile.hasPhone ? (
          phoneHref ? (
            <a href={phoneHref} className={`${tileClass} col-span-2`} data-qa-contact-tile="phone">
              <Phone className="pub-gold h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden />
              <span className="pub-text font-body text-[13px] font-semibold tabular-nums">{revealedPhone}</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => void handleRevealPhone()}
              disabled={phoneLoading}
              className={`${tileClass} col-span-2 disabled:opacity-60`}
              data-qa-contact-tile="phone"
            >
              <Phone className="pub-gold h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden />
              <span className="pub-text-2 font-body text-[13px]">Показать телефон</span>
            </button>
          )
        ) : null}

        {telegramUrl ? (
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              ymModelContactClick(profile.id, 'telegram');
              api.recordModelContactEvent(profile.id, 'telegram');
            }}
            className={tileClass}
            data-qa-contact-tile="telegram"
          >
            <Send className="pub-gold h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden />
            <span className="pub-text-2 font-body text-[13px]">Telegram</span>
          </a>
        ) : null}

        {maxUrl ? (
          <a
            href={maxUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              ymModelContactClick(profile.id, 'max');
              api.recordModelContactEvent(profile.id, 'max');
            }}
            className={tileClass}
            data-qa-contact-tile="max"
          >
            <MessageSquare className="pub-gold h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden />
            <span className="pub-text-2 font-body text-[13px]">MAX</span>
          </a>
        ) : null}

        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              ymModelContactClick(profile.id, 'whatsapp');
              api.recordModelContactEvent(profile.id, 'whatsapp');
            }}
            className={tileClass}
            data-qa-contact-tile="whatsapp"
          >
            <WhatsAppIcon className="pub-gold h-[18px] w-[18px]" />
            <span className="pub-text-2 font-body text-[13px]">WhatsApp</span>
          </a>
        ) : null}
      </div>
    );
  };

  const renderPrimaryAttrs = (large = false) => {
    if (!primaryAttrs.length) return null;
    return (
      <div className={`grid gap-2 ${primaryAttrs.length >= 5 ? 'grid-cols-3 sm:grid-cols-5' : primaryAttrs.length === 3 ? 'grid-cols-3' : primaryAttrs.length <= 2 ? 'grid-cols-2' : 'grid-cols-4'}`}>
        {primaryAttrs.map(({ label, value, icon }) => (
          <div key={label} className="flex min-w-0 flex-col items-center px-1 text-center">
            {icon ? (
              <BodyTypeIcon bodyType={icon} className={large ? 'h-9 w-6' : 'h-8 w-5'} />
            ) : (
              <span className={`font-display font-semibold leading-none tabular-nums pub-text ${large ? 'text-[24px] md:text-[26px]' : 'text-[22px]'}`}>
                {value}
              </span>
            )}
            <span className="pub-text-muted mt-1.5 font-body text-[11px] leading-tight">{label}</span>
          </div>
        ))}
      </div>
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
              className="pub-border group relative aspect-[9/16] w-[112px] shrink-0 overflow-hidden rounded-xl border bg-black"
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
    <section className="pub-border border-t pt-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="pub-text font-body text-[16px] font-semibold">Частная модель</h2>
          {city ? (
            <Link
              href={`/?city=${encodeURIComponent(city)}#catalog`}
              className="pub-gold mt-1.5 inline-flex items-center gap-1 font-body text-[13px] transition-opacity hover:opacity-80"
            >
              <MapPin className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              {city} · все анкеты города
            </Link>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <div className="pub-text font-display text-[22px] font-semibold tabular-nums leading-none">
            {profile.rateHourly ? `${formatPrice(profile.rateHourly)} ₽` : 'По запросу'}
          </div>
          <div className="pub-text-muted mt-1.5 font-body text-[11px]">Базовая программа · 1 час</div>
        </div>
      </div>
      {profile.rateOvernight ? (
        <div className="mt-3.5 flex items-baseline justify-between gap-3 font-body text-sm">
          <span className="pub-text-muted">Ночь</span>
          <span className="pub-text font-medium tabular-nums">{formatPrice(profile.rateOvernight)} ₽</span>
        </div>
      ) : null}
      {renderSchedule()}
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
        <div className="mx-auto w-full max-w-[1140px] px-6 pt-[var(--site-header-height)]">
          <CatalogSectionsBar city={city} />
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

          <div className="grid grid-cols-[300px_minmax(0,1fr)] items-start gap-10 pb-12 xl:grid-cols-[320px_minmax(0,1fr)]">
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
                    className="pub-border pub-surface-2 group relative block w-full cursor-zoom-in overflow-hidden rounded-xl border text-left"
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
                <div className="pub-border pub-surface-2 overflow-hidden rounded-xl border">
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
                    viewToken={profile.viewToken}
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
                <div className="flex flex-col items-center gap-3">
                  {renderMessengerTiles()}
                </div>
              ) : null}

              <div className="pub-divider my-6 h-px" />
              {renderPrimaryAttrs(true)}
              {allVideos.length ? <div className="mt-6">{renderVideos()}</div> : null}

              <div className="pub-divider my-7 h-px" />
              {renderLocationAndPrice()}

              <div className="mt-7">
                <ModelVisitOptions programs={modelPrograms} />
              </div>

              {profile.biography ? (
                <section className="mt-7">
                  <h2 className="pub-text mb-3 font-body text-[21px] font-medium">О себе</h2>
                  <p className="pub-text-2 whitespace-pre-line font-body text-[15px] leading-relaxed">{profile.biography}</p>
                </section>
              ) : null}

              {showProgramsUi ? <div className="mt-8">{renderPrograms()}</div> : null}

              <ModelReviewsSection
                modelId={profile.id}
                modelName={profile.displayName}
                className="mt-10"
              />
            </div>
          </div>

        </div>
        <Footer />
      </div>

      {/* ================= MOBILE: как мобильная версия референса ================= */}
      <div className="lg:hidden">
        <div className="pt-[var(--site-header-height)]">
          <CatalogSectionsBar city={city} />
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
              viewToken={profile.viewToken}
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
            <div className="pub-surface relative z-[3] -mt-5 rounded-t-[20px] px-3 pb-5 pt-5 shadow-[0_-10px_24px_-16px_rgba(0,0,0,0.4)]">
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
              <div className="flex flex-col items-center gap-3">
                {renderMessengerTiles()}
              </div>
            ) : null}

            {renderLocationAndPrice()}

            <ModelVisitOptions programs={modelPrograms} />

            {profile.biography ? (
              <section className="pub-border border-t pt-5">
                <h2 className="pub-text mb-3 font-body text-[20px] font-medium">О себе</h2>
                <p className="pub-text-2 whitespace-pre-line font-body text-[15px] leading-relaxed">{profile.biography}</p>
              </section>
            ) : null}

            {showProgramsUi ? <div className="pub-border border-t pt-5">{renderPrograms()}</div> : null}

            <ModelReviewsSection
              modelId={profile.id}
              modelName={profile.displayName}
              className="pub-border border-t pt-6"
            />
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
