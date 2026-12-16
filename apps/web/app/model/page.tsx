'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  User, Calendar, CalendarClock, Images, Radio, Settings, AlertCircle, Loader2, Clock,
  XCircle, MessageSquare, Upload, CheckCircle2, X, FileText, Video, Wallet, Megaphone,
  BadgeCheck, ChevronRight, HelpCircle, ChevronDown, ChevronUp,
} from 'lucide-react';
import { api, resolveUploadMimeType, type BoostOverview, type ModelWallet, type PlacementOverview } from '@/lib/api-client';
import { ModelProfile } from '@/types/model';
import { AVAILABILITY_LABEL } from '@/lib/availability';
import { VideoGestureRecorder } from '@/components/VideoGestureRecorder';

import Image from 'next/image';
import { formatMoneyRu } from '@/lib/format-date';

const SECTIONS = [
  { href: '/model/profile', icon: User, title: 'Профиль', desc: 'Контакты, параметры, языки, ставки и программы' },
  { href: '/model/photos', icon: Images, title: 'Фото и видео', desc: 'Портфолио и главное фото анкеты' },
  { href: '/model/status', icon: Radio, title: 'Статус', desc: 'Доступность: онлайн / занята / офлайн' },
  { href: '/model/messages', icon: MessageSquare, title: 'Сообщения', desc: 'Переписка с клиентами' },
  { href: '/model/settings', icon: Settings, title: 'Настройки', desc: 'Сессии и безопасность' },
];

const AVAILABILITY_COLOR: Record<ModelProfile['availabilityStatus'], string> = {
  offline: 'mc-text-muted mc-pill mc-border',
  online: 'mc-ok-badge',
  in_shift: 'mc-info-badge',
  busy: 'mc-warn-badge',
};

const VERIFICATION_LABEL: Record<ModelProfile['verificationStatus'], string> = {
  verified: 'Проверена',
  pending: 'На проверке',
  video_required: 'Нужно видео',
  document_required: 'Нужны документы',
  rejected: 'Отклонена',
};

function formatRubles(kopecks: number): string {
  return formatMoneyRu(kopecks / 100);
}

function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ModelDashboardPage() {
  const [profile, setProfile] = useState<ModelProfile | null>(null);
  const [wallet, setWallet] = useState<ModelWallet | null>(null);
  const [placement, setPlacement] = useState<PlacementOverview | null>(null);
  const [boosts, setBoosts] = useState<BoostOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [verificationPhotoUrl, setVerificationPhotoUrl] = useState<string | null>(null);
  const [verificationVideoUrl, setVerificationVideoUrl] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const refreshVerificationPhoto = (modelId: string) => {
    api.getProfileMedia(modelId)
      .then((media) => {
        const verificationPhoto = media.find((m: any) => m.albumCategory === 'verified' && m.cdnUrl?.trim());
        setVerificationPhotoUrl(verificationPhoto?.cdnUrl ?? null);
      })
      .catch(() => {});
  };

  const refreshVerificationVideo = (modelId: string) => {
    api.getProfileMedia(modelId)
      .then((media) => {
        const verificationVideo = media.find((m: any) => m.albumCategory === 'verification_video' && m.cdnUrl?.trim());
        setVerificationVideoUrl(verificationVideo?.cdnUrl ?? null);
      })
      .catch(() => {});
  };

  useEffect(() => {
    api.getMyModelProfile()
      .then((p) => {
        setProfile(p);
        if (!p) return;
        refreshVerificationPhoto(p.id);
        refreshVerificationVideo(p.id);
      })
      .finally(() => setLoading(false));
    // Сводка по счету, показу и продвижению — независимо от статуса верификации.
    api.getMyWallet().then(setWallet).catch(() => {});
    api.getMyPlacement().then(setPlacement).catch(() => {});
    api.getMyBoosts().then(setBoosts).catch(() => {});
  }, []);

  /**
   * Верификационное фото — отдельная категория media (albumCategory: 'verified',
   * isPublicVisible: false), чтобы оно попадало модератору на проверку, но никогда
   * не показывалось в публичной галерее/каталоге и не становилось главным фото.
   */
  const uploadVerificationPhoto = async (file: File) => {
    if (!profile) return;
    setUploading(true);
    setUploadError(null);

    try {
      const mimeType = resolveUploadMimeType(file);
      const { uploadUrl, cdnUrl, mediaId } = await api.generatePresignedUrl({
        fileName: file.name,
        mimeType: mimeType as any,
        fileSize: file.size,
        modelId: profile.id,
      });
      await api.uploadToMinIO(uploadUrl, file, mimeType);
      await api.confirmUpload(mediaId, {
        cdnUrl,
        modelId: profile.id,
        metadata: { originalName: file.name },
        isPublicVisible: false,
        albumCategory: 'verified',
      });
      setVerificationPhotoUrl(cdnUrl);
    } catch (err: any) {
      setUploadError(err.message ?? 'Ошибка загрузки');
    }

    setUploading(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void uploadVerificationPhoto(file);
    e.target.value = '';
  };

  useEffect(() => {
    if (!lightboxUrl) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxUrl(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [lightboxUrl]);

  const activeBoost = boosts?.activeBoosts[0] ?? null;

  return (
    <div className="space-y-6">
      <ModelHelpBlock />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h1 className="mc-text break-words font-display text-2xl font-bold md:text-3xl">
            {loading ? 'Кабинет модели' : (profile?.displayName ?? 'Кабинет модели')}
          </h1>
          <p className="mc-text-muted mt-2 font-body text-sm">
            Баланс, размещение в каталоге, продвижение и верификация анкеты.
          </p>
        </div>

        {!loading && profile && (
          <span className={`inline-flex flex-shrink-0 self-start rounded-full border px-3 py-1 font-body text-xs font-medium ${AVAILABILITY_COLOR[profile.availabilityStatus]}`}>
            {AVAILABILITY_LABEL[profile.availabilityStatus]}
          </span>
        )}
      </div>

      {loading && (
        <div className="mc-text-muted flex items-center gap-2 font-body text-sm">
          <Loader2 className="h-4 w-4 animate-spin" />
          Загружаем профиль…
        </div>
      )}

      {!loading && !profile && (
        <div className="mc-warn-badge flex items-start gap-3 rounded-xl border p-4">
          <AlertCircle className="mc-warn mt-0.5 h-5 w-5 flex-shrink-0" />
          <div className="font-body text-sm">
            <p className="mc-warn font-medium">Анкета не привязана к аккаунту</p>
            <p className="mc-text-2 mt-0.5">
              Напишите в поддержку — поможем создать анкету и связать её с вашим аккаунтом.
            </p>
          </div>
        </div>
      )}

      {/* Сводка: баланс, размещение, продвижение, верификация */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          href="/model/wallet"
          icon={Wallet}
          label="Баланс"
          value={wallet ? `${formatRubles(wallet.balanceKopecks)} ₽` : '…'}
          hint={wallet && wallet.balanceKopecks < 30000 ? 'Меньше 300 ₽ — пополните счёт' : 'Пополнение с бонусом'}
          tone={wallet && wallet.balanceKopecks < 30000 ? 'warn' : 'default'}
        />
        <SummaryCard
          href="/model/placement"
          icon={CalendarClock}
          label="Размещение"
          value={placement?.isActiveNow ? 'Активно' : 'Не оплачено'}
          hint={
            placement?.isActiveNow && placement.activeSlotEndsAt
              ? `До ${formatShortDate(placement.activeSlotEndsAt)} МСК`
              : placement?.paidThroughAt
                ? `Оплачено до ${formatShortDate(placement.paidThroughAt)} МСК`
                : placement?.isPremium ? 'Премиум-тариф ×2' : '300 ₽/сутки или 500 ₽ за 24 ч'
          }
          tone={placement?.isActiveNow ? 'ok' : 'warn'}
        />
        <SummaryCard
          href="/model/boosts"
          icon={Megaphone}
          label="Продвижение"
          value={activeBoost ? (activeBoost.tier === 'home' ? 'Главная + частные' : 'Частные') : 'Не подключено'}
          hint={activeBoost ? `До ${formatShortDate(activeBoost.endsAt)} МСК` : 'Бусты на 3, 6 или 12 часов'}
          tone={activeBoost ? 'ok' : 'default'}
        />
        <SummaryCard
          href={profile?.verificationStatus === 'verified' ? '/model/profile' : '#verification'}
          icon={BadgeCheck}
          label="Верификация"
          value={profile ? VERIFICATION_LABEL[profile.verificationStatus] : '…'}
          hint={profile?.verificationStatus === 'verified' ? 'Анкета подтверждена' : 'Загрузить фото и видео ↓'}
          tone={profile?.verificationStatus === 'verified' ? 'ok' : profile?.verificationStatus === 'rejected' ? 'err' : 'warn'}
        />
      </div>

      <div id="verification" className="scroll-mt-6 space-y-5">
        {!loading && profile && profile.verificationStatus === 'rejected' && (
          <div className="mc-err-badge flex items-start gap-3 rounded-xl border p-4">
            <XCircle className="mc-err mt-0.5 h-5 w-5 flex-shrink-0" />
            <div className="font-body text-sm">
              <p className="mc-err font-medium">Анкета отклонена</p>
              <p className="mc-text-2 mt-0.5">
                Напишите в поддержку для уточнения причины и повторной подачи.
              </p>
            </div>
          </div>
        )}

        {!loading && profile && profile.verificationStatus !== 'verified' && profile.verificationStatus !== 'rejected' && (
          <div className="mc-card overflow-hidden rounded-2xl">
            <div className="mc-warn-badge flex items-center gap-3 border-b px-5 py-4">
              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-amber-400/15 mc-warn">
                <Clock className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="mc-text font-display text-sm font-semibold">Анкета на проверке</p>
                <p className="mc-text-muted mt-0.5 font-body text-xs">Нужно загрузить верификационное фото</p>
              </div>
            </div>

            <div className="space-y-5 p-5 font-body">
              <p className="mc-text-2 text-sm">
                Чтобы подтвердить, что фотографии принадлежат вам, загрузите верификационное фото — на нём одновременно должны быть хорошо видны:
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <RequirementItem icon={User} label="Ваше лицо" />
                <RequirementItem icon={FileText} label={<>Лист с надписью «My&nbsp;Muse»</>} />
                <RequirementItem icon={Calendar} label="Текущая дата" />
              </div>

              <p className="mc-text-muted text-xs">
                Фото должно быть чётким, без фильтров и обработки — надпись и дата должны хорошо читаться.
              </p>

              <div>
                <p className="mc-text-faint mb-2 font-display text-xs font-semibold uppercase tracking-wide">
                  Пример правильного фото
                </p>
                <div className="flex flex-wrap gap-3">
                  <Image unoptimized width={0} height={0}
                    src="/images/models/magnific_generate-a-verification-s_Doh5jdrpcl.jpg"
                    alt="Пример верификационного фото"
                    onClick={() => setLightboxUrl('/images/models/magnific_generate-a-verification-s_Doh5jdrpcl.jpg')}
                    className="mc-border h-20 w-20 flex-shrink-0 cursor-zoom-in rounded-lg border object-cover transition-opacity hover:opacity-80 sm:h-24 sm:w-24"
                  />
                  <Image unoptimized width={0} height={0}
                    src="/images/models/magnific_generate-a-verification-s_rgJ2WL5xtc.jpg"
                    alt="Пример верификационного фото"
                    onClick={() => setLightboxUrl('/images/models/magnific_generate-a-verification-s_rgJ2WL5xtc.jpg')}
                    className="mc-border h-20 w-20 flex-shrink-0 cursor-zoom-in rounded-lg border object-cover transition-opacity hover:opacity-80 sm:h-24 sm:w-24"
                  />
                </div>
              </div>

              <div className="mc-border border-t pt-5">
                <div className="flex flex-wrap items-center gap-3">
                  {verificationPhotoUrl && (
                    <Image unoptimized width={0} height={0}
                      src={verificationPhotoUrl}
                      alt="Загруженное верификационное фото"
                      onClick={() => setLightboxUrl(verificationPhotoUrl)}
                      className="mc-border h-20 w-20 flex-shrink-0 cursor-zoom-in rounded-lg border object-cover transition-opacity hover:opacity-80 sm:h-24 sm:w-24"
                    />
                  )}

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-4 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-[#c49a2b] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                    {uploading ? 'Загрузка…' : verificationPhotoUrl ? 'Загрузить другое фото' : 'Загрузить верификационное фото'}
                  </button>

                  {!uploading && verificationPhotoUrl && (
                    <span className="mc-ok inline-flex items-center gap-1.5 text-xs font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Фото загружено
                    </span>
                  )}

                  {uploadError && <span className="mc-err text-xs">{uploadError}</span>}
                </div>

                <p className="mc-text-muted mt-3 text-xs">
                  После загрузки фотографию проверит модератор. После успешной верификации анкета получит подтверждение и появится в каталоге (при активном размещении).
                </p>
              </div>
            </div>
          </div>
        )}

        {!loading && profile && profile.verificationStatus !== 'verified' && profile.verificationStatus !== 'rejected' && (
          <div className="mc-card overflow-hidden rounded-2xl">
            <div className="mc-warn-badge flex items-center gap-3 border-b px-5 py-4">
              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-amber-400/15 mc-warn">
                <Video className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="mc-text font-display text-sm font-semibold">Видео-подтверждение</p>
                <p className="mc-text-muted mt-0.5 font-body text-xs">Нужно записать видео с камеры</p>
              </div>
            </div>

            <div className="space-y-5 p-5 font-body">
              <p className="mc-text-2 text-sm">
                Запишите короткое видео прямо с камеры и повторите жест, который мы покажем — это подтверждает, что анкету ведёте именно вы.
              </p>

              {verificationVideoUrl ? (
                <div className="mc-border flex flex-wrap items-center gap-3 border-t pt-5">
                  <video src={verificationVideoUrl} controls className="mc-border h-40 w-auto max-w-full flex-shrink-0 rounded-lg border bg-black object-contain" />
                  <span className="mc-ok inline-flex items-center gap-1.5 text-xs font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Видео загружено
                  </span>
                </div>
              ) : (
                <VideoGestureRecorder modelId={profile.id} onUploaded={(url) => setVerificationVideoUrl(url)} />
              )}

              <p className="mc-text-muted text-xs">
                После загрузки видео проверит модератор вместе с остальной анкетой.
              </p>
            </div>
          </div>
        )}
      </div>

      {lightboxUrl && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Просмотр верификационного фото"
          data-qa-verification-lightbox
          className="fixed inset-0 z-[100] flex cursor-pointer items-center justify-center bg-black/70 p-4 sm:p-8"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Закрыть"
            className="fixed right-4 top-4 z-[101] flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <Image unoptimized width={0} height={0} style={{ width: 'auto', height: 'auto' }} src={lightboxUrl} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
        </div>,
        document.body,
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {SECTIONS.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="mc-card mc-hover-gold flex items-start gap-4 rounded-xl p-5 transition-colors"
          >
            <div className="mc-gold flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#d4af37]/10">
              <s.icon className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="mc-gold font-display text-base font-semibold">{s.title}</h2>
              <p className="mc-text-muted mt-0.5 font-body text-sm">{s.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

const HELP_STEPS: { title: string; text: string; href?: string; linkLabel?: string }[] = [
  {
    title: '1. Заполните анкету и добавьте фото',
    text: 'Укажите имя, параметры, город, ставки, программы и допуслуги. Загрузите чёткие фото — в каталоге они показываются в пропорции 3:4, как в вашем кабинете.',
    href: '/model/profile',
    linkLabel: 'Открыть профиль',
  },
  {
    title: '2. Пройдите верификацию',
    text: 'Загрузите селфи с листом «My Muse» и сегодняшней датой и запишите короткое видео с жестом. Модератор проверит анкету — без верификации размещение не оплачивается.',
  },
  {
    title: '3. Пополните баланс и оплатите размещение',
    text: 'Сутки показа стоят 300 ₽, либо купите пакет 24 часа за 500 ₽ и распределяйте часы по любым датам. Для Премиум (ставка от 15 000 ₽/час) размещение ×2. Без активного окна анкета скрыта из каталога.',
    href: '/model/placement',
    linkLabel: 'Оплатить размещение',
  },
  {
    title: '4. Продвигайте анкету и отвечайте на сообщения',
    text: 'Бусты на 3, 6 или 12 часов поднимают анкету в каталоге и выводят в «Топ анкеты» на главной. Клиенты пишут в разделе «Сообщения», вопросы по работе — в чат с администратором.',
    href: '/model/boosts',
    linkLabel: 'Продвинуть анкету',
  },
];

const HELP_COLLAPSED_KEY = 'mymuse_model_help_collapsed';

function ModelHelpBlock() {
  // При первом входе блок развёрнут; выбор «свернуть/развернуть» запоминается на устройстве.
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(HELP_COLLAPSED_KEY) === '1');
  }, []);

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem(HELP_COLLAPSED_KEY, next ? '1' : '0');
      return next;
    });
  };

  return (
    <section data-qa-model-help className="mc-hero overflow-hidden rounded-2xl">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!collapsed}
        data-qa-help-toggle
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors sm:px-5"
      >
        <span className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d4af37]/15 mc-gold">
            <HelpCircle className="h-4.5 w-4.5" />
          </span>
          <span>
            <span className="block font-display text-base font-semibold mc-text">Помощь</span>
            <span className="block font-body text-xs mc-text-muted">Как устроен кабинет и как появиться в каталоге</span>
          </span>
        </span>
        {collapsed ? <ChevronDown className="h-4 w-4 mc-text-muted" /> : <ChevronUp className="h-4 w-4 mc-text-muted" />}
      </button>

      {!collapsed ? (
        <div data-qa-help-body className="mc-border border-t px-4 py-4 sm:px-5">
          <ol className="grid gap-3 sm:grid-cols-2">
            {HELP_STEPS.map((step) => (
              <li key={step.title} className="mc-surface mc-border rounded-xl border p-3.5">
                <p className="font-body text-sm font-semibold mc-text">{step.title}</p>
                <p className="mt-1 font-body text-xs leading-relaxed mc-text-muted">{step.text}</p>
                {step.href ? (
                  <Link href={step.href} className="mt-2 inline-flex items-center gap-1 font-body text-xs font-semibold mc-gold hover:underline">
                    {step.linkLabel}
                    <ChevronRight className="h-3 w-3" />
                  </Link>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}

function SummaryCard({
  href,
  icon: Icon,
  label,
  value,
  hint,
  tone = 'default',
}: {
  href: string;
  icon: React.ElementType;
  label: string;
  value: string;
  hint: string;
  tone?: 'default' | 'ok' | 'warn' | 'err';
}) {
  const valueCls = tone === 'ok' ? 'mc-ok' : tone === 'warn' ? 'mc-warn' : tone === 'err' ? 'mc-err' : 'mc-text';
  return (
    <Link href={href} className="mc-card mc-hover-gold group flex flex-col rounded-xl p-4 transition-colors">
      <div className="mc-text-muted flex items-center justify-between gap-2 font-body text-xs">
        <span className="inline-flex items-center gap-1.5">
          <Icon className="mc-gold h-4 w-4" />
          {label}
        </span>
        <ChevronRight className="mc-text-faint h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
      </div>
      <p className={`mt-2 break-words font-display text-lg font-bold leading-snug ${valueCls}`}>{value}</p>
      <p className="mc-text-muted mt-1 font-body text-[11px] leading-relaxed">{hint}</p>
    </Link>
  );
}

function RequirementItem({ icon: Icon, label }: { icon: React.ElementType; label: React.ReactNode }) {
  return (
    <div className="mc-border mc-surface-2 flex items-center gap-2.5 rounded-lg border px-3 py-2.5">
      <div className="mc-gold flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#d4af37]/10">
        <Icon className="h-3.5 w-3.5" />
      </div>
      <span className="mc-text-2 text-sm">{label}</span>
    </div>
  );
}
