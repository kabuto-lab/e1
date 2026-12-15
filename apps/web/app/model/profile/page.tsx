'use client';

import { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createProfileSchema, type CreateProfileInput } from '@/lib/validations';
import { api, type ModelProgramEditorState } from '@/lib/api-client';
import { SelectDropdown } from '@/components/SelectDropdown';
import { buildCityOptions } from '@/lib/cities';
import { NumberStepperInput } from '@/components/NumberStepperInput';
import Link from 'next/link';
import { Check, AlertCircle, ChevronLeft, ChevronRight, Loader2, X, Plus, Mail, Phone, Send, MessageCircle, AtSign } from 'lucide-react';
import { ModelProfile } from '@/types/model';
import { ModelMediaManager } from '@/components/model/ModelMediaManager';
import { ModelProgramsEditor, type ModelProgramsEditorController } from '@/components/model/ModelProgramsEditor';
import { ModelVerificationCard } from '@/components/model/ModelVerificationCard';
import { buildEditorPrograms, buildSyncPayload, createCustomProgram, type EditorProgram } from '@/lib/model-programs-editor';

const LABEL = 'mc-label mb-1.5 block font-body text-[11px] font-medium uppercase tracking-wide';
const INPUT = 'mc-input w-full rounded-lg px-3 py-2.5 font-body text-sm transition-colors';

const BODY_TYPES = [
  { value: 'slim', label: 'Стройная' },
  { value: 'normal', label: 'Нормальная' },
  { value: 'curvy', label: 'Аппетитная' },
];
const COMMON_LANGUAGES = ['Русский', 'English', 'Deutsch', 'Français', 'Español', 'Italiano', '中文', 'العربية'];

const VERIFICATION_LABEL: Record<string, string> = {
  pending: 'На проверке',
  video_required: 'Нужно видео',
  document_required: 'Нужен документ',
  verified: 'Верифицирована',
  rejected: 'Отказано',
};
const VERIFICATION_COLOR: Record<string, string> = {
  pending: 'mc-warn-badge',
  video_required: 'mc-info-badge',
  document_required: 'mc-info-badge',
  verified: 'mc-ok-badge',
  rejected: 'mc-err-badge',
};

const STEPS = [
  { id: 'contacts', label: 'Контакты', title: 'Контакты для связи' },
  { id: 'photos', label: 'Фото', title: 'Фото и видео' },
  { id: 'main', label: 'Основное', title: 'Основная информация и языки' },
  { id: 'params', label: 'Параметры', title: 'Параметры и город' },
  { id: 'rates', label: 'Расценки', title: 'Расценки' },
  { id: 'programs', label: 'Программы', title: 'Программы и услуги' },
  { id: 'verification', label: 'Верификация', title: 'Верификация личности' },
] as const;

type ContactField = 'contactPhone' | 'contactEmail' | 'contactTelegram' | 'contactWhatsapp' | 'contactMax';
type ContactsState = Record<ContactField, string>;

function TagInput({
  tags,
  onChange,
  placeholder,
  suggestions,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
  suggestions?: string[];
}) {
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const addTag = (val: string) => {
    const v = val.trim();
    if (v && !tags.includes(v)) onChange([...tags, v]);
    setInput('');
  };

  return (
    <div className="space-y-2">
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => (
            <span
              key={t}
              className="mc-gold inline-flex items-center gap-1 rounded-full border border-[#d4af37]/25 bg-[#d4af37]/10 px-2.5 py-0.5 font-body text-xs"
            >
              {t}
              <button
                type="button"
                onClick={() => onChange(tags.filter((x) => x !== t))}
                className="opacity-60 transition-opacity hover:opacity-100"
                aria-label={`Удалить ${t}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addTag(input);
            }
          }}
          placeholder={placeholder ?? 'Введите и нажмите Enter'}
          className={INPUT + ' flex-1'}
        />
        <button
          type="button"
          onClick={() => addTag(input)}
          disabled={!input.trim()}
          className="mc-border mc-text-muted mc-hover-gold mc-hover-gold-text flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors disabled:opacity-30"
          aria-label="Добавить"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      {suggestions && (
        <div className="flex flex-wrap gap-1">
          {suggestions.filter((s) => !tags.includes(s)).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange([...tags, s])}
              className="mc-border mc-pill mc-text-muted mc-hover-border mc-hover-gold-text rounded-full border px-2.5 py-0.5 font-body text-[11px] transition-colors"
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mc-card space-y-4 rounded-2xl p-5">
      <h2 className="mc-text-faint font-display text-xs font-bold uppercase tracking-widest">{title}</h2>
      {children}
    </section>
  );
}

export default function ModelProfilePage() {
  return (
    <Suspense fallback={<div className="mc-text-muted font-body text-sm">Загрузка…</div>}>
      <ModelProfileWizard />
    </Suspense>
  );
}

function ModelProfileWizard() {
  const searchParams = useSearchParams();
  const [profile, setProfile] = useState<ModelProfile | null>(null);
  const [login, setLogin] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (searchParams.get('step') === 'verification') {
      setStep(STEPS.length - 1);
    }
  }, [searchParams]);
  const [error, setError] = useState<string | null>(null);
  const [languages, setLanguages] = useState<string[]>([]);
  const [languagesDirty, setLanguagesDirty] = useState(false);
  const [contacts, setContacts] = useState<ContactsState>({
    contactPhone: '',
    contactEmail: '',
    contactTelegram: '',
    contactWhatsapp: '',
    contactMax: '',
  });
  const [contactsDirty, setContactsDirty] = useState(false);
  const [programItems, setProgramItems] = useState<EditorProgram[]>([]);
  const [programDeletedIds, setProgramDeletedIds] = useState<string[]>([]);
  const [programsLoaded, setProgramsLoaded] = useState(false);

  const resetProgramsFromState = (state: ModelProgramEditorState) => {
    setProgramItems(buildEditorPrograms(state));
    setProgramDeletedIds([]);
  };

  const programsDirty = useMemo(
    () => programDeletedIds.length > 0 || programItems.some((item) => item.dirty),
    [programItems, programDeletedIds],
  );

  const programsController: ModelProgramsEditorController = {
    items: programItems,
    deletedIds: programDeletedIds,
    dirty: programsDirty,
    addItem: (kind) => {
      const key = `new:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 7)}`;
      setProgramItems((prev) => [...prev, createCustomProgram(kind, key)]);
    },
    updateItem: (key, patch) => {
      setProgramItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch, dirty: true, isTemplate: false } : it)));
    },
    removeItem: (item) => {
      if (item.isTravel) return;
      if (item.id) setProgramDeletedIds((prev) => [...prev, item.id!]);
      setProgramItems((prev) => prev.filter((it) => it.key !== item.key));
    },
    resetFromState: resetProgramsFromState,
    buildPayload: () => buildSyncPayload(programItems, programDeletedIds),
  };

  const { register, handleSubmit, watch, setValue, reset, formState: { isDirty } } = useForm<CreateProfileInput>({
    mode: 'onSubmit',
    resolver: zodResolver(createProfileSchema) as any,
  });

  const formData = watch();
  const hasChanges = isDirty || languagesDirty || programsDirty || contactsDirty;

  useEffect(() => {
    api.getMe().then((me) => setLogin(me?.login ?? '')).catch(() => {});
    api.getMyModelPrograms()
      .then((state) => {
        resetProgramsFromState(state);
        setProgramsLoaded(true);
      })
      .catch(() => setError('Не удалось загрузить список программ'));
  }, []);

  useEffect(() => {
    api.getMyModelProfile().then((p) => {
      setProfile(p);
      if (!p) return;
      setValue('displayName', p.displayName ?? '');
      setValue('biography', p.biography ?? '');
      setValue('rateHourly', p.rateHourly ? Number(p.rateHourly) : undefined);
      setValue('rateOvernight', p.rateOvernight ? Number(p.rateOvernight) : undefined);
      const a = p.physicalAttributes ?? {};
      if (a.age) setValue('physicalAttributes.age', a.age);
      if (a.height) setValue('physicalAttributes.height', a.height);
      if (a.weight) setValue('physicalAttributes.weight', a.weight);
      if (a.bustSize) setValue('physicalAttributes.bustSize', a.bustSize);
      if (a.bodyType) {
        const legacyMap: Record<string, 'slim' | 'normal' | 'curvy'> = {
          slim: 'slim', fit: 'normal', normal: 'normal', curvy: 'curvy', bbw: 'curvy', pear: 'curvy',
        };
        setValue('physicalAttributes.bodyType', legacyMap[a.bodyType] ?? 'normal');
      }
      if (a.city) setValue('physicalAttributes.city', a.city);
      if (a.district) setValue('physicalAttributes.district', a.district);
      if (a.metro) setValue('physicalAttributes.metro', a.metro);
      setLanguages(p.languages ?? []);
      setContacts({
        contactPhone: p.contactPhone ?? '',
        contactEmail: p.contactEmail ?? '',
        contactTelegram: p.contactTelegram ?? '',
        contactWhatsapp: p.contactWhatsapp ?? '',
        contactMax: p.contactMax ?? '',
      });
    }).finally(() => setLoading(false));
  }, [setValue]);

  const setContact = (field: ContactField, value: string) => {
    setContacts((prev) => ({ ...prev, [field]: value }));
    setContactsDirty(true);
  };

  const onSubmit = async (data: CreateProfileInput) => {
    if (!profile) return;
    setSaving(true);
    setError(null);
    try {
      const a = data.physicalAttributes ?? {};
      // Мастер владеет набором поддерживаемых параметров и нормализует physicalAttributes целиком.
      const attrs: Record<string, any> = {};
      if (a.age && Number(a.age) > 0) attrs.age = Number(a.age);
      if (a.height && Number(a.height) > 0) attrs.height = Number(a.height);
      if (a.weight && Number(a.weight) > 0) attrs.weight = Number(a.weight);
      if (a.bustSize && Number(a.bustSize) > 0) attrs.bustSize = Number(a.bustSize);
      if (a.bodyType) attrs.bodyType = a.bodyType;
      if (a.city?.trim()) attrs.city = a.city.trim();
      if (a.district?.trim()) attrs.district = a.district.trim();
      if (a.metro?.trim()) attrs.metro = a.metro.trim();

      const updated = await api.updateMyModelProfile(profile.id, {
        displayName: data.displayName?.trim() || profile.displayName,
        biography: data.biography?.trim() || null,
        rateHourly: data.rateHourly ? String(data.rateHourly) : null,
        rateOvernight: data.rateOvernight ? String(data.rateOvernight) : null,
        physicalAttributes: data.physicalAttributes ? attrs : undefined,
        languages,
        contactPhone: contacts.contactPhone.trim() || null,
        contactEmail: contacts.contactEmail.trim() || null,
        contactTelegram: contacts.contactTelegram.trim() || null,
        contactWhatsapp: contacts.contactWhatsapp.trim() || null,
        contactMax: contacts.contactMax.trim() || null,
      });
      if (programsDirty) {
        const syncResult = await api.syncModelPrograms(profile.id, programsController.buildPayload());
        resetProgramsFromState(syncResult);
      }
      setProfile({
        ...updated,
        programs: updated.programs ?? profile.programs,
      });
      reset(data);
      setContacts({
        contactPhone: updated.contactPhone ?? '',
        contactEmail: updated.contactEmail ?? '',
        contactTelegram: updated.contactTelegram ?? '',
        contactWhatsapp: updated.contactWhatsapp ?? '',
        contactMax: updated.contactMax ?? '',
      });
      setContactsDirty(false);
      setLanguagesDirty(false);
    } catch (err: any) {
      setError(err.message ?? 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mc-text-muted flex items-center gap-2 font-body text-sm">
        <Loader2 className="h-4 w-4 animate-spin" />
        Загрузка…
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="mc-warn-badge flex items-start gap-3 rounded-xl border p-4">
        <AlertCircle className="mc-warn mt-0.5 h-5 w-5 shrink-0" />
        <div className="font-body text-sm">
          <p className="mc-warn font-medium">Анкета не привязана к аккаунту</p>
          <p className="mc-text-2 mt-0.5">Напишите в поддержку — поможем создать анкету и связать её с вашим аккаунтом.</p>
        </div>
      </div>
    );
  }

  const currentStep = STEPS[step];
  const isLastStep = step === STEPS.length - 1;

  const goNext = () => {
    setError(null);
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const goPrev = () => {
    setError(null);
    setStep((s) => Math.max(0, s - 1));
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Кнопка сохранения вынесена в карточку прогресса сверху: внизу на мобиле
  // остаются только «Назад» и «Далее», которые гарантированно помещаются в строку.
  const saveButton = (
    <button
      type="submit"
      form="model-profile-wizard"
      disabled={saving}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all disabled:opacity-50 sm:px-4 sm:text-sm ${
        hasChanges
          ? 'bg-gradient-to-r from-[#d4af37] to-[#b8941f] text-black hover:shadow-lg'
          : 'mc-border mc-text-muted mc-hover-border border'
      }`}
    >
      {saving ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Сохранение…
        </>
      ) : hasChanges ? (
        'Сохранить'
      ) : (
        <>
          <Check className="h-3.5 w-3.5 mc-ok" /> Сохранено
        </>
      )}
    </button>
  );

  const navBar = (
    <div className="mc-border flex items-center justify-between gap-3 border-t pt-4">
      <button
        type="button"
        onClick={goPrev}
        disabled={step === 0 || saving}
        className="mc-border mc-text-2 mc-hover-border mc-hover-gold-text inline-flex items-center gap-1.5 rounded-lg border px-4 py-2.5 font-body text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-30"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
        Назад
      </button>
      {!isLastStep ? (
        <button
          type="button"
          onClick={goNext}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#d4af37] px-5 py-2.5 font-body text-sm font-semibold text-black transition-colors hover:bg-[#c49a2b]"
        >
          Далее
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      ) : (
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#d4af37] px-5 py-2.5 font-body text-sm font-semibold text-black transition-colors hover:bg-[#c49a2b] disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Сохранить анкету
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="mc-text font-display text-2xl font-bold">Моя анкета</h1>
          <p className="mc-text-muted mt-1 font-body text-sm">Заполняйте профиль по шагам — кнопка «Сохранить» всегда сверху справа.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStep(STEPS.length - 1)}
            title="Перейти к верификации анкеты"
            className={`rounded-full border px-3 py-1 font-body text-xs font-medium transition-opacity hover:opacity-80 ${VERIFICATION_COLOR[profile.verificationStatus] ?? VERIFICATION_COLOR.pending}`}
          >
            {VERIFICATION_LABEL[profile.verificationStatus] ?? profile.verificationStatus} →
          </button>
          <span className={`rounded-full border px-3 py-1 font-body text-xs font-medium ${profile.isPublished ? 'mc-ok-badge' : 'mc-border mc-pill mc-text-muted'}`}>
            {profile.isPublished ? 'Опубликована' : 'Черновик'}
          </span>
        </div>
      </div>

      {/* Шаги заполнения анкеты + сохранение */}
      <div className="mc-card rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="mc-text-muted min-w-0 whitespace-nowrap font-body text-xs">
            Шаг {step + 1} из {STEPS.length}
            <span className="mc-text max-sm:hidden"> · <span className="font-medium">{currentStep.title}</span></span>
          </p>
          {saveButton}
        </div>
        <div className="mc-pill mt-3 h-1 w-full overflow-hidden rounded-full">
          <div
            className="h-full rounded-full bg-[#d4af37] transition-all duration-300"
            style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
          />
        </div>
        <div className="mt-4 grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap">
          {STEPS.map((s, i) => {
            const active = i === step;
            const done = i < step;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => { setError(null); setStep(i); }}
                aria-current={active ? 'step' : undefined}
                className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-full px-2 py-1.5 font-body text-[11px] font-medium transition-colors sm:gap-1.5 sm:px-3 sm:text-xs ${
                  active
                    ? 'bg-[#d4af37] text-black'
                    : done
                      ? 'border border-[#d4af37]/30 bg-[#d4af37]/10 mc-gold'
                      : 'mc-border mc-text-muted mc-hover-border border hover:mc-text-2'
                }`}
              >
                {done ? <Check className="h-3 w-3 shrink-0" aria-hidden /> : <span className="shrink-0 tabular-nums opacity-70">{i + 1}</span>}
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="mc-err-badge flex items-start gap-2 rounded-xl border px-4 py-3">
          <AlertCircle className="mc-err mt-0.5 h-4 w-4 shrink-0" />
          <p className="mc-err flex-1 font-body text-sm">{error}</p>
          <button type="button" onClick={() => setError(null)} className="mc-err opacity-60 hover:opacity-100" aria-label="Закрыть ошибку">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <form
        id="model-profile-wizard"
        onSubmit={handleSubmit(onSubmit, (errors) => {
          const first = Object.keys(errors)[0];
          const targetStep =
            first === 'displayName' || first === 'biography' ? 2
            : first === 'physicalAttributes' ? 3
            : first === 'rateHourly' || first === 'rateOvernight' ? 4
            : 0;
          setStep(targetStep);
          const msg = (errors as Record<string, { message?: string } | undefined>)[first]?.message;
          setError(msg ? `Проверьте поля на шаге «${STEPS[targetStep].label}»: ${msg}` : 'Проверьте заполнение полей мастера — есть ошибки валидации');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        })}
        className="space-y-5"
      >
        {step === 0 ? (
          <Section title="Контакты для связи">
            <p className="mc-text-muted -mt-2 font-body text-xs leading-relaxed">
              Заполните доступные вам способы связи — они появятся в анкете на сайте. Не забудьте нажать «Сохранить» сверху.
            </p>
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className={LABEL}>Логин аккаунта</label>
                <div className="mc-border mc-pill mc-text-2 flex items-center gap-2 rounded-lg border px-3 py-2.5 font-body text-sm">
                  <AtSign className="mc-text-faint h-4 w-4" />
                  {login || '—'}
                </div>
              </div>
              <div>
                <label htmlFor="contact-phone" className={LABEL}>Телефон</label>
                <div className="relative">
                  <Phone className="mc-text-faint pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
                  <input
                    id="contact-phone"
                    type="tel"
                    value={contacts.contactPhone}
                    onChange={(e) => setContact('contactPhone', e.target.value)}
                    placeholder="+7 900 000-00-00"
                    className={INPUT + ' pl-9'}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="contact-email" className={LABEL}>Email</label>
                <div className="relative">
                  <Mail className="mc-text-faint pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
                  <input
                    id="contact-email"
                    type="email"
                    value={contacts.contactEmail}
                    onChange={(e) => setContact('contactEmail', e.target.value)}
                    placeholder="your@email.com"
                    className={INPUT + ' pl-9'}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="contact-telegram" className={LABEL}>Telegram</label>
                <div className="relative">
                  <Send className="mc-text-faint pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
                  <input
                    id="contact-telegram"
                    type="text"
                    value={contacts.contactTelegram}
                    onChange={(e) => setContact('contactTelegram', e.target.value)}
                    placeholder="@username"
                    className={INPUT + ' pl-9'}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="contact-whatsapp" className={LABEL}>WhatsApp</label>
                <div className="relative">
                  <MessageCircle className="mc-text-faint pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
                  <input
                    id="contact-whatsapp"
                    type="tel"
                    value={contacts.contactWhatsapp}
                    onChange={(e) => setContact('contactWhatsapp', e.target.value)}
                    placeholder="+7 900 000-00-00"
                    className={INPUT + ' pl-9'}
                  />
                </div>
              </div>
              <div>
                <label htmlFor="contact-max" className={LABEL}>MAX</label>
                <div className="relative">
                  <MessageCircle className="mc-text-faint pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
                  <input
                    id="contact-max"
                    type="text"
                    value={contacts.contactMax}
                    onChange={(e) => setContact('contactMax', e.target.value)}
                    placeholder="https://max.ru/… или @username"
                    className={INPUT + ' pl-9'}
                  />
                </div>
              </div>
            </div>
          </Section>
        ) : null}

        {step === 1 ? (
          <Section title="Фото и видео">
            <p className="mc-text-muted -mt-2 font-body text-xs leading-relaxed">
              Загрузите фото и видео для анкеты — первое фото станет главным на карточке в каталоге (соотношение 3:4, как в каталоге). Можно загрузить сразу: в публичном каталоге материалы появятся после проверки модератором и верификации анкеты.
            </p>
            <ModelMediaManager compactHeader />
            <button
              type="button"
              onClick={() => setStep(STEPS.length - 1)}
              className="mc-gold mc-hover-gold-text inline-flex items-center gap-1.5 font-body text-sm font-medium transition-colors"
            >
              Перейти к верификации личности (последний шаг анкеты) →
            </button>
          </Section>
        ) : null}

        {step === STEPS.length - 1 ? (
          <Section title="Верификация личности">
            <p className="mc-text-muted -mt-2 font-body text-xs leading-relaxed">
              Последний шаг заполнения анкеты: подтвердите личность фото с листом «My Muse» и коротким видео с жестом. Без верификации размещение и продвижение недоступны.
            </p>
            <ModelVerificationCard profile={profile} />
          </Section>
        ) : null}

        {step === 2 ? (
          <>
            <Section title="Основная информация">
              <div>
                <label className={LABEL}>Имя / псевдоним</label>
                <input {...register('displayName')} className={INPUT} placeholder="Например: Анна" />
              </div>
              <div>
                <label className={LABEL}>Биография</label>
                <textarea
                  {...register('biography')}
                  rows={6}
                  className={INPUT + ' resize-none'}
                  placeholder="Расскажите о себе, своих интересах и о том, как вам нравится проводить время с клиентами…"
                />
              </div>
            </Section>
            <Section title="Языки общения">
              <TagInput
                tags={languages}
                onChange={(v) => { setLanguages(v); setLanguagesDirty(true); }}
                placeholder="Язык (Enter)"
                suggestions={COMMON_LANGUAGES}
              />
            </Section>
          </>
        ) : null}

        {step === 3 ? (
          <Section title="Параметры и город">
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className={LABEL}>Город</label>
                <SelectDropdown
                  mc
                  value={formData.physicalAttributes?.city ?? ''}
                  onChange={(v) => setValue('physicalAttributes.city', v, { shouldDirty: true })}
                  options={buildCityOptions(formData.physicalAttributes?.city)}
                />
              </div>
              <div>
                <label className={LABEL}>Район</label>
                <input
                  {...register('physicalAttributes.district')}
                  className={INPUT}
                  placeholder="Например, Арбат"
                  maxLength={100}
                />
              </div>
              <div>
                <label className={LABEL}>Метро</label>
                <input
                  {...register('physicalAttributes.metro')}
                  className={INPUT}
                  placeholder="Например, Смоленская"
                  maxLength={100}
                />
              </div>
              <div>
                <label className={LABEL}>Возраст</label>
                <NumberStepperInput
                  mc
                  value={formData.physicalAttributes?.age}
                  onChange={(v) => setValue('physicalAttributes.age', v, { shouldDirty: true })}
                  min={18}
                  max={99}
                  placeholder="25"
                />
              </div>
              <div>
                <label className={LABEL}>Рост (см)</label>
                <NumberStepperInput
                  mc
                  value={formData.physicalAttributes?.height}
                  onChange={(v) => setValue('physicalAttributes.height', v, { shouldDirty: true })}
                  min={140}
                  max={220}
                  placeholder="168"
                />
              </div>
              <div>
                <label className={LABEL}>Вес (кг)</label>
                <NumberStepperInput
                  mc
                  value={formData.physicalAttributes?.weight}
                  onChange={(v) => setValue('physicalAttributes.weight', v, { shouldDirty: true })}
                  min={35}
                  max={150}
                  placeholder="55"
                />
              </div>
              <div>
                <label className={LABEL}>Грудь (размер)</label>
                <NumberStepperInput
                  mc
                  value={formData.physicalAttributes?.bustSize}
                  onChange={(v) => setValue('physicalAttributes.bustSize', v, { shouldDirty: true })}
                  min={1}
                  max={10}
                  placeholder="3"
                />
              </div>
              <div>
                <label className={LABEL}>Телосложение</label>
                <SelectDropdown
                  mc
                  value={formData.physicalAttributes?.bodyType ?? ''}
                  onChange={(v) => setValue('physicalAttributes.bodyType', v as any, { shouldDirty: true })}
                  options={[{ value: '', label: '—' }, ...BODY_TYPES]}
                />
              </div>
            </div>
          </Section>
        ) : null}

        {step === 4 ? (
          <Section title="Расценки">
            <p className="mc-text-muted -mt-2 font-body text-xs leading-relaxed">
              Укажите стоимость часа и ночи в рублях — посетители увидят её в вашей анкете. При ставке от 15 000 ₽/час анкета получает статус Премиум (стоимость размещения ×2).
            </p>
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className={LABEL}>За час (₽)</label>
                <NumberStepperInput
                  mc
                  value={formData.rateHourly ? Number(formData.rateHourly) : undefined}
                  onChange={(v) => setValue('rateHourly', v as any, { shouldDirty: true })}
                  min={0}
                  max={100000}
                  step={500}
                  placeholder="5 000"
                />
              </div>
              <div>
                <label className={LABEL}>Ночь (₽)</label>
                <NumberStepperInput
                  mc
                  value={formData.rateOvernight ? Number(formData.rateOvernight) : undefined}
                  onChange={(v) => setValue('rateOvernight', v as any, { shouldDirty: true })}
                  min={0}
                  max={500000}
                  step={1000}
                  placeholder="25 000"
                />
              </div>
            </div>
          </Section>
        ) : null}

        {step === 5 ? (
          <>
            <Section title="Программы и услуги">
              <p className="mc-text-muted -mt-2 font-body text-xs leading-relaxed">
                Отметьте позиции справочника или создайте свои программы и допуслуги под себя.
              </p>
              {!programsLoaded ? (
                <p className="mc-text-faint font-body text-sm">Загрузка списка…</p>
              ) : (
                <ModelProgramsEditor controller={programsController} />
              )}
            </Section>
            {profile.slug ? (
              <Link
                href={`/models/${profile.slug}`}
                target="_blank"
                className="mc-gold mc-hover-gold-text inline-flex items-center gap-1.5 font-body text-sm font-medium transition-colors"
              >
                Открыть мою анкету на сайте →
              </Link>
            ) : null}
          </>
        ) : null}

        {navBar}
      </form>
    </div>
  );
}
