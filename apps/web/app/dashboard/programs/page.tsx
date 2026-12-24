'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Pencil, Plus, Trash2, X } from 'lucide-react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { SelectDropdown } from '@/components/SelectDropdown';
import { Switch } from '@/components/Switch';
import api from '@/lib/api-client';
import type { ModelProgram } from '@/types/model';
import { MODEL_PROGRAM_CATEGORY_LABEL, ModelProgramCard } from '@/components/ModelProgramsList';

const CATEGORY_LABELS: Record<ModelProgram['category'], string> = {
  hourly: 'Почасовая',
  '90_minutes': '90 минут',
  '120_minutes': '120 минут',
  vip: 'VIP',
  consumption: 'Консумация',
  all_inclusive: 'Всё включено',
  additional: 'Дополнительно',
  travel: 'Выезд',
};

/** Категории по виду позиции — допы не бывают «почасовыми», программы не бывают «выездом». */
const CATEGORIES_BY_KIND: Record<ModelProgram['kind'], ModelProgram['category'][]> = {
  program: ['hourly', '90_minutes', '120_minutes', 'vip', 'consumption', 'all_inclusive'],
  addon: ['additional', 'travel'],
};

const KIND_OPTIONS = [
  { value: 'program', label: 'Программа' },
  { value: 'addon', label: 'Допуслуга' },
];

const categoryOptions = (kind: ModelProgram['kind']) =>
  CATEGORIES_BY_KIND[kind].map((value) => ({ value, label: CATEGORY_LABELS[value] }));

type ProgramFormSection = { title: string; durationMinutes: string; items: string };

type ProgramForm = {
  slug: string;
  kind: ModelProgram['kind'];
  category: ModelProgram['category'];
  name: string;
  russianName: string;
  description: string;
  price: string;
  priceFrom: boolean;
  priceLabel: string;
  durationMinutes: string;
  mastersCount: string;
  sortOrder: string;
  isActive: boolean;
  sections: ProgramFormSection[];
};

const emptyForm: ProgramForm = {  slug: '',
  kind: 'program',
  category: 'hourly',
  name: '',
  russianName: '',
  description: '',
  price: '',
  priceFrom: false,
  priceLabel: '',
  durationMinutes: '',
  mastersCount: '',
  sortOrder: '0',
  isActive: true,
  sections: [],
};

function formFromProgram(p: ModelProgram): ProgramForm {
  return {
    slug: p.slug,
    kind: p.kind,
    category: p.category,
    name: p.name,
    russianName: p.russianName ?? '',
    description: p.description ?? '',
    price: p.price != null ? String(Math.round(Number(p.price))) : '',
    priceFrom: p.priceFrom,
    priceLabel: p.priceLabel ?? '',
    durationMinutes: p.durationMinutes != null ? String(p.durationMinutes) : '',
    mastersCount: p.mastersCount != null ? String(p.mastersCount) : '',
    sortOrder: String(p.sortOrder),
    isActive: p.isActive,
    sections: (p.sections ?? []).map((s) => ({
      title: s.title,
      durationMinutes: s.durationMinutes != null ? String(s.durationMinutes) : '',
      items: (s.items ?? []).join('\n'),
    })),
  };
}

/** Грубая транслитерация кириллицы → slug (подсказка при создании). */
function suggestSlug(name: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
    х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  return name
    .toLowerCase()
    .split('')
    .map((ch) => (/[a-z0-9]/.test(ch) ? ch : map[ch] ?? '-'))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

export default function DashboardProgramsPage() {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  /** Плейсхолдеры делаем заметно тише введённого текста — иначе их путают с данными. */
  const ph = L ? 'placeholder:text-[#c9c4bc]' : 'placeholder:text-white/25';

  const [programs, setPrograms] = useState<ModelProgram[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ModelProgram['kind']>('program');
  const [showInactive, setShowInactive] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ProgramForm>(emptyForm);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await api.listAdminModelPrograms();
      setPrograms(rows);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить справочник');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(
    () =>
      programs
        .filter((p) => p.kind === tab)
        .filter((p) => showInactive || p.isActive),
    [programs, tab, showInactive],
  );

  const openCreate = () => {
    setForm({ ...emptyForm, kind: tab });
    setEditingId(null);
    setModalOpen(true);
  };

  const openEdit = (p: ModelProgram) => {
    setForm(formFromProgram(p));
    setEditingId(p.id);
    setModalOpen(true);
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    const payload = {
      slug: form.slug.trim(),
      kind: form.kind,
      category: form.category,
      name: form.name.trim(),
      russianName: form.russianName.trim() || undefined,
      description: form.description.trim() || undefined,
      price: form.price ? Number(form.price) : undefined,
      priceFrom: form.priceFrom,
      priceLabel: form.priceLabel.trim() || undefined,
      durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : undefined,
      mastersCount: form.mastersCount ? Number(form.mastersCount) : undefined,
      sortOrder: form.sortOrder ? Number(form.sortOrder) : 0,
      isActive: form.isActive,
      sections:
        form.sections.length > 0
          ? form.sections
              .filter((s) => s.title.trim())
              .map((s) => ({
                title: s.title.trim(),
                durationMinutes: s.durationMinutes ? Number(s.durationMinutes) : undefined,
                items: s.items
                  .split('\n')
                  .map((i) => i.trim())
                  .filter(Boolean),
              }))
          : undefined,
    };
    try {
      if (editingId) {
        await api.updateAdminModelProgram(editingId, payload);
      } else {
        await api.createAdminModelProgram(payload);
      }
      setModalOpen(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (p: ModelProgram) => {
    setError(null);
    try {
      await api.updateAdminModelProgram(p.id, { isActive: !p.isActive });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось изменить статус');
    }
  };

  const remove = async (p: ModelProgram) => {
    if (!window.confirm(`Удалить «${p.name}»? Выбор этой позиции из анкет моделей тоже будет удалён.`)) return;
    setError(null);
    try {
      await api.deleteAdminModelProgram(p.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось удалить');
    }
  };

  const setField = <K extends keyof ProgramForm>(key: K, value: ProgramForm[K]) =>
    setForm((f) => {
      const next = { ...f, [key]: value };
      // При смене вида подставляем первую допустимую категорию, чтобы не осталось несовместимой.
      if (key === 'kind' && !CATEGORIES_BY_KIND[value as ModelProgram['kind']].includes(next.category)) {
        next.category = CATEGORIES_BY_KIND[value as ModelProgram['kind']][0];
      }
      return next;
    });

  const setSectionField = (index: number, key: keyof ProgramFormSection, value: string) =>
    setForm((f) => ({
      ...f,
      sections: f.sections.map((s, i) => (i === index ? { ...s, [key]: value } : s)),
    }));

  const valid = form.name.trim().length > 0 && form.slug.trim().length > 0;

  /** Позиция из черновика формы — для живого превью «как на сайте». */
  const previewProgram: ModelProgram = useMemo(
    () => ({
      id: 'preview',
      slug: form.slug.trim() || 'slug',
      kind: form.kind,
      category: form.category,
      name: form.name.trim() || 'Название программы',
      russianName: form.russianName.trim() || null,
      description: form.description.trim() || null,
      price: form.price ? String(Number(form.price)) : null,
      priceFrom: form.priceFrom,
      priceLabel: form.priceLabel.trim() || null,
      durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : null,
      mastersCount: form.mastersCount ? Number(form.mastersCount) : null,
      sections: form.sections
        .filter((s) => s.title.trim())
        .map((s) => ({
          title: s.title.trim(),
          durationMinutes: s.durationMinutes ? Number(s.durationMinutes) : undefined,
          items: s.items
            .split('\n')
            .map((i) => i.trim())
            .filter(Boolean),
        })),
      sortOrder: Number(form.sortOrder) || 0,
      isActive: form.isActive,
      createdAt: '',
      updatedAt: '',
    }),
    [form],
  );

  return (
    <ProtectedRoute requiredRoles={['admin', 'moderator']}>
      <div className={`flex min-h-0 flex-1 flex-col ${t.page}`}>
        <div className="mb-5 flex shrink-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className={t.h1}>Программы и допуслуги</h1>
            <p className={`mt-1 text-sm ${t.muted}`}>
              Общий справочник, из которого модели выбирают позиции для своих анкет
            </p>
          </div>
          <button type="button" onClick={openCreate} className={`inline-flex items-center gap-2 text-sm font-medium ${t.btnPrimary} shrink-0`}>
            <Plus className="h-4 w-4" />
            Добавить позицию
          </button>
        </div>

        {error ? (
          <div className={`mb-4 flex items-center gap-2 ${t.noticeErr}`}>
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        ) : null}

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="flex gap-1">
            {KIND_OPTIONS.map((k) => (
              <button
                key={k.value}
                type="button"
                onClick={() => setTab(k.value as ModelProgram['kind'])}
                className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                  tab === k.value ? t.btnPrimary : t.btnSecondary
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch checked={showInactive} onChange={setShowInactive} light={L} ariaLabel="Показывать неактивные" />
            <span className={t.muted}>Показывать неактивные</span>
          </label>
        </div>

        {loading ? (
          <div className="flex flex-1 items-center justify-center py-16">
            <div className={`h-8 w-8 animate-spin rounded-full border-2 ${L ? 'border-[#94700f]/20 border-t-[#94700f]' : 'border-[#d4af37]/20 border-t-[#d4af37]'}`} />
          </div>
        ) : visible.length === 0 ? (
          <p className={`py-16 text-center text-sm ${t.muted}`}>
            {showInactive ? 'Позиций пока нет.' : 'Активных позиций нет — включите «Показывать неактивные».'}
          </p>
        ) : (
          <div className="space-y-6">
            {CATEGORIES_BY_KIND[tab]
              .map((category) => ({ category, items: visible.filter((p) => p.category === category) }))
              .filter((g) => g.items.length > 0)
              .map((g) => (
                <section key={g.category} aria-label={MODEL_PROGRAM_CATEGORY_LABEL[g.category]}>
                  {tab === 'program' ? (
                    <h3
                      className={`mb-2.5 font-display text-[10px] font-bold uppercase tracking-[0.12em] ${
                        L ? 'text-[#78716c]' : 'text-white/60'
                      }`}
                    >
                      {MODEL_PROGRAM_CATEGORY_LABEL[g.category]}
                    </h3>
                  ) : null}
                  <ul className="space-y-2.5">
                    {g.items.map((p) => (
                      <li
                        key={p.id}
                        className={`rounded-xl border p-3 ${L ? 'border-[#d6d3d1] bg-white' : 'border-white/[0.08] bg-[#141414]'}`}
                      >
                        {/* Превью ровно в том виде, как карточка показывается на сайте */}
                        <ModelProgramCard program={p} compact light={L} />

                        <div
                          className={`mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 ${
                            L ? 'border-[#e8e8e8]' : 'border-white/[0.06]'
                          }`}
                        >
                          <span className={`text-[11px] ${t.muted}`}>slug: {p.slug}</span>
                          <span className={`text-[11px] ${t.muted}`}>Порядок: {p.sortOrder}</span>
                          <div className="ml-auto flex items-center gap-4">
                            <label className="flex cursor-pointer items-center gap-2 text-xs">
                              <Switch checked={p.isActive} onChange={() => toggleActive(p)} light={L} ariaLabel={`Активность: ${p.name}`} />
                              <span className={t.muted}>{p.isActive ? 'Активна' : 'Скрыта'}</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => openEdit(p)}
                              className={`inline-flex items-center gap-1 text-sm font-medium ${t.link}`}
                            >
                              <Pencil className="h-3.5 w-3.5" /> Изменить
                            </button>
                            <button
                              type="button"
                              onClick={() => remove(p)}
                              className="inline-flex items-center gap-1 text-sm font-medium text-red-500 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" /> Удалить
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        )}

        {modalOpen ? (
          <div className="fixed inset-0 z-[100] overflow-y-auto bg-black/70" onClick={() => setModalOpen(false)}>
            <div className="flex min-h-full items-start justify-center p-4 sm:items-center">
              <div
                className={`my-8 w-full max-w-5xl rounded-2xl border p-6 shadow-2xl ${L ? 'border-[#d6d3d1] bg-white' : 'border-white/[0.08] bg-[#141414]'}`}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mb-4 flex items-center justify-between">
                  <h2 className={t.h2}>{editingId ? 'Редактировать позицию' : 'Новая позиция'}</h2>
                  <button type="button" onClick={() => setModalOpen(false)} className={t.muted}>
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
                  <div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Название *</label>
                  <input
                    className={`${t.input} ${ph}`}
                    value={form.name}
                    onChange={(e) => setField('name', e.target.value)}
                    onBlur={() => {
                      if (!editingId && !form.slug.trim()) setField('slug', suggestSlug(form.name));
                    }}
                    placeholder="Signature Touch"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>
                    Главное название — крупным шрифтом в карточке модели. Можно на русском («Консумация») или брендовое на английском.
                  </p>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Название на русском</label>
                  <input
                    className={`${t.input} ${ph}`}
                    value={form.russianName}
                    onChange={(e) => setField('russianName', e.target.value)}
                    placeholder="Фирменное прикосновение"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>
                    Необязательная подпись мелким шрифтом под основным названием. Заполняйте, если основное название на английском.
                  </p>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Slug *</label>
                  <input
                    className={`${t.input} ${ph}`}
                    value={form.slug}
                    onChange={(e) => setField('slug', e.target.value)}
                    placeholder="signature-touch"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>
                    Технический идентификатор позиции: только маленькие латинские буквы, цифры и дефисы. Нужен системе, чтобы связывать
                    программу с анкетами — после создания лучше не менять. Подставляется автоматически из названия, можно оставить как есть.
                  </p>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Вид</label>
                  <SelectDropdown value={form.kind} onChange={(v) => setField('kind', v as ModelProgram['kind'])} options={KIND_OPTIONS} light={L} />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>
                    «Программа» — основной формат с длительностью. «Допуслуга» — добавка к программе (МБР, пип-шоу, выезд).
                  </p>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Категория</label>
                  <SelectDropdown
                    value={form.category}
                    onChange={(v) => setField('category', v as ModelProgram['category'])}
                    options={categoryOptions(form.kind)}
                    light={L}
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>
                    Группа в списке выбора. Набор зависит от вида: у программ — по длительности и формату, у допуслуг — «Дополнительно» и «Выезд».
                  </p>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Цена (₽)</label>
                  <input
                    type="number"
                    min={0}
                    className={`${t.input} ${ph}`}
                    value={form.price}
                    onChange={(e) => setField('price', e.target.value)}
                    placeholder="15000"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>
                    Сумма в рублях. Если цена зависит от условий — оставьте пустым и заполните «Подпись цены».
                  </p>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Подпись цены</label>
                  <input
                    className={`${t.input} ${ph}`}
                    value={form.priceLabel}
                    onChange={(e) => setField('priceLabel', e.target.value)}
                    placeholder="Обсуждается лично"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>
                    Текст вместо суммы: «Обсуждается лично», «10 000 ₽ / 1 час…». Показывается только если поле «Цена» пустое.
                  </p>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <Switch checked={form.priceFrom} onChange={(v) => setField('priceFrom', v)} light={L} ariaLabel="Цена от" />
                    <span className={t.muted}>Цена «от»</span>
                  </label>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Длительность (мин)</label>
                  <input
                    type="number"
                    min={0}
                    className={`${t.input} ${ph}`}
                    value={form.durationMinutes}
                    onChange={(e) => setField('durationMinutes', e.target.value)}
                    placeholder="75"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>Фиксированная длительность, если она есть.</p>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Кол-во мастеров</label>
                  <input
                    type="number"
                    min={0}
                    className={`${t.input} ${ph}`}
                    value={form.mastersCount}
                    onChange={(e) => setField('mastersCount', e.target.value)}
                    placeholder="1"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>Для групповых программ; для обычных — «1» или пусто.</p>
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Порядок сортировки</label>
                  <input
                    type="number"
                    className={`${t.input} ${ph}`}
                    value={form.sortOrder}
                    onChange={(e) => setField('sortOrder', e.target.value)}
                    placeholder="0"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>
                    Чем меньше число, тем выше в списках. Держите шаг 10 — так проще вставить позицию между существующими.
                  </p>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <Switch checked={form.isActive} onChange={(v) => setField('isActive', v)} light={L} ariaLabel="Активна" />
                    <span className={t.muted}>Активна</span>
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Описание</label>
                  <textarea
                    className={`${t.textarea} ${ph}`}
                    rows={2}
                    value={form.description}
                    onChange={(e) => setField('description', e.target.value)}
                    placeholder="На усмотрение мастера"
                  />
                  <p className={`mt-1 text-xs leading-relaxed ${t.muted}`}>Короткое пояснение под названием, если нужно.</p>
                </div>
              </div>

              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between">
                  <label className={`text-xs font-medium ${t.label}`}>Состав программы (разделы)</label>
                  <button
                    type="button"
                    onClick={() => setField('sections', [...form.sections, { title: '', durationMinutes: '', items: '' }])}
                    className={`inline-flex items-center gap-1 text-xs font-medium ${t.link}`}
                  >
                    <Plus className="h-3.5 w-3.5" /> Добавить раздел
                  </button>
                </div>
                {form.sections.length === 0 ? (
                  <p className={`text-xs ${t.muted}`}>Без разделов — позиция показывается только с названием и ценой.</p>
                ) : (
                  <div className="space-y-3">
                    {form.sections.map((s, i) => (
                      <div key={i} className={`rounded-lg border p-3 ${L ? 'border-[#d6d3d1]' : 'border-white/[0.08]'}`}>
                        <div className="mb-2 flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <input
                              className={`${t.input} ${ph}`}
                              value={s.title}
                              onChange={(e) => setSectionField(i, 'title', e.target.value)}
                              placeholder={`Раздел ${i + 1} — например, «Эротическая часть»`}
                            />
                          </div>
                          <div className="w-24 shrink-0">
                            <input
                              type="number"
                              min={0}
                              className={`${t.input} ${ph}`}
                              value={s.durationMinutes}
                              onChange={(e) => setSectionField(i, 'durationMinutes', e.target.value)}
                              placeholder="мин"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setField('sections', form.sections.filter((_, j) => j !== i))}
                            className="shrink-0 pt-2 text-red-500 hover:text-red-600"
                            aria-label="Удалить раздел"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                        <textarea
                          className={`${t.textarea} ${ph}`}
                          rows={3}
                          value={s.items}
                          onChange={(e) => setSectionField(i, 'items', e.target.value)}
                          placeholder={'Пункты списка — каждый с новой строки\nмассаж лингама\nбоди-массаж'}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
                  </div>

                  {/* Живой предпросмотр — та же карточка, что и на сайте */}
                  <aside>
                    <p className={`mb-1 text-xs font-medium ${t.label}`}>Предпросмотр</p>
                    <p className={`mb-2 text-xs leading-relaxed ${t.muted}`}>Так позиция выглядит в карточке модели</p>
                    <ModelProgramCard program={previewProgram} compact light={L} />
                  </aside>
                </div>

                <div className="mt-5 flex gap-3">
                  <button type="button" onClick={() => setModalOpen(false)} className={`flex-1 rounded-lg border px-4 py-2.5 text-sm ${t.btnSecondary}`}>
                    Отмена
                  </button>
                  <button
                    type="button"
                    onClick={submit}
                    disabled={saving || !valid}
                    className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${t.btnPrimary}`}
                  >
                    {saving ? 'Сохраняем…' : editingId ? 'Сохранить изменения' : 'Создать'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
