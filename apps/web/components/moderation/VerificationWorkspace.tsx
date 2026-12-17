'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleUserRound,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Video,
  X,
  EyeOff,
} from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { formatDateTimeRu } from '@/lib/format-date';
import {
  buildVerificationChecklist,
  isVerificationMedia,
  latestVerificationPhoto,
  latestVerificationVideo,
  relativeTimeRu,
  VERIFICATION_REJECT_REASONS,
  type ModerationMediaItem,
} from '@/lib/moderation-reasons';
import type { ProfileDecision } from '@/lib/profile-moderation-cascade';
import { RejectReasonPicker } from './RejectReasonPicker';
import { MediaLightbox } from './MediaLightbox';

export interface VerificationProfile {
  id: string;
  displayName: string;
  slug: string;
  verificationStatus: string;
  createdAt: string;
  mainPhotoUrl?: string | null;
  isPublished?: boolean;
  userLogin?: string | null;
  physicalAttributes?: { age?: number; city?: string; district?: string } | null;
}

/**
 * Экран верификации «мастер–деталь»: слева очередь анкет с прогрессом комплекта,
 * справа крупные фото и видео с жестом рядом, чек-лист и решение без смены вкладок.
 */
export function VerificationWorkspace({
  profiles,
  media,
  busyId,
  onDecideProfile,
  onDecideMedia,
}: {
  profiles: VerificationProfile[];
  media: ModerationMediaItem[];
  busyId: string | null;
  onDecideProfile: (p: VerificationProfile, decision: ProfileDecision, reason?: string, hideContacts?: boolean) => Promise<void>;
  onDecideMedia: (m: ModerationMediaItem, decision: 'approved' | 'rejected', reason?: string) => Promise<void>;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [readyOnly, setReadyOnly] = useState(false);
  const [showReject, setShowReject] = useState(false);
  const [faceMatch, setFaceMatch] = useState<Record<string, boolean>>({});
  const [hideContactsOnApprove, setHideContactsOnApprove] = useState(true);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const pendingAdvanceRef = useRef<string | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [panelHeight, setPanelHeight] = useState<number | null>(null);

  // Панели занимают ровно оставшееся до низа viewport место — кнопки решения всегда на экране.
  useEffect(() => {
    const update = () => {
      if (window.innerWidth < 1024 || !workspaceRef.current) {
        setPanelHeight(null);
        return;
      }
      const top = workspaceRef.current.getBoundingClientRect().top;
      setPanelHeight(Math.max(440, Math.floor(window.innerHeight - top - 24)));
    };
    update();
    window.addEventListener('resize', update);
    const ro = new ResizeObserver(update);
    if (workspaceRef.current) ro.observe(workspaceRef.current);
    return () => {
      window.removeEventListener('resize', update);
      ro.disconnect();
    };
  }, []);

  const itemsWithChecklist = useMemo(
    () =>
      profiles.map((p) => ({
        profile: p,
        checklist: buildVerificationChecklist(p.id, media),
      })),
    [profiles, media],
  );

  const visibleItems = useMemo(
    () => (readyOnly ? itemsWithChecklist.filter((i) => i.checklist.ready) : itemsWithChecklist),
    [itemsWithChecklist, readyOnly],
  );

  // Автопереход к следующей анкете после решения по текущей.
  useEffect(() => {
    const pendingId = pendingAdvanceRef.current;
    if (!pendingId) return;
    pendingAdvanceRef.current = null;
    const idx = itemsWithChecklist.findIndex((i) => i.profile.id === pendingId);
    const next =
      itemsWithChecklist[idx + 1] ??
      itemsWithChecklist[idx - 1] ??
      visibleItems[0] ??
      itemsWithChecklist[0];
    setSelectedId(next?.profile.id ?? null);
    setShowReject(false);
  }, [itemsWithChecklist, visibleItems]);

  // Если выбранная анкета исчезла из выборки (например, при включении «Только готовые»), выбираем первую видимую.
  useEffect(() => {
    if (visibleItems.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (!selectedId || !visibleItems.some((i) => i.profile.id === selectedId)) {
      setSelectedId(visibleItems[0].profile.id);
      setShowReject(false);
    }
  }, [visibleItems, selectedId]);

  const selectedIndex = visibleItems.findIndex((i) => i.profile.id === selectedId);
  const selected = selectedIndex >= 0 ? visibleItems[selectedIndex].profile : null;
  const ownMedia = useMemo(
    () => (selected ? media.filter((m) => m.modelId === selected.id) : []),
    [media, selected],
  );
  const verifPhoto = latestVerificationPhoto(ownMedia);
  const verifVideo = latestVerificationVideo(ownMedia);
  const portfolio = ownMedia.filter((m) => !isVerificationMedia(m));
  const checklist = selected ? buildVerificationChecklist(selected.id, media) : null;

  // Листаемые в лайтбоксе элементы: селфи → портфолио.
  const lightboxItems = useMemo(() => {
    const list: ModerationMediaItem[] = [];
    if (verifPhoto) list.push(verifPhoto);
    for (const m of portfolio) if (m.fileType === 'photo') list.push(m);
    return list;
  }, [verifPhoto, portfolio]);

  const moveSelection = useCallback(
    (delta: number) => {
      if (visibleItems.length === 0) return;
      const nextIdx = Math.min(visibleItems.length - 1, Math.max(0, (selectedIndex < 0 ? 0 : selectedIndex) + delta));
      setSelectedId(visibleItems[nextIdx].profile.id);
      setShowReject(false);
    },
    [visibleItems, selectedIndex],
  );

  // Клавиатура: ↑/↓ переключают анкету (когда не открыт лайтбокс и фокус не в поле ввода).
  useEffect(() => {
    if (lightboxIndex !== null) return;
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        moveSelection(1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        moveSelection(-1);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [lightboxIndex, moveSelection]);

  const decide = async (p: VerificationProfile, decision: ProfileDecision, reason?: string) => {
    pendingAdvanceRef.current = p.id;
    await onDecideProfile(p, decision, reason, decision === 'verified' ? hideContactsOnApprove : undefined);
  };

  const mutedText = L ? 'text-[#57534e]' : 'text-[#a8a29e]';
  const accentText = L ? 'text-[#94700f]' : 'text-[#d4af37]';

  if (profiles.length === 0) {
    return (
      <div className={`${t.card} flex flex-col items-center justify-center gap-3 px-6 py-16 text-center`}>
        <CheckCircle2 className={`h-10 w-10 ${L ? 'text-emerald-600' : 'text-emerald-400'}`} />
        <p className={`font-display text-base font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
          Очередь верификации пуста
        </p>
        <p className={`max-w-md text-sm ${mutedText}`}>
          Все анкеты с загруженными верификационными фото и видео проверены. Новые заявки появятся здесь автоматически.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={workspaceRef}
      style={panelHeight ? { height: panelHeight, flex: 'none' } : undefined}
      className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]"
      data-qa="verification-workspace"
    >
      {/* Мастер: очередь анкет */}
      <aside className={`${t.card} flex min-h-0 flex-col overflow-hidden lg:min-h-[440px]`}>
        <div className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3 ${L ? 'border-[#e7e5e4]' : 'border-white/[0.08]'}`}>
          <span className={`text-xs font-bold uppercase tracking-wide ${L ? 'text-[#1b1712]' : 'text-white'}`}>
            Анкеты ({profiles.length})
          </span>
          <label className={`flex cursor-pointer items-center gap-1.5 text-[11px] ${mutedText}`}>
            <input
              type="checkbox"
              checked={readyOnly}
              onChange={(e) => setReadyOnly(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#d4af37]"
            />
            Готовые
          </label>
        </div>
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-2">
          {visibleItems.length === 0 ? (
            <p className={`px-2 py-4 text-xs ${mutedText}`}>Нет анкет с полным комплектом фото + видео.</p>
          ) : (
            visibleItems.map(({ profile: p, checklist: c }) => {
              const active = p.id === selectedId;
              const city = p.physicalAttributes?.city;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(p.id);
                    setShowReject(false);
                  }}
                  className={`w-full rounded-lg border p-2.5 text-left transition-colors ${
                    active
                      ? L
                        ? 'border-[#d4af37] bg-[#fdfaf2] shadow-sm'
                        : 'border-[#d4af37]/70 bg-[#d4af37]/[0.08]'
                      : L
                        ? 'border-transparent hover:bg-[#faf8f4]'
                        : 'border-transparent hover:bg-white/[0.03]'
                  }`}
                  data-qa={`verification-queue-item-${p.id}`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className={`relative h-11 w-11 shrink-0 overflow-hidden rounded-lg ${L ? 'bg-[#f5f2ec]' : 'bg-black/40'}`}>
                      {p.mainPhotoUrl ? (
                        <Image src={p.mainPhotoUrl} alt="" fill unoptimized className="object-cover" sizes="44px" />
                      ) : (
                        <div className={`flex h-full w-full items-center justify-center ${mutedText}`}>
                          <CircleUserRound className="h-5 w-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className={`truncate text-sm font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                          {p.displayName}
                          {p.physicalAttributes?.age ? `, ${p.physicalAttributes.age}` : ''}
                        </span>
                        <ChevronRight className={`h-3.5 w-3.5 shrink-0 ${active ? accentText : mutedText}`} />
                      </div>
                      <p className={`mt-0.5 truncate text-[11px] ${mutedText}`}>
                        {city || 'Город не указан'} · {relativeTimeRu(p.createdAt)}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        <ChecklistPill ok={c.hasPhoto} label="Фото" L={L} />
                        <ChecklistPill ok={c.hasVideo} label="Видео" L={L} />
                        {c.portfolioCount > 0 ? (
                          <span className={`rounded px-1.5 py-0.5 text-[10px] ${L ? 'bg-[#f5f2ec] text-[#57534e]' : 'bg-white/10 text-gray-300'}`}>
                            +{c.portfolioCount} медиа
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
        <div className={`hidden shrink-0 border-t px-3 py-2 text-[10px] lg:block ${L ? 'border-[#e7e5e4] text-[#78716c]' : 'border-white/[0.08] text-[#a8a29e]'}`}>
          ↑ / ↓ — переключать анкеты
        </div>
      </aside>

      {/* Деталь: просмотр и решение */}
      <section className={`${t.card} flex min-h-0 flex-col overflow-hidden lg:min-h-[440px]`}>
        {selected && checklist ? (
          <>
            <header className={`shrink-0 border-b px-4 py-3 sm:px-5 ${L ? 'border-[#e7e5e4]' : 'border-white/[0.08]'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className={`font-display text-lg font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                      {selected.displayName}
                    </h2>
                    <span className={`inline-flex items-center gap-1 text-xs ${mutedText}`}>
                      <MapPin className="h-3 w-3" />
                      {[selected.physicalAttributes?.city, selected.physicalAttributes?.district].filter(Boolean).join(' · ') || 'Город не указан'}
                    </span>
                  </div>
                  <p className={`mt-0.5 text-xs ${mutedText}`}>
                    {selected.userLogin ? `Логин: ${selected.userLogin} · ` : ''}
                    В очереди с {formatDateTimeRu(selected.createdAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    {selected.isPublished ? ' · Анкета опубликована' : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-xs">
                  <Link href={`/dashboard/models/${selected.id}/edit`} className={`inline-flex items-center gap-1 ${t.link}`}>
                    <ExternalLink className="h-3.5 w-3.5" />
                    Анкета
                  </Link>
                  <Link href={`/dashboard/models/${selected.id}/photos`} className={`inline-flex items-center gap-1 ${t.link}`}>
                    <ImageIcon className="h-3.5 w-3.5" />
                    Все медиа
                  </Link>
                </div>
              </div>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {/* Чек-лист проверки */}
              <div className={`grid grid-cols-1 gap-2 rounded-lg border p-3 sm:grid-cols-3 ${L ? 'border-[#e7e5e4] bg-[#faf8f4]' : 'border-white/[0.08] bg-black/20'}`}>
                <CheckRow ok={checklist.hasPhoto} label="Селфи с листом и датой" L={L} />
                <CheckRow ok={checklist.hasVideo} label="Видео с заданным жестом" L={L} />
                <button
                  type="button"
                  onClick={() => setFaceMatch((prev) => ({ ...prev, [selected.id]: !prev[selected.id] }))}
                  className="text-left"
                >
                  <CheckRow ok={!!faceMatch[selected.id]} label="Лицо совпадает с анкетой" L={L} hint="отметить" />
                </button>
              </div>

              {!checklist.ready ? (
                <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${L ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-amber-400/25 bg-amber-400/10 text-amber-200'}`}>
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Комплект неполный: {[!checklist.hasPhoto && 'нет селфи с листом', !checklist.hasVideo && 'нет видео с жестом'].filter(Boolean).join(' и ')}.
                    Самостоятельную анкету без обоих материалов подтвердить нельзя — можно отклонить с причиной.
                  </span>
                </div>
              ) : null}

              {/* Крупный просмотр фото и видео рядом */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <p className={`mb-2 flex items-center gap-1.5 text-xs font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                    <ImageIcon className={`h-3.5 w-3.5 ${accentText}`} />
                    Верификационное фото
                    {verifPhoto ? <span className={`font-normal ${mutedText}`}>· клик — полный размер</span> : null}
                  </p>
                  {verifPhoto?.cdnUrl ? (
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(0)}
                      className="group relative block h-[300px] w-full overflow-hidden rounded-lg border border-black/20 bg-black/60 sm:h-[380px] lg:h-[min(46vh,440px)]"
                    >
                      <Image
                        src={verifPhoto.cdnUrl}
                        alt="Верификационное фото"
                        fill
                        unoptimized
                        className="object-contain"
                        sizes="(max-width: 768px) 100vw, 50vw"
                      />
                    </button>
                  ) : (
                    <EmptyMediaPlaceholder icon={<ImageIcon className="h-8 w-8" />} text="Фото с листом не загружено" L={L} />
                  )}
                </div>

                <div>
                  <p className={`mb-2 flex items-center gap-1.5 text-xs font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                    <Video className={`h-3.5 w-3.5 ${accentText}`} />
                    Видео-верификация
                  </p>
                  {verifVideo ? (
                    <div className="space-y-2">
                      {verifVideo.metadata?.gesture ? (
                        <div className={`rounded-lg border px-3 py-2 text-sm ${L ? 'border-[#d4af37]/40 bg-[#fdfaf2] text-[#1b1712]' : 'border-[#d4af37]/30 bg-[#d4af37]/[0.08] text-white'}`}>
                          <span className={`mr-1.5 text-[10px] font-bold uppercase tracking-wide ${accentText}`}>Жест:</span>
                          {verifVideo.metadata.gesture}
                        </div>
                      ) : (
                        <p className={`text-xs ${mutedText}`}>Жест не задан (видео загружено файлом).</p>
                      )}
                      {verifVideo.cdnUrl ? (
                        <video
                          src={verifVideo.cdnUrl}
                          controls
                          className="h-[240px] w-full rounded-lg border border-black/20 bg-black object-contain sm:h-[300px] lg:h-[min(38vh,370px)]"
                        />
                      ) : null}
                    </div>
                  ) : (
                    <EmptyMediaPlaceholder icon={<Video className="h-8 w-8" />} text="Видео с жестом не загружено" L={L} />
                  )}
                </div>
              </div>

              {/* Портфолио этой же анкеты, ожидающее модерации */}
              {portfolio.length > 0 ? (
                <div>
                  <p className={`mb-2 text-xs font-semibold uppercase tracking-wide ${mutedText}`}>
                    Медиа анкеты на проверке ({portfolio.length})
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {portfolio.map((m) => {
                      const photoIdx = lightboxItems.findIndex((x) => x.id === m.id);
                      return (
                        <div key={m.id} className={`w-[104px] overflow-hidden rounded-lg border ${L ? 'border-[#e7e5e4]' : 'border-white/[0.08]'}`}>
                          {m.fileType === 'photo' && m.cdnUrl ? (
                            <button type="button" onClick={() => setLightboxIndex(photoIdx)} className="relative block h-24 w-full bg-black/40">
                              <Image src={m.cdnUrl} alt="" fill unoptimized className="object-cover" sizes="104px" />
                            </button>
                          ) : (
                            <video src={m.cdnUrl ?? undefined} className="h-24 w-full bg-black object-contain" />
                          )}
                          <div className="flex">
                            <button
                              type="button"
                              disabled={busyId === `m-${m.id}`}
                              onClick={() => onDecideMedia(m, 'approved')}
                              aria-label="Одобрить медиа"
                              className={`flex h-8 flex-1 items-center justify-center border-r ${L ? 'border-[#e7e5e4] text-emerald-700 hover:bg-emerald-50' : 'border-white/[0.08] text-emerald-400 hover:bg-emerald-500/10'}`}
                            >
                              {busyId === `m-${m.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-4 w-4" />}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `m-${m.id}`}
                              onClick={() => onDecideMedia(m, 'rejected', 'Не прошло проверку вместе с анкетой')}
                              aria-label="Отклонить медиа"
                              className={`flex h-8 flex-1 items-center justify-center ${L ? 'text-red-600 hover:bg-red-50' : 'text-red-400 hover:bg-red-500/10'}`}
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Панель решения */}
            <footer className={`shrink-0 border-t p-4 sm:px-5 ${L ? 'border-[#e7e5e4] bg-[#fcfcfc]' : 'border-white/[0.08] bg-[#141312]'}`}>
              {showReject ? (
                <RejectReasonPicker
                  reasons={VERIFICATION_REJECT_REASONS}
                  busy={busyId === `p-${selected.id}`}
                  title="Почему отклоняем верификацию? Причина будет видна модели в кабинете."
                  onCancel={() => setShowReject(false)}
                  onConfirm={(reason) => decide(selected, 'rejected', reason)}
                />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1.5">
                    <label className={`flex cursor-pointer items-center gap-2 text-xs font-medium ${L ? 'text-[#292524]' : 'text-gray-200'}`}>
                      <input
                        type="checkbox"
                        checked={hideContactsOnApprove}
                        onChange={(e) => setHideContactsOnApprove(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#d4af37]"
                        data-qa="verify-hide-contacts"
                      />
                      <EyeOff className={`h-3.5 w-3.5 ${accentText}`} />
                      Анкета на сайте без контактов
                    </label>
                    <p className={`text-[11px] ${mutedText}`}>
                      {hideContactsOnApprove
                        ? 'Анкета сразу появится на сайте, но кнопки Telegram и WhatsApp будут скрыты до ручного открытия.'
                        : `Контакты будут открыты сразу. ${portfolio.length > 0 ? `Ожидающие файлы (${portfolio.length}) принимаются автоматически.` : ''}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      disabled={busyId === `p-${selected.id}`}
                      onClick={() => setShowReject(true)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50 ${
                        L
                          ? 'border-red-300 bg-white text-red-600 hover:bg-red-50'
                          : 'border-red-500/30 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                      }`}
                    >
                      <X className="h-4 w-4" />
                      Отклонить
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `p-${selected.id}`}
                      onClick={() => decide(selected, 'verified')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                      data-qa="verify-approve"
                    >
                      {busyId === `p-${selected.id}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                      Подтвердить верификацию
                    </button>
                  </div>
                </div>
              )}
            </footer>
          </>
        ) : (
          <div className={`flex flex-1 items-center justify-center p-8 text-sm ${mutedText}`}>
            Выберите анкету из списка слева
          </div>
        )}
      </section>

      {lightboxIndex !== null ? (
        <MediaLightbox
          items={lightboxItems}
          index={lightboxIndex}
          busy={!!busyId}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
          onApprove={async (item) => {
            await onDecideMedia(item, 'approved');
            if (lightboxIndex >= lightboxItems.length - 1) setLightboxIndex(null);
          }}
          onReject={(item) => {
            setLightboxIndex(null);
            onDecideMedia(item, 'rejected', 'Не соответствует правилам площадки');
          }}
        />
      ) : null}
    </div>
  );
}

function ChecklistPill({ ok, label, L }: { ok: boolean; label: string; L: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
        ok
          ? L
            ? 'bg-emerald-100 text-emerald-700'
            : 'bg-emerald-500/15 text-emerald-300'
          : L
            ? 'bg-[#f5f2ec] text-[#78716c]'
            : 'bg-white/[0.06] text-[#a8a29e]'
      }`}
    >
      {ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
      {label}
    </span>
  );
}

function CheckRow({ ok, label, L, hint }: { ok: boolean; label: string; L: boolean; hint?: string }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
          ok
            ? L
              ? 'bg-emerald-600 text-white'
              : 'bg-emerald-500/80 text-white'
            : L
              ? 'border border-[#d6d3d1] bg-white text-[#a8a29e]'
              : 'border border-white/15 bg-white/5 text-[#a8a29e]'
        }`}
      >
        {ok ? <Check className="h-3 w-3" strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      </span>
      <span className={`text-xs ${L ? 'text-[#292524]' : 'text-gray-200'}`}>{label}</span>
      {hint ? <span className={`ml-auto text-[10px] ${L ? 'text-[#78716c]' : 'text-[#a8a29e]'}`}>{hint}</span> : null}
    </div>
  );
}

function EmptyMediaPlaceholder({ icon, text, L }: { icon: React.ReactNode; text: string; L: boolean }) {
  return (
    <div
      className={`flex h-[220px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed ${
        L ? 'border-[#d6d3d1] bg-[#faf8f4] text-[#78716c]' : 'border-white/10 bg-black/20 text-[#a8a29e]'
      }`}
    >
      {icon}
      <span className="text-xs">{text}</span>
    </div>
  );
}
