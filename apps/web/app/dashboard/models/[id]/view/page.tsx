/**
 * Просмотр анкеты модели в админке: галерея публичных медиа, параметры, ставки,
 * программы/допуслуги и контакты. Все запросы идут с JWT через api-client.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { useAuth } from '@/components/AuthProvider';
import { api } from '@/lib/api-client';
import { ShowcaseToggles, type ShowcaseFlag } from '@/components/dashboard/ShowcaseToggles';
import { publicMediaUrl } from '@/lib/public-media-url';
import { AVAILABILITY_CLIENT_LABEL, AVAILABILITY_DOT_COLOR, type AvailabilityStatus } from '@/lib/availability';
import {
  ArrowLeft,
  MapPin,
  Edit,
  Trash2,
  Eye,
  Loader2,
  CheckCircle2,
  Clock3,
  MessageSquare,
  Phone,
  Send,
  Play,
  User,
} from 'lucide-react';
import { formatDateRu, formatMoneyRu } from '@/lib/format-date';

interface ViewModel {
  id: string;
  userId?: string;
  displayName: string;
  slug: string;
  biography?: string | null;
  verificationStatus: string;
  isPublished: boolean;
  isFeaturedTop?: boolean;
  isFeaturedNew?: boolean;
  permanentPlacement?: boolean;
  availabilityStatus: string;
  physicalAttributes?: {
    age?: number;
    height?: number;
    weight?: number;
    bustSize?: number;
    bustType?: string;
    city?: string;
    district?: string;
    metro?: string;
  } | null;
  rateHourly?: string | number | null;
  rateOvernight?: string | number | null;
  mainPhotoUrl?: string | null;
  contactPhone?: string | null;
  contactWhatsapp?: string | null;
  contactTelegram?: string | null;
  contactMax?: string | null;
  contactEmail?: string | null;
  createdAt: string;
  updatedAt: string;
  programs?: Array<{
    id: string;
    kind: 'program' | 'addon';
    name: string;
    russianName?: string | null;
    price?: string | null;
    priceFrom?: boolean;
    priceLabel?: string | null;
    durationMinutes?: number | null;
    category?: string;
  }>;
}

interface ViewMedia {
  id: string;
  url?: string | null;
  publicUrl?: string | null;
  fileUrl?: string | null;
  fileType?: string;
  albumCategory?: string | null;
  moderationStatus?: string;
  isPublicVisible?: boolean;
  isMain?: boolean;
}

function mediaUrl(m: ViewMedia): string | null {
  const raw = m.url || m.publicUrl || m.fileUrl || '';
  return raw ? publicMediaUrl(raw) : null;
}

export default function AdminModelViewPage() {
  const router = useRouter();
  const params = useParams();
  const modelId = params?.id as string;
  const { user } = useAuth();
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const accent = L ? 'text-[#94700f]' : 'text-[#d4af37]';

  const [model, setModel] = useState<ViewModel | null>(null);
  const [media, setMedia] = useState<ViewMedia[]>([]);
  const [activeMedia, setActiveMedia] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [featuringFlag, setFeaturingFlag] = useState<ShowcaseFlag | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileData, mediaData] = await Promise.all([
        api.getModelById<ViewModel>(modelId),
        api.getProfileMedia(modelId).catch(() => []),
      ]);
      setModel(profileData);
      const list = (Array.isArray(mediaData) ? mediaData : []) as ViewMedia[];
      setMedia(list);
      const approvedPhotos = list.filter((m) =>
        m.fileType === 'photo' &&
        m.moderationStatus === 'approved' &&
        m.isPublicVisible !== false &&
        m.albumCategory !== 'verified',
      );
      const main = approvedPhotos.find((m) => m.isMain) || approvedPhotos[0];
      setActiveMedia(main ? mediaUrl(main) : (profileData.mainPhotoUrl ? publicMediaUrl(profileData.mainPhotoUrl) : null));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить анкету');
    } finally {
      setLoading(false);
    }
  }, [modelId]);

  useEffect(() => {
    void load();
  }, [load]);

  const gallery = useMemo(() => {
    const photos = media.filter((m) =>
      m.fileType === 'photo' &&
      m.moderationStatus === 'approved' &&
      m.isPublicVisible !== false &&
      m.albumCategory !== 'verified',
    );
    if (photos.length > 0) return photos;
    return model?.mainPhotoUrl ? [{ id: 'main', url: model.mainPhotoUrl, fileType: 'photo' } as ViewMedia] : [];
  }, [media, model]);

  const handleTogglePublish = async () => {
    if (!model) return;
    setToggling(true);
    try {
      const updated = await api.publishProfile(model.id, !model.isPublished);
      setModel((prev) => (prev ? { ...prev, isPublished: updated.isPublished } : prev));
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Не удалось изменить публикацию');
    } finally {
      setToggling(false);
    }
  };

  const handleToggleShowcase = async (flag: ShowcaseFlag) => {
    if (!model) return;
    const patch =
      flag === 'top'
        ? { top: !model.isFeaturedTop }
        : flag === 'fresh'
          ? { fresh: !model.isFeaturedNew }
          : { permanent: !model.permanentPlacement };
    setFeaturingFlag(flag);
    try {
      const updated = await api.setModelFeatured(model.id, patch);
      setModel((prev) =>
        prev
          ? { ...prev, isFeaturedTop: updated.isFeaturedTop, isFeaturedNew: updated.isFeaturedNew, permanentPlacement: updated.permanentPlacement }
          : prev,
      );
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Не удалось изменить настройки витрины');
    } finally {
      setFeaturingFlag(null);
    }
  };

  const handleDelete = async () => {
    if (!model || !confirm(`Удалить анкету «${model.displayName}»? Это действие необратимо.`)) return;
    setDeleting(true);
    try {
      await api.deleteModel(model.id);
      router.push('/dashboard/models/list');
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Не удалось удалить');
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className={`h-7 w-7 animate-spin ${accent}`} />
      </div>
    );
  }

  if (error || !model) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3">
        <p className={L ? 'text-sm text-[#b32d2e]' : 'text-sm text-red-400'}>{error || 'Модель не найдена'}</p>
        <Link href="/dashboard/models/list" className={t.link}>← Вернуться к списку моделей</Link>
      </div>
    );
  }

  const physical = model.physicalAttributes || {};
  const isPremium = Number(model.rateHourly ?? 0) >= 15000;
  const programs = (model.programs ?? []).filter((p) => p.kind === 'program');
  const addons = (model.programs ?? []).filter((p) => p.kind === 'addon');
  const statusKey = model.availabilityStatus as AvailabilityStatus;
  const canEdit = user?.role !== 'employee';

  const badge = (tone: 'green' | 'amber' | 'gray' | 'red') => {
    const map = {
      green: L ? 'border-[#059669]/30 bg-[#edfaef] text-[#047857]' : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
      amber: L ? 'border-[#d97706]/30 bg-[#fdf3d7] text-[#b45309]' : 'border-amber-500/25 bg-amber-500/10 text-amber-300',
      gray: L ? 'border-[#d6d3d1] bg-[#f6f2eb] text-[#57534e]' : 'border-white/10 bg-white/[0.05] text-gray-400',
      red: L ? 'border-[#dc2626]/30 bg-[#fef2f2] text-[#b91c1c]' : 'border-red-500/25 bg-red-500/10 text-red-400',
    };
    return `inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${map[tone]}`;
  };

  return (
    <div className={`pb-8 ${t.page}`} data-qa-admin-model-view>
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/models/list" className={`rounded-lg border p-2 transition-colors ${L ? 'border-[#e7e5e4] hover:bg-white' : 'border-white/[0.08] hover:bg-white/[0.05]'}`} title="К списку моделей">
            <ArrowLeft className={`h-4 w-4 ${t.muted}`} />
          </Link>
          <div>
            <h1 className={`text-xl font-bold ${L ? 'font-body font-semibold text-[#1b1712]' : 'font-display text-white'}`}>
              {model.displayName}{physical.age ? `, ${physical.age}` : ''}
            </h1>
            <p className={`text-xs ${t.muted}`}>@{model.slug} · просмотр анкеты в админке</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {model.slug ? (
            <a href={`/models/${model.slug}`} target="_blank" rel="noopener noreferrer" className={`${t.btnSecondary} px-3 py-1.5 text-xs`}>
              <Eye className="h-3.5 w-3.5" /> На сайте
            </a>
          ) : null}
          <Link href={`/dashboard/dialogs?with=${encodeURIComponent(model.userId ?? '')}`} className={`${t.btnSecondary} px-3 py-1.5 text-xs`}>
            <MessageSquare className="h-3.5 w-3.5" /> Написать
          </Link>
          {(user?.role === 'admin' || user?.role === 'moderator') ? (
            <ShowcaseToggles model={model} busy={featuringFlag} onToggle={(flag) => void handleToggleShowcase(flag)} />
          ) : null}
          {canEdit ? (
            <>
              <button type="button" disabled={toggling} onClick={() => void handleTogglePublish()} className={`${t.btnSecondary} px-3 py-1.5 text-xs`}>
                {toggling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                {model.isPublished ? 'Снять с публикации' : 'Опубликовать'}
              </button>
              <Link href={`/dashboard/models/${model.id}/edit`} className={`${t.btnPrimary} px-3 py-1.5 text-xs`}>
                <Edit className="h-3.5 w-3.5" /> Редактировать
              </Link>
              <button type="button" disabled={deleting} onClick={() => void handleDelete()} className={`${t.btnDanger} px-3 py-1.5 text-xs`}>
                {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Удалить
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Галерея */}
        <div className="lg:col-span-5">
          <div className={`${t.card} sticky top-20 overflow-hidden rounded-xl`}>
            <div className={`relative aspect-[3/4] ${L ? 'bg-[#f6f2eb]' : 'bg-[#0a0a0a]'}`}>
              {activeMedia ? (
                <Image unoptimized src={activeMedia} alt={model.displayName} fill className="object-cover" sizes="(max-width: 1024px) 100vw, 420px" />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <User className={`h-16 w-16 ${L ? 'text-[#c9c4bc]' : 'text-gray-700'}`} />
                </div>
              )}
              <div className="absolute bottom-3 left-3 inline-flex items-center gap-2 rounded-full bg-black/75 px-3 py-1 backdrop-blur">
                <span className={`h-2 w-2 rounded-full ${AVAILABILITY_DOT_COLOR[statusKey] ?? AVAILABILITY_DOT_COLOR.offline}`} />
                <span className="text-xs font-medium text-white">
                  {AVAILABILITY_CLIENT_LABEL[statusKey] ?? AVAILABILITY_CLIENT_LABEL.offline}
                </span>
              </div>
            </div>
            {gallery.length > 1 ? (
              <div className={`flex gap-2 overflow-x-auto border-t p-2.5 ${L ? 'border-[#e7e5e4]' : 'border-white/[0.06]'}`}>
                {gallery.map((m) => {
                  const url = mediaUrl(m);
                  if (!url) return null;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMedia(url)}
                      className={`relative h-16 w-12 shrink-0 overflow-hidden rounded border-2 transition-colors ${activeMedia === url ? 'border-[#d4af37]' : 'border-transparent opacity-70 hover:opacity-100'}`}
                    >
                      <Image unoptimized src={url} alt="" fill className="object-cover" sizes="48px" />
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className={`border-t px-4 py-2.5 text-center text-xs ${L ? 'border-[#e7e5e4]' : 'border-white/[0.06]'} ${t.muted}`}>
              {gallery.length} {gallery.length === 1 ? 'фото' : 'фото'} в публичной галерее
            </div>
          </div>
        </div>

        {/* Детали */}
        <div className="space-y-4 lg:col-span-7">
          <div className={`${t.card} rounded-xl p-5`}>
            <div className="flex flex-wrap gap-2">
              {model.verificationStatus === 'verified'
                ? <span className={badge('green')}><CheckCircle2 className="h-3.5 w-3.5" /> Проверена</span>
                : model.verificationStatus === 'rejected'
                  ? <span className={badge('red')}>Верификация отклонена</span>
                  : <span className={badge('amber')}><Clock3 className="h-3.5 w-3.5" /> На верификации</span>}
              <span className={badge(model.isPublished ? 'green' : 'gray')}>{model.isPublished ? 'Опубликована' : 'Черновик'}</span>
              {isPremium ? <span className={badge('amber')}>Премиум-ставка</span> : null}
            </div>

            <div className={`mt-4 grid grid-cols-2 gap-3 border-t pt-4 sm:grid-cols-4 ${L ? 'border-[#e7e5e4]' : 'border-white/[0.06]'}`}>
              <div>
                <div className={`text-[11px] ${t.muted}`}>Ставка / час</div>
                <div className={`mt-0.5 text-lg font-bold tabular-nums ${accent}`}>
                  {model.rateHourly ? `${formatMoneyRu(model.rateHourly)} ₽` : '—'}
                </div>
              </div>
              <div>
                <div className={`text-[11px] ${t.muted}`}>Рост / вес</div>
                <div className={`mt-0.5 text-sm font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                  {physical.height || '—'} см / {physical.weight || '—'} кг
                </div>
              </div>
              <div>
                <div className={`text-[11px] ${t.muted}`}>Грудь</div>
                <div className={`mt-0.5 text-sm font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                  {physical.bustSize ? `${physical.bustSize} (${physical.bustType === 'silicone' ? 'сил.' : 'нат.'})` : '—'}
                </div>
              </div>
              <div>
                <div className={`text-[11px] ${t.muted}`}>Город</div>
                <div className={`mt-0.5 flex items-center gap-1 text-sm font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                  <MapPin className={`h-3.5 w-3.5 ${t.muted}`} />
                  {[physical.city, physical.district].filter(Boolean).join(', ') || '—'}
                </div>
              </div>
            </div>
          </div>

          {model.biography ? (
            <div className={`${t.card} rounded-xl p-5`}>
              <h3 className={`mb-2 text-xs font-semibold uppercase tracking-wide ${t.muted}`}>О модели</h3>
              <p className={`whitespace-pre-line text-sm leading-relaxed ${L ? 'text-[#292524]' : 'text-gray-200'}`}>{model.biography}</p>
            </div>
          ) : null}

          <div className={`${t.card} rounded-xl p-5`}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className={`text-xs font-semibold uppercase tracking-wide ${t.muted}`}>Программы и дополнительные услуги</h3>
              {canEdit ? <Link href={`/dashboard/models/${model.id}/edit`} className={`text-xs ${t.link}`}>Изменить →</Link> : null}
            </div>
            {programs.length === 0 && addons.length === 0 ? (
              <p className={`text-sm ${t.muted}`}>Позиции пока не добавлены.</p>
            ) : (
              <div className="space-y-3">
                {[['Программы', programs], ['Дополнительные услуги', addons]].map(([title, list]) =>
                  (list as ViewModel['programs'] & {})?.length ? (
                    <div key={title as string}>
                      <div className={`mb-1.5 text-[11px] font-medium uppercase ${t.muted}`}>{title as string}</div>
                      <div className="space-y-1.5">
                        {(list as NonNullable<ViewModel['programs']>).map((p) => (
                          <div key={p.id} className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs ${L ? 'border-[#f0ede8] bg-[#fcfcfc]' : 'border-white/[0.05] bg-black/20'}`}>
                            <div className="min-w-0">
                              <span className={`font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>{p.russianName || p.name}</span>
                              {p.durationMinutes ? <span className={`ml-1.5 ${t.muted}`}>· {p.durationMinutes} мин</span> : null}
                            </div>
                            <span className={`shrink-0 font-medium tabular-nums ${accent}`}>
                              {p.priceLabel || (p.price ? `${p.priceFrom ? 'от ' : ''}${formatMoneyRu(p.price)} ₽` : 'По договорённости')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </div>

          <div className={`${t.card} rounded-xl p-5`}>
            <h3 className={`mb-3 text-xs font-semibold uppercase tracking-wide ${t.muted}`}>Контакты модели</h3>
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              {[
                { icon: Phone, label: 'Телефон', value: model.contactPhone },
                { icon: Send, label: 'Telegram', value: model.contactTelegram },
                { icon: MessageSquare, label: 'WhatsApp', value: model.contactWhatsapp },
                { icon: Send, label: 'MAX', value: model.contactMax },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} className={`flex items-center justify-between rounded-lg border px-3 py-2 ${L ? 'border-[#f0ede8]' : 'border-white/[0.05]'}`}>
                  <span className={`inline-flex items-center gap-1.5 ${t.muted}`}><Icon className="h-3.5 w-3.5" /> {label}</span>
                  <span className={`max-w-[160px] truncate font-medium ${value ? (L ? 'text-[#1b1712]' : 'text-white') : t.muted}`}>{value || 'не задан'}</span>
                </div>
              ))}
            </div>
            <div className={`mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-[11px] ${L ? 'border-[#e7e5e4]' : 'border-white/[0.06]'} ${t.muted}`}>
              <span>Создана: {formatDateRu(model.createdAt, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
              <span>Обновлена: {formatDateRu(model.updatedAt, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
              {media.some((m) => m.fileType === 'video') ? (
                <span className="inline-flex items-center gap-1"><Play className="h-3 w-3" /> {media.filter((m) => m.fileType === 'video').length} видео</span>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
