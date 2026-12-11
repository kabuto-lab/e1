'use client';

import Image from 'next/image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
// Скрыто по требованию заказчика 2026-11-24 — вернуть вместе с закомментированным JSX:
// import { MapPin } from 'lucide-react';
import { Header } from '@/components/Header';
// Скрыто по требованию заказчика 2026-11-24 — вернуть вместе с закомментированным JSX:
// import { LocationSidebar } from '@/components/LocationSidebar';
// Скрыто по требованию заказчика 2026-11-24 — вернуть вместе с закомментированным JSX:
// import { SelectDropdown } from '@/components/SelectDropdown';
import { useAuth } from '@/components/AuthProvider';
import { publicMediaUrl } from '@/lib/public-media-url';
import { apiUrl } from '@/lib/api-url';
import { parsePgTextArray } from '@/lib/parse-pg-text-array';
import { useMassageMode } from '@/hooks/useMassageMode';
import { api, type MassageMaster } from '@/lib/api-client';
import { GuestBookingModal } from '@/components/GuestBookingModal';
import { CATALOG_CITIES } from '@/lib/cities';
import { useCatalogCity } from '@/hooks/useCatalogCity';
import { CatalogModelCard } from '@/components/CatalogModelCard';
// Скрыто по требованию заказчика 2026-11-24 — вернуть вместе с закомментированным JSX:
// import { AVAILABILITY_CLIENT_HINT } from '@/lib/availability';

interface ModelPhoto {
  id: string;
  url: string;
  isVisible?: boolean;
  sortOrder?: number;
}

interface ModelMediaItem {
  id: string;
  url: string;
  fileType: 'photo' | 'video';
}

interface ModelProfile {
  id: string;
  /** Владелец анкеты — нужен, чтобы показать кнопку правки самой модели. */
  userId: string;
  /** Менеджер анкеты — по нему менеджер видит правку только своих моделей. */
  managerId: string | null;
  displayName: string;
  slug: string;
  verificationStatus: 'pending' | 'verified' | 'rejected';
  eliteStatus: boolean;
  availabilityStatus: 'offline' | 'online' | 'in_shift' | 'busy';
  rateHourly: string | null;
  rateOvernight: string | null;
  psychotypeTags: string[] | null;
  languages: string[] | null;
  mainPhotoUrl: string | null;
  photos?: ModelPhoto[];
  media?: ModelMediaItem[];
  physicalAttributes: {
    age?: number;
    height?: number;
    weight?: number;
    bustSize?: number;
    bustType?: 'natural' | 'silicone';
    bodyType?: 'slim' | 'curvy' | 'bbw' | 'pear' | 'fit';
    temperament?: 'gentle' | 'active' | 'adaptable';
    sexuality?: 'active' | 'passive' | 'universal';
    city?: string;
    country?: string;
  } | null;
  ratingReliability: string;
  totalMeetings: number;
  photoCount: number;
  videoWalkthroughUrl: string | null;
  createdAt: string;
}

interface CatalogQuery {
  orderBy: 'rating' | 'createdAt' | 'displayName';
  order: 'asc' | 'desc';
  limit: number;
  offset: number;
  onlyOnline: boolean;
}

function processModel(m: ModelProfile): ModelProfile {
  const processed = { ...m };
  processed.psychotypeTags = parsePgTextArray(m.psychotypeTags as unknown);
  processed.languages = parsePgTextArray(m.languages as unknown);

  const media = (m.media ?? []).map((f) => ({ ...f, url: publicMediaUrl(f.url) || f.url }));
  const mainUrl = publicMediaUrl(m.mainPhotoUrl) || m.mainPhotoUrl;
  const mainIdx = mainUrl ? media.findIndex((f) => f.url === mainUrl) : -1;
  if (mainIdx > 0) {
    const [mainItem] = media.splice(mainIdx, 1);
    media.unshift(mainItem);
  }
  processed.media = media;
  return processed;
}

export function ModelsClientPage({
  initialModels,
  initialStats,
  initialTotalCount,
}: {
  initialModels?: ModelProfile[];
  initialStats?: { total: number; online: number; verified: number; elite: number };
  initialTotalCount?: number;
}) {
  const massage = useMassageMode();
  const { user } = useAuth();
  const [masters, setMasters] = useState<MassageMaster[]>([]);
  const [mastersLoading, setMastersLoading] = useState(true);
  const [bookingMaster, setBookingMaster] = useState<MassageMaster | null>(null);

  useEffect(() => {
    if (!massage.enabled) return;
    let cancelled = false;
    setMastersLoading(true);
    api
      .getMassageMasters()
      .then((data) => {
        if (!cancelled) setMasters(data);
      })
      .catch(() => {
        if (!cancelled) setMasters([]);
      })
      .finally(() => {
        if (!cancelled) setMastersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [massage.enabled]);

  const [models, setModels] = useState<ModelProfile[]>(() =>
    initialModels ? initialModels.map(processModel) : [],
  );
  const [allModels, setAllModels] = useState<ModelProfile[]>(() =>
    initialModels ? initialModels.map(processModel) : [],
  );
  const [loading, setLoading] = useState(!initialModels);
  const [stats, setStats] = useState(
    initialStats ?? { total: 0, online: 0, verified: 0, elite: 0 },
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(initialTotalCount ?? null);
  // Город синхронизирован с переключателем в шапке, главной и localStorage (?city=).
  const [selectedCity, setSelectedCity] = useCatalogCity({ defaultCity: '', syncUrl: true });

  const [query, setQuery] = useState<CatalogQuery>({
    orderBy: 'rating',
    order: 'desc',
    limit: 15,
    offset: 0,
    onlyOnline: false,
  });

  const loadModels = useCallback(async () => {
    setLoading(true);
    setCatalogError(null);
    try {
      const params = new URLSearchParams();
      if (selectedCity) params.append('city', selectedCity);
      if (query.onlyOnline) params.append('availabilityStatus', 'online');
      params.append('orderBy', query.orderBy);
      params.append('order', query.order);
      params.append('limit', query.limit.toString());
      if (query.offset) params.append('offset', query.offset.toString());

      const [response, statsResponse] = await Promise.all([
        fetch(apiUrl(`/models?${params.toString()}`)),
        fetch(apiUrl('/models/stats')),
      ]);

      let apiMessage: string | null = null;
      if (!response.ok) {
        setAllModels([]);
        setTotalCount(0);
        try {
          const ct = response.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const body = await response.json();
            if (body && typeof body.message === 'string' && body.message.trim()) {
              apiMessage = body.message.trim();
            }
          }
        } catch { /* тело не JSON */ }
        setCatalogError(
          apiMessage ??
            `Каталог недоступен (код ${response.status}). Обычно это API не отвечает, ошибка БД на сервере или неверный URL API.`,
        );
      } else {
        const data: ModelProfile[] = await response.json();
        setAllModels(data.map(processModel));
        const totalHeader = response.headers.get('X-Total-Count');
        setTotalCount(totalHeader ? parseInt(totalHeader, 10) : data.length);
      }

      if (statsResponse.ok) {
        setStats(await statsResponse.json());
      } else {
        setStats({ total: 0, online: 0, verified: 0, elite: 0 });
      }
    } catch {
      setAllModels([]);
      setTotalCount(0);
      setCatalogError('Не удалось связаться с сервером. Проверьте сеть и переменную NEXT_PUBLIC_API_URL (если задана).');
      setStats({ total: 0, online: 0, verified: 0, elite: 0 });
    } finally {
      setLoading(false);
    }
  }, [query, selectedCity]);

  // Skip first effect run when server data is available; re-run on city/page changes.
  const skipFirstFetch = useRef(!!initialModels);
  useEffect(() => {
    if (massage.enabled) return;
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      return;
    }
    loadModels();
  }, [loadModels, massage.enabled]);

  const handleLocationSelect = (_country: string, city: string) => {
    setSelectedCity(city);
    setQuery((prev) => ({ ...prev, offset: 0 }));
  };

  useEffect(() => {
    setModels(allModels);
  }, [allModels]);

  const goToPage = useCallback((page: number) => {
    setQuery((prev) => ({ ...prev, offset: Math.max(0, (page - 1) * prev.limit) }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  if (massage.enabled) {
    return (
      <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
        <Header variant="page" segment={{ crumbs: [{ label: 'Мастера' }] }} />

        <div className="px-6 py-10">
          {massage.catalogMode === 'closed' ? (
            <div className="card mx-auto max-w-lg py-16 px-6 text-center">
              <h3 className="font-display text-lg font-bold text-white mb-3">
                Каталог мастеров доступен по предварительной заявке
              </h3>
              <p className="font-body text-sm text-white/40 mb-6">
                Оставьте контакт, и администратор расскажет о доступных мастерах и программах.
              </p>
              <Link href="/contacts" className="btn-primary">
                Запросить доступ
              </Link>
            </div>
          ) : mastersLoading ? (
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="card p-4 animate-pulse">
                  <div className="aspect-[3/4] bg-white/[0.04] rounded-lg mb-3" />
                  <div className="h-4 bg-white/[0.06] rounded w-3/4 mb-2" />
                  <div className="h-3 bg-white/[0.03] rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : masters.length === 0 ? (
            <div className="card mx-auto max-w-lg py-16 px-6 text-center">
              <h3 className="font-display text-lg font-bold text-white mb-2">Пока нет мастеров</h3>
              <p className="font-body text-sm text-white/40">Загляните позже.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {masters.map((master) => (
                <MasterCard key={master.id} master={master} onBook={() => setBookingMaster(master)} />
              ))}
            </div>
          )}
        </div>

        {bookingMaster ? (
          <GuestBookingModal
            modelId={bookingMaster.id}
            modelName={bookingMaster.displayName}
            variant="massage"
            onClose={() => setBookingMaster(null)}
          />
        ) : null}
      </div>
    );
  }

  const renderCatalogCard = (model: ModelProfile) => {
    const role = user?.role;
    const canEdit = Boolean(
      user &&
        (role === 'admin' ||
          role === 'moderator' ||
          (role === 'model' && model.userId === user.id) ||
          (role === 'manager' && model.managerId === user.id) ||
          (role === 'employee' && user.employeeAccess?.canEditModels)),
    );
    const editHref = role === 'model' ? '/model/profile' : `/dashboard/models/${model.id}/edit`;
    return <CatalogModelCard model={model} canEdit={canEdit} editHref={editHref} />;
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
      <Header
        variant="page"
        showCitySwitcher
        segment={{
          crumbs: [{ label: massage.enabled ? 'Мастера' : 'Модели' }],
          hint: massage.enabled ? (
            <span className="ml-1 hidden font-body text-xs text-white/25 sm:inline">
              {masters.length} из {stats.total}
            </span>
          ) : undefined,
        }}
      />

      <div className="flex flex-1 min-h-0">
        {/* Location sidebar */}
        {/* <LocationSidebar
          selectedCountry={selectedCountry}
          selectedCity={selectedCity}
          onSelect={handleLocationSelect}
          mobileOpen={mobileLocationOpen}
          onMobileClose={() => setMobileLocationOpen(false)}
          geoData={dynamicGeoData}
        /> */}

        <div className="flex flex-1 min-w-0 flex-col">
      {/* Filter bar */}
      {/* safe center, а не justify-center: когда пилюли не влезают (мобилка), обычный center выталкивает
          начало ряда за левый край, куда скролл не достаёт. safe — по центру, пока влезает, иначе от левого края. */}
      <div className="px-4 py-3 flex items-center [justify-content:safe_center] gap-2 overflow-x-auto scrollbar-hide border-b border-white/[0.04]">
        <Pill active={!selectedCity} onClick={() => handleLocationSelect('', '')}>Все</Pill>
        {CATALOG_CITIES.map((city) => (
          <Pill key={city} active={selectedCity === city} onClick={() => handleLocationSelect('', city)}>
            {city}
          </Pill>
        ))}
        <span className="w-px h-4 bg-white/10 mx-1 flex-shrink-0" />
        <Pill
          active={query.onlyOnline}
          onClick={() => setQuery((prev) => ({ ...prev, onlyOnline: !prev.onlyOnline, offset: 0 }))}
          title="Показать только свободных моделей"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${query.onlyOnline ? 'bg-black' : 'bg-emerald-400'}`} aria-hidden />
            Онлайн
          </span>
        </Pill>
      </div>

      <div className="px-6 pb-10">
        <main className={!models.length ? "min-h-[calc(100vh-200px)] flex items-center" : ""}>
          {loading ? (
            <div className="grid grid-cols-1 min-[376px]:grid-cols-2 min-[769px]:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="card p-4 animate-pulse">
                  <div className="aspect-[3/4] bg-white/[0.04] rounded-lg mb-3" />
                  <div className="h-4 bg-white/[0.06] rounded w-3/4 mb-2" />
                  <div className="h-3 bg-white/[0.03] rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : !models.length ? (
            <div className="card text-center py-20 px-6 max-w-lg mx-auto">
              {catalogError ? (
                <>
                  <div className="text-5xl mb-4 opacity-40" aria-hidden>⚠</div>
                  <h3 className="font-display text-lg font-bold text-white mb-2">Не удалось загрузить каталог</h3>
                  <p className="font-body text-sm text-amber-200/90 mb-3">{catalogError}</p>
                  <p className="font-body text-xs text-white/35">
                    Если сообщение выше от API — исправьте причину там. Иначе на VPS: неверный пароль в DATABASE_URL, после pull нужен{' '}
                    <code className="text-white/45">npm run vps:after-pull</code> (не <code className="text-white/45">pm2 restart</code>), или PostgreSQL не поднят.
                  </p>
                </>
              ) : stats.total === 0 ? (
                <>
                  <div className="text-5xl mb-4 opacity-30" aria-hidden>📋</div>
                  <h3 className="font-display text-lg font-bold text-white mb-2">Каталог пуст</h3>
                  <p className="font-body text-sm text-white/40 mb-3">
                    Анкет пока нет. Загляните позже — мы работаем над наполнением каталога.
                  </p>
                </>
              ) : stats.verified === 0 ? (
                <>
                  <div className="text-5xl mb-4 opacity-30" aria-hidden>⏳</div>
                  <h3 className="font-display text-lg font-bold text-white mb-2">В каталоге пока никого</h3>
                  <p className="font-body text-sm text-white/40">
                    В системе есть профили, но ни одна анкета ещё не в статусе «верифицирована» для публичного показа. Проверьте модерацию в панели.
                  </p>
                </>
              ) : (
                <>
                  <div className="text-5xl mb-4 opacity-30" aria-hidden>🔍</div>
                  <h3 className="font-display text-lg font-bold text-white mb-2">Ничего не найдено</h3>
                  <p className="font-body text-sm text-white/30">Попробуйте выбрать другой город.</p>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-5 pt-[20px] min-[376px]:grid-cols-2 min-[769px]:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {models.map((model) => (
                  <div key={model.id}>{renderCatalogCard(model)}</div>
                ))}
              </div>
            </>
          )}
        </main>
        {!loading && !catalogError && totalCount !== null && totalCount > query.limit ? (
          <Pagination
            page={Math.floor(query.offset / query.limit) + 1}
            totalPages={Math.max(1, Math.ceil(totalCount / query.limit))}
            onPageChange={goToPage}
          />
        ) : null}
      </div>
        </div>
      </div>
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  const pages = useMemo(() => {
    const window = 2;
    const result: (number | 'ellipsis')[] = [];
    const start = Math.max(1, page - window);
    const end = Math.min(totalPages, page + window);

    if (start > 1) {
      result.push(1);
      if (start > 2) result.push('ellipsis');
    }
    for (let p = start; p <= end; p++) result.push(p);
    if (end < totalPages) {
      if (end < totalPages - 1) result.push('ellipsis');
      result.push(totalPages);
    }
    return result;
  }, [page, totalPages]);

  return (
    <nav
      className="mt-8 flex items-center justify-center gap-1.5"
      aria-label="Страницы каталога"
    >
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
        className="flex h-9 min-w-9 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.06] px-3 font-body text-xs font-medium text-white/60 transition-colors hover:border-[#d4af37]/40 hover:text-[#d4af37] disabled:pointer-events-none disabled:opacity-30"
        aria-label="Предыдущая страница"
      >
        ←
      </button>
      {pages.map((p, i) =>
        p === 'ellipsis' ? (
          <span key={`e${i}`} className="px-1.5 font-body text-xs text-white/25">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onPageChange(p)}
            aria-current={p === page ? 'page' : undefined}
            className={`flex h-9 min-w-9 items-center justify-center rounded-full px-3 font-body text-xs font-medium transition-colors ${
              p === page
                ? 'bg-[#d4af37] text-black'
                : 'border border-white/[0.1] bg-white/[0.06] text-white/60 hover:border-[#d4af37]/40 hover:text-[#d4af37]'
            }`}
          >
            {p}
          </button>
        ),
      )}
      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= totalPages}
        className="flex h-9 min-w-9 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.06] px-3 font-body text-xs font-medium text-white/60 transition-colors hover:border-[#d4af37]/40 hover:text-[#d4af37] disabled:pointer-events-none disabled:opacity-30"
        aria-label="Следующая страница"
      >
        →
      </button>
    </nav>
  );
}

function Pill({
  active, onClick, subtle, title, children,
}: {
  active: boolean;
  onClick: () => void;
  subtle?: boolean;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`flex-shrink-0 px-3 py-1.5 rounded-full font-body text-xs font-medium transition-all ${
        active
          ? subtle
            ? 'bg-white/10 text-white'
            : 'bg-[#d4af37] text-black'
          : 'text-white/35 hover:text-white/60'
      }`}
    >
      {children}
    </button>
  );
}

const MASTER_STATUS_MAP: Record<MassageMaster['availabilityStatus'], { color: string; label: string }> = {
  available: { color: 'bg-green-500', label: 'Свободен' },
  busy: { color: 'bg-red-500', label: 'Занят' },
  unavailable: { color: 'bg-gray-500', label: 'Недоступен' },
};

/** Карточка мастера массажного режима (ТЗ §2) — фото, имя, статус, цена «от X ₽», без доп. функций. */
function MasterCard({ master, onBook }: { master: MassageMaster; onBook: () => void }) {
  const image = publicMediaUrl(master.mainPhotoUrl);
  const status = MASTER_STATUS_MAP[master.availabilityStatus] ?? MASTER_STATUS_MAP.available;
  const profileHref = `/models/${master.slug}`;

  return (
    <article className="card flex h-full flex-col overflow-hidden">
      <div
        className="relative aspect-[3/4] overflow-hidden rounded-t-[var(--radius-lg)] bg-[#0a0a0a]"
        style={{ backgroundImage: "url('https://placehold.co/300x400/0f0f0f/d4af37')", backgroundSize: 'cover', backgroundPosition: 'center' }}
      >
        {image ? (
          <Image
            src={image}
            alt={master.displayName}
            fill
            unoptimized={image.startsWith('/pic-proxy/') || image.startsWith('/img-proxy/')}
            onError={(e) => { e.currentTarget.style.opacity = '0'; }}
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-5xl opacity-20">👤</div>
        )}
        {master.isPopular ? <div className="badge badge-gold absolute right-3 top-3 z-20">Популярный мастер</div> : null}
        <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex items-center gap-2 rounded-full bg-black/70 px-3 py-1.5 backdrop-blur-sm">
          <span className={`h-2 w-2 rounded-full ${status.color}`} />
          <span className="font-body text-[11px] text-white/80">{status.label}</span>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="font-display text-sm font-bold text-white">{master.displayName}</h3>
        {master.priceFrom ? (
          <p className="mt-1 font-display text-sm font-bold text-gradient-gold">
            от {Math.round(Number(master.priceFrom)).toLocaleString('ru-RU')} ₽
          </p>
        ) : null}
        <div className="mt-auto flex gap-2 pt-3">
          <Link
            href={profileHref}
            className="flex-1 rounded-lg border border-white/[0.1] py-2 text-center font-body text-xs font-medium text-white/75 transition-colors hover:border-[#d4af37]/40 hover:text-[#d4af37]"
          >
            Подробнее
          </Link>
          <button
            type="button"
            onClick={onBook}
            className="flex-1 rounded-lg bg-[#d4af37] py-2 font-body text-xs font-semibold text-black transition-colors hover:bg-[#c49a2b]"
          >
            Забронировать
          </button>
        </div>
      </div>
    </article>
  );
}
