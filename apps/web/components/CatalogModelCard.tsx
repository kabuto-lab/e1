'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Image as ImageIcon, Pencil, Play } from 'lucide-react';
import { ModelFavoriteButton } from '@/components/ModelFavoriteButton';
import { formatPrice } from '@/lib/format-price';
import { publicMediaUrl } from '@/lib/public-media-url';
import { AVAILABILITY_CLIENT_LABEL, AVAILABILITY_DOT_COLOR } from '@/lib/availability';

export interface CatalogCardMedia {
  id?: string;
  url: string;
  fileType: 'photo' | 'video';
}

export interface CatalogCardModel {
  id: string;
  userId?: string | null;
  managerId?: string | null;
  slug?: string | null;
  displayName: string;
  verificationStatus?: string;
  eliteStatus?: boolean;
  availabilityStatus?: 'offline' | 'online' | 'in_shift' | 'busy' | string;
  nextAvailableAt?: string | null;
  rateHourly?: string | number | null;
  mainPhotoUrl?: string | null;
  photoCount?: number | null;
  createdAt?: string | null;
  physicalAttributes?: {
    age?: number;
    height?: number;
    weight?: number;
    bustSize?: number;
    city?: string;
  } | null;
  media?: CatalogCardMedia[];
  photos?: Array<{ id?: string; url: string; fileType?: string; isVisible?: boolean }>;
  /** Активный буст продвижения (E3): home — главная + каталог, catalog — приоритет в каталоге. */
  activeBoostTier?: 'catalog' | 'home' | null;
}

const NEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

function isProxyUrl(url?: string): boolean {
  return !!url && (url.startsWith('/pic-proxy/') || url.startsWith('/img-proxy/'));
}

function isNewModel(createdAt?: string | null): boolean {
  if (!createdAt) return false;
  const ts = Date.parse(createdAt);
  return Number.isFinite(ts) && Date.now() - ts < NEW_WINDOW_MS;
}

function formatNextAvailable(iso: string): string {
  const d = new Date(iso);
  const isToday = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return isToday ? `с ${time}` : `с ${d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })} ${time}`;
}

function availabilityLabel(model: CatalogCardModel): string {
  if (model.availabilityStatus === 'offline' && model.nextAvailableAt) {
    return `Свободна ${formatNextAvailable(model.nextAvailableAt)}`;
  }
  const key = model.availabilityStatus as keyof typeof AVAILABILITY_CLIENT_LABEL;
  return AVAILABILITY_CLIENT_LABEL[key] ?? 'Уточняйте';
}

function availabilityDot(model: CatalogCardModel): string {
  const key = model.availabilityStatus as keyof typeof AVAILABILITY_DOT_COLOR;
  return AVAILABILITY_DOT_COLOR[key] ?? 'bg-white/40';
}

function resolveMedia(model: CatalogCardModel): CatalogCardMedia[] {
  if (model.media && model.media.length > 0) return model.media;
  const list: CatalogCardMedia[] = [];
  if (model.mainPhotoUrl) list.push({ url: model.mainPhotoUrl, fileType: 'photo' });
  for (const p of model.photos ?? []) {
    if (p.fileType === 'video') list.push({ id: p.id, url: p.url, fileType: 'video' });
    else if (p.isVisible !== false) list.push({ id: p.id, url: p.url, fileType: 'photo' });
  }
  return list;
}

/**
 * Карточка анкеты в стиле list-girls-item референса:
 * шапка «Имя, возраст» + избранное → фото (цена слева внизу, счётчики справа) →
 * плашка статуса → подвал «частная · город». Поддерживает светлую и тёмную тему ОС.
 *
 * Кроп фото: aspect-[3/4] + object-cover — держать в паритете с сеткой фото
 * в кабинете модели (app/model/photos/page.tsx) и hero анкеты на мобиле.
 */
export function CatalogModelCard({
  model,
  canEdit = false,
  editHref,
}: {
  model: CatalogCardModel;
  canEdit?: boolean;
  editHref?: string;
}) {
  const router = useRouter();
  const [activeSegment, setActiveSegment] = useState<number | null>(null);
  const media = resolveMedia(model);
  const photos = media.filter((m) => m.fileType !== 'video');
  const videos = media.filter((m) => m.fileType === 'video');
  const firstPhoto = photos[0];

  const displayItem = activeSegment !== null && media.length > 0 ? media[activeSegment % media.length] : firstPhoto;
  const rawImage = publicMediaUrl(displayItem?.url ?? model.mainPhotoUrl ?? '');
  const profileHref = `/models/${model.slug || model.id}`;
  const pa = model.physicalAttributes;
  const fresh = isNewModel(model.createdAt);
  const photoTotal = Math.max(photos.length, model.photoCount ?? 0);

  return (
    <article
      onClick={() => router.push(profileHref)}
      className="pub-card pub-hover-gold group relative flex h-auto w-full cursor-pointer flex-col overflow-hidden rounded-[20px] shadow-[0_14px_36px_-22px_rgba(0,0,0,0.55)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_22px_44px_-20px_rgba(0,0,0,0.35)]"
    >
      {/* Шапка карточки: Имя, возраст + избранное */}
      <div className="flex h-[50px] shrink-0 items-center justify-between gap-2 px-4">
        <Link
          href={profileHref}
          className="pub-text pub-hover-text-gold min-w-0 flex-1 truncate font-body text-[19px] font-semibold tracking-tight transition-colors"
          title={pa?.age ? `${model.displayName}, ${pa.age}` : model.displayName}
        >
          {model.displayName}
          {pa?.age ? <span className="pub-text-2 font-normal">, {pa.age}</span> : null}
        </Link>
        <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {canEdit && editHref ? (
            <Link
              href={editHref}
              aria-label={`Редактировать профиль ${model.displayName}`}
              title="Правка"
              className="pub-border pub-gold inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors hover:opacity-80"
            >
              <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            </Link>
          ) : null}
          <ModelFavoriteButton
            slug={model.slug || model.id}
            displayName={model.displayName}
            modelId={model.id}
            allowGuest
            size="sm"
          />
        </div>
      </div>

      {/* Фото 3:4 (как в кабинете модели): фиксированное соотношение сторон, а не flex-1 внутри h-[440px] —
          иначе на узких мобильных колонках фото вытягивалось в 9:16 */}
      <div
        className="pub-surface-2 relative aspect-[3/4] w-full shrink-0 overflow-hidden"
        onMouseMove={(e) => {
          if (media.length <= 1) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const col = Math.min(2, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * 3)));
          const row = Math.min(2, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * 3)));
          setActiveSegment(row * 3 + col);
        }}
        onMouseLeave={() => setActiveSegment(null)}
      >
        <Link href={profileHref} className="absolute inset-0 z-[6] block" aria-label={`Открыть анкету ${model.displayName}`}>
          {rawImage ? (
            <Image
              src={rawImage}
              alt={model.displayName}
              fill
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 280px"
              unoptimized={isProxyUrl(rawImage)}
              onError={(e) => { e.currentTarget.style.opacity = '0'; }}
              className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="pub-surface-2 flex h-full w-full items-center justify-center text-5xl">
              <Image src="/placeholder-model.svg" alt="" fill className="object-cover opacity-80" />
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
        </Link>

        {/* Бейджи сверху */}
        <div className="pointer-events-none absolute left-2.5 top-2.5 z-10 flex flex-col items-start gap-1">
          {fresh ? (
            <span className="rounded bg-[#d4af37] px-1.5 py-0.5 font-body text-[10px] font-bold uppercase tracking-wide text-black">
              NEW
            </span>
          ) : null}
          {model.verificationStatus === 'verified' ? (
            <span
              className="rounded bg-black/65 px-1.5 py-0.5 font-body text-[10px] font-medium text-emerald-100 backdrop-blur-sm"
              title="Личность и фотографии проверены"
            >
              ✓ Проверена
            </span>
          ) : null}
          {model.activeBoostTier ? (
            <span
              className="rounded bg-[#d4af37] px-1.5 py-0.5 font-body text-[10px] font-bold uppercase tracking-wide text-black"
              title={model.activeBoostTier === 'home' ? 'Продвигается на главной и в каталоге' : 'Приоритетное размещение в каталоге'}
            >
              Топ
            </span>
          ) : null}
        </div>
        {model.eliteStatus ? (
          <span className="pointer-events-none absolute right-2.5 top-2.5 z-10 rounded border border-[#d4af37]/40 bg-black/65 px-1.5 py-0.5 font-body text-[10px] font-semibold uppercase tracking-wide text-[#f5e6b8] backdrop-blur-sm">
            Элитная
          </span>
        ) : null}

        {/* Цена слева внизу + счётчики фото/видео справа внизу */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-2 px-3 pb-2.5">
          <div className="flex shrink-0 items-baseline gap-1 whitespace-nowrap text-white">
            {model.rateHourly && Number(model.rateHourly) > 0 ? (
              <>
                <span className="font-display text-[14px] font-bold tabular-nums min-[420px]:text-[16px]">
                  {formatPrice(model.rateHourly)} ₽
                </span>
                <span className="font-body text-[10px] text-white/65 min-[420px]:text-[11px]">/ час</span>
              </>
            ) : (
              <span className="font-body text-xs text-white/75">Цена по запросу</span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {photoTotal > 0 ? (
              <span className="inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 font-body text-[10px] tabular-nums text-white/85 backdrop-blur-sm">
                <ImageIcon className="h-3 w-3" strokeWidth={2} aria-hidden />
                {photoTotal}
              </span>
            ) : null}
            {videos.length > 0 ? (
              <span className="inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 font-body text-[10px] tabular-nums text-white/85 backdrop-blur-sm">
                <Play className="h-3 w-3 fill-current" strokeWidth={0} aria-hidden />
                {videos.length}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Плашка статуса (аналог teal-полосы расписания у референса) */}
      <div className="pub-status-strip shrink-0 px-3 py-1.5 text-center">
        <div className="flex items-center justify-center gap-1.5 font-body text-[12px] font-medium">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${availabilityDot(model)} shadow-[0_0_6px] shadow-current`} />
          <span className="truncate">{availabilityLabel(model)}</span>
        </div>
      </div>

      {/* Подвал: тип анкеты + город */}
      <div className="flex h-[40px] shrink-0 items-center justify-between gap-2 px-4 text-[13px]">
        <span className="pub-gold shrink-0 font-body font-medium">частная</span>
        <span className="pub-text-muted min-w-0 truncate text-right font-body">
          {pa?.city || '—'}
        </span>
      </div>
    </article>
  );
}
