'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Crown, Image as ImageIcon, Pencil, Play, Star } from 'lucide-react';
import { ModelFavoriteButton } from '@/components/ModelFavoriteButton';
import { formatPrice } from '@/lib/format-price';
import { formatDateRu, formatTimeRu, mskDateInputValue } from '@/lib/format-date';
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
    district?: string;
    metro?: string;
  } | null;
  media?: CatalogCardMedia[];
  photos?: Array<{ id?: string; url: string; fileType?: string; isVisible?: boolean }>;
  /** Активный буст продвижения (E3): home — главная + каталог, catalog — приоритет в каталоге. */
  activeBoostTier?: 'catalog' | 'home' | null;
  /** Подписанный токен просмотра (TTL 1 час), выдаётся для активных анкет каталога. */
  viewToken?: string;
  /** Средний рейтинг одобренных отзывов (публичные выдачи каталога). */
  ratingAvg?: number | null;
  /** Число одобренных отзывов. */
  ratingCount?: number | null;
}

function isProxyUrl(url?: string): boolean {
  return !!url && (url.startsWith('/pic-proxy/') || url.startsWith('/img-proxy/'));
}

function formatNextAvailable(iso: string): string {
  const isToday = mskDateInputValue(iso) === mskDateInputValue();
  const time = formatTimeRu(iso);
  return isToday ? `с ${time}` : `с ${formatDateRu(iso, { day: '2-digit', month: '2-digit' })} ${time}`;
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
 * Компактная вертикальная карточка анкеты в едином стиле с TopModelCard:
 * шапка — только имя (возраст и параметры внизу, чтобы имя не обрезалось) →
 * фото 3:4 (Premium + счётчики слева внизу) → инфо-блок (цена, разделитель,
 * параметры в две строки, «частная · локация», статус + избранное справа внизу).
 *
 * Кроп фото: aspect-[3/4] + object-cover — держать в паритете с сеткой фото
 * в кабинете модели (components/model/ModelMediaManager.tsx) и hero анкеты на мобиле.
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
  const photoTotal = Math.max(photos.length, model.photoCount ?? 0);
  const isPremium = Boolean(model.eliteStatus) || Number(model.rateHourly ?? 0) >= 15000;
  const ratingBadge =
    model.ratingAvg && Number(model.ratingAvg) > 0 ? (
      <span className="ml-auto inline-flex shrink-0 items-center gap-1" title={`Рейтинг ${model.ratingAvg} из 5`}>
        <Star className="h-3 w-3 fill-[#d4af37] text-[#d4af37]" strokeWidth={0} aria-hidden />
        <span className="font-body text-[11px] font-semibold tabular-nums text-white/85">{Number(model.ratingAvg).toFixed(1)}</span>
      </span>
    ) : null;
  const locationLine = pa?.city || '';
  const paramsLine1 = [
    pa?.age ? `${pa.age} ${pluralRu(pa.age, ['год', 'года', 'лет'])}` : null,
    pa?.height ? `${pa.height} см` : null,
  ].filter(Boolean).join(' · ');
  const paramsLine2 = [
    pa?.weight ? `${pa.weight} кг` : null,
    pa?.bustSize ? `${pa.bustSize} размер` : null,
  ].filter(Boolean).join(' · ');
  const paramsFull = [paramsLine1, paramsLine2].filter(Boolean).join(' · ');

  return (
    <article
      onClick={() => router.push(profileHref)}
      className="pub-card pub-hover-gold group relative flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-xl transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-14px_rgba(0,0,0,0.35)]"
    >
      {/* Шапка: только имя — возраст и параметры вынесены в инфо-блок */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-1.5 px-3">
        <Link
          href={profileHref}
          className="pub-text pub-hover-text-gold min-w-0 flex-1 truncate font-display text-[15.5px] font-semibold tracking-tight transition-colors min-[380px]:text-[16.5px]"
          title={pa?.age ? `${model.displayName}, ${pa.age}` : model.displayName}
        >
          {model.displayName}
        </Link>
        {canEdit && editHref ? (
          <Link
            href={editHref}
            aria-label={`Редактировать профиль ${model.displayName}`}
            title="Правка"
            onClick={(e) => e.stopPropagation()}
            className="pub-border pub-gold inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors hover:opacity-80"
          >
            <Pencil className="h-3 w-3" strokeWidth={2} aria-hidden />
          </Link>
        ) : null}
      </div>

      {/* Фото 3:4 (как в кабинете модели): фиксированное соотношение сторон, а не flex-1 внутри h-[440px] */}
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
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 245px"
              unoptimized={isProxyUrl(rawImage)}
              onError={(e) => { e.currentTarget.style.opacity = '0'; }}
              className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="pub-surface-2 flex h-full w-full items-center justify-center text-5xl">
              <Image src="/placeholder-model.svg" alt="" fill className="object-cover opacity-80" />
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
        </Link>

        {/* Бейджи NEW и «Топ» не выводим: у новых и продвигаемых анкет свои отдельные блоки.
            Premium + счётчики фото/видео — в один ряд слева внизу, как в «Топ анкеты». */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-nowrap items-center gap-1 px-2 pb-2">
          {isPremium ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#d4af37] px-1.5 py-0.5 font-body text-[8px] font-bold uppercase tracking-wide text-black">
              <Crown className="h-2.5 w-2.5" strokeWidth={2.5} aria-hidden />
              Premium
            </span>
          ) : null}
          {photoTotal > 0 ? (
            <span className="inline-flex items-center gap-1 font-body text-[10.5px] font-medium tabular-nums text-white drop-shadow">
              <ImageIcon className="h-3 w-3" strokeWidth={2} aria-hidden />
              {photoTotal}
            </span>
          ) : null}
          {videos.length > 0 ? (
            <span className="inline-flex items-center gap-1 font-body text-[10.5px] font-medium tabular-nums text-white drop-shadow">
              <Play className="h-3 w-3 fill-current" strokeWidth={0} aria-hidden />
              {videos.length}
            </span>
          ) : null}
        </div>
      </div>

      {/* Инфо-блок в стиле «Топ анкеты»: цена → разделитель → параметры → тип/локация → статус + лайк */}
      <div className="flex min-w-0 flex-1 flex-col px-3 pb-2.5 pt-2">
        <div className="flex items-baseline gap-1 whitespace-nowrap">
          {model.rateHourly && Number(model.rateHourly) > 0 ? (
            <>
              <span className="pub-text font-display text-[15px] font-bold tabular-nums leading-none min-[380px]:text-[16px]">
                {formatPrice(model.rateHourly)}
              </span>
              <span className="pub-text-muted font-body text-[10.5px]">р./час</span>
            </>
          ) : (
            <span className="pub-text-muted font-body text-xs">Цена по запросу</span>
          )}
          {ratingBadge}
        </div>

        <div className="pub-divider my-1.5 h-px w-full" />

        {paramsLine1 || paramsLine2 ? (
          <div
            className="pub-text-2 font-body text-[11px] font-medium leading-[1.35] tabular-nums min-[380px]:text-[11.5px]"
            title={paramsFull}
          >
            {paramsLine1 ? <div className="truncate whitespace-nowrap">{paramsLine1}</div> : null}
            {paramsLine2 ? <div className="truncate whitespace-nowrap">{paramsLine2}</div> : null}
          </div>
        ) : null}

        <div className="mt-0.5 flex min-w-0 items-baseline gap-1 whitespace-nowrap font-body text-[10px] leading-[1.35]">
          <span className="pub-gold shrink-0 font-bold uppercase tracking-[0.04em]">частная</span>
          <span className="pub-text-muted min-w-0 truncate">{locationLine || 'Локация уточняется'}</span>
        </div>

        <div className="mt-auto flex items-center justify-between gap-1.5 pt-1.5">
          <div className="pub-text-2 flex min-w-0 items-center gap-1.5 font-body text-[10.5px]">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${availabilityDot(model)} shadow-[0_0_6px] shadow-current`} />
            <span className="truncate">{availabilityLabel(model)}</span>
          </div>
          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            <ModelFavoriteButton
              slug={model.slug || model.id}
              displayName={model.displayName}
              modelId={model.id}
              viewToken={model.viewToken}
              allowGuest
              size="sm"
              className="!h-7 !w-7"
            />
          </div>
        </div>
      </div>
    </article>
  );
}

/**
 * Горизонтальная карточка блока «Топ анкеты» (как list-girls-top у референса):
 * слева портрет 3:4 с избранным, счётчиками фото/видео и бейджем Premium;
 * справа на тёмной панели — имя/возраст, цена, разделитель, тип и локация/статус.
 */
function pluralRu(n: number, forms: [string, string, string]): string {
  const mod100 = Math.abs(n) % 100;
  const mod10 = mod100 % 10;
  if (mod100 > 10 && mod100 < 20) return forms[2];
  if (mod10 > 1 && mod10 < 5) return forms[1];
  if (mod10 === 1) return forms[0];
  return forms[2];
}

export function TopModelCard({ model }: { model: CatalogCardModel }) {
  const router = useRouter();
  const media = resolveMedia(model);
  const photos = media.filter((m) => m.fileType !== 'video');
  const videos = media.filter((m) => m.fileType === 'video');
  const firstPhoto = photos[0];

  const rawImage = publicMediaUrl(firstPhoto?.url ?? model.mainPhotoUrl ?? '');
  const profileHref = `/models/${model.slug || model.id}`;
  const pa = model.physicalAttributes;
  const photoTotal = Math.max(photos.length, model.photoCount ?? 0);
  const isPremium = Boolean(model.eliteStatus) || Number(model.rateHourly ?? 0) >= 15000;
  const ratingBadge =
    model.ratingAvg && Number(model.ratingAvg) > 0 ? (
      <span className="ml-auto inline-flex shrink-0 items-center gap-1" title={`Рейтинг ${model.ratingAvg} из 5`}>
        <Star className="h-3 w-3 fill-[#d4af37] text-[#d4af37]" strokeWidth={0} aria-hidden />
        <span className="font-body text-[11px] font-semibold tabular-nums text-white/85">{Number(model.ratingAvg).toFixed(1)}</span>
      </span>
    ) : null;
  const locationLine = [pa?.city, pa?.district || (pa?.metro ? `м. ${pa.metro}` : null)].filter(Boolean).join(' · ');
  const ageWord = pa?.age ? pluralRu(pa.age, ['год', 'года', 'лет']) : '';
  const paramsLine1 = [
    pa?.age ? `${pa.age} ${ageWord}` : null,
    pa?.height ? `${pa.height} см` : null,
  ].filter(Boolean).join(' · ');
  const paramsLine2 = [
    pa?.weight ? `${pa.weight} кг` : null,
    pa?.bustSize ? `${pa.bustSize} размер` : null,
  ].filter(Boolean).join(' · ');
  const paramsFull = [paramsLine1, paramsLine2].filter(Boolean).join(' · ');

  return (
    <article
      data-qa-top-card
      onClick={() => router.push(profileHref)}
      className="group relative flex w-full cursor-pointer overflow-hidden rounded-none bg-[#262626] shadow-[0_8px_24px_-12px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-12px_rgba(0,0,0,0.5)] md:rounded-xl"
    >
      {/* Фото слева: на мобиле 50% ширины карточки; на десктопе (lg) 65% = 325×433px */}
      <div className="relative aspect-[3/4] w-1/2 shrink-0 overflow-hidden bg-black/30 md:w-[44%] lg:w-[65%]">
        <Link href={profileHref} className="absolute inset-0 z-[5] block" aria-label={`Открыть анкету ${model.displayName}`}>
          {rawImage ? (
            <Image
              src={rawImage}
              alt={model.displayName}
              fill
              sizes="(max-width: 768px) 50vw, 325px"
              unoptimized={isProxyUrl(rawImage)}
              onError={(e) => { e.currentTarget.style.opacity = '0'; }}
              className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <Image src="/placeholder-model.svg" alt="" fill className="object-cover opacity-80" />
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
        </Link>

        {/* Premium и счётчики фото/видео — в один ряд слева внизу фото */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center gap-1.5 px-2 pb-2">
          {isPremium ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#d4af37] px-2 py-0.5 font-body text-[9px] font-bold uppercase tracking-wide text-black">
              <Crown className="h-2.5 w-2.5" strokeWidth={2.5} aria-hidden />
              Premium
            </span>
          ) : null}
          {photoTotal > 0 ? (
            <span className="inline-flex items-center gap-1 font-body text-[10.5px] font-medium tabular-nums text-white drop-shadow">
              <ImageIcon className="h-3 w-3" strokeWidth={2} aria-hidden />
              {photoTotal}
            </span>
          ) : null}
          {videos.length > 0 ? (
            <span className="inline-flex items-center gap-1 font-body text-[10.5px] font-medium tabular-nums text-white drop-shadow">
              <Play className="h-3 w-3 fill-current" strokeWidth={0} aria-hidden />
              {videos.length}
            </span>
          ) : null}
        </div>
      </div>

      {/* Инфо-панель справа */}
      <div className="flex min-w-0 flex-1 flex-col px-3 py-2.5 sm:px-4 sm:py-3.5 lg:px-3.5 lg:py-3">
        <Link
          href={profileHref}
          className="min-w-0 truncate font-display text-[16px] font-semibold leading-tight text-[#f0dfae] transition-colors hover:text-white min-[380px]:text-[17px] sm:text-[20px] lg:text-[18px]"
          title={pa?.age ? `${model.displayName}, ${pa.age}` : model.displayName}
        >
          {model.displayName}
        </Link>

        <div className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
          {model.rateHourly && Number(model.rateHourly) > 0 ? (
            <>
              <span className="font-display text-[17px] font-bold tabular-nums leading-none text-white min-[380px]:text-[18px] sm:text-[22px] lg:text-[20px]">
                {formatPrice(model.rateHourly)}
              </span>
              <span className="font-body text-[11px] text-white/55 sm:text-[13px] lg:text-[11px]">р./час</span>
            </>
          ) : (
            <span className="font-body text-xs text-white/70">Цена по запросу</span>
          )}
          {ratingBadge}
        </div>

        <div className="my-2 h-px w-full bg-white/10 sm:my-2.5 lg:my-2" />

        {paramsLine1 || paramsLine2 ? (
          <div
            className="font-body text-[11.5px] font-medium leading-snug tabular-nums text-white/90 sm:text-[12.5px] lg:text-[11.5px]"
            title={paramsFull}
          >
            {paramsLine1 ? <div className="truncate whitespace-nowrap">{paramsLine1}</div> : null}
            {paramsLine2 ? <div className="truncate whitespace-nowrap">{paramsLine2}</div> : null}
          </div>
        ) : null}
        <div className="mt-0.5 whitespace-nowrap font-body text-[11.5px] font-bold uppercase tracking-[0.04em] text-[#f0dfae] sm:text-[13px] lg:text-[11px]">
          частная модель
        </div>
        <div className="mt-0.5 truncate font-body text-[11px] text-white/65 sm:text-xs lg:text-[11px]">
          {locationLine || 'Локация уточняется'}
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-1.5">
          <div className="flex min-w-0 items-center gap-1.5 font-body text-[10.5px] text-white/80 sm:text-xs lg:text-[11px]">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${availabilityDot(model)} shadow-[0_0_6px] shadow-current`} />
            <span className="truncate">{availabilityLabel(model)}</span>
          </div>
          {/* Избранное — правый нижний угол всей карточки */}
          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            <ModelFavoriteButton
              slug={model.slug || model.id}
              displayName={model.displayName}
              modelId={model.id}
              viewToken={model.viewToken}
              allowGuest
              size="sm"
              className="border-white/25 bg-black/45 text-white hover:border-[#d4af37]/60"
            />
          </div>
        </div>
      </div>
    </article>
  );
}
