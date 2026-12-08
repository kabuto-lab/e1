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

const KIND_OPTIONS = [
  { value: 'program', label: 'Программа' },
  { value: 'addon', label: 'Допуслуга' },
];

const CATEGORY_OPTIONS = (Object.entries(CATEGORY_LABELS) as [ModelProgram['category'], string][]).map(
  ([value, label]) => ({ value, label }),
);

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

const emptyForm: ProgramForm = {
  slug: '',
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

function formatPrice(p: ModelProgram): string {
  if (p.priceLabel) return p.priceLabel;
  if (p.price == null) return '—';
  const amount = `${Math.round(Number(p.price)).toLocaleString('ru-RU')} ₽`;
  return p.priceFrom ? `от ${amount}` : amount;
}

export default function DashboardProgramsPage() {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);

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
    setForm((f) => ({ ...f, [key]: value }));

  const setSectionField = (index: number, key: keyof ProgramFormSection, value: string) =>
    setForm((f) => ({
      ...f,
      sections: f.sections.map((s, i) => (i === index ? { ...s, [key]: value } : s)),
    }));

  const valid = form.name.trim().length > 0 && form.slug.trim().length > 0;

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
            <div className={`h-8 w-8 animate-spin rounded-full border-2 ${L ? 'border-[#2271b1]/20 border-t-[#2271b1]' : 'border-[#d4af37]/20 border-t-[#d4af37]'}`} />
          </div>
        ) : visible.length === 0 ? (
          <p className={`py-16 text-center text-sm ${t.muted}`}>
            {showInactive ? 'Позиций пока нет.' : 'Активных позиций нет — включите «Показывать неактивные».'}
          </p>
        ) : (
          <div className={`${t.tableWrap} overflow-x-auto`}>
            <table className="min-w-full text-sm">
              <thead>
                <tr>
                  <th className={t.th}>Название</th>
                  <th className={t.th}>Категория</th>
                  <th className={t.th}>Цена</th>
                  <th className={t.th}>Длительность</th>
                  <th className={t.th}>Порядок</th>
                  <th className={t.th}>Активна</th>
                  <th className={t.th}></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => (
                  <tr key={p.id} className={t.tr}>
                    <td className={t.td}>
                      <p className="font-medium">{p.name}</p>
                      {p.russianName ? <p className={`text-xs ${t.muted}`}>{p.russianName}</p> : null}
                      {!p.isActive ? (
                        <p className={`mt-0.5 text-xs ${t.muted}`}>неактивна — из анкет скрыта</p>
                      ) : null}
                    </td>
                    <td className={t.td}>{CATEGORY_LABELS[p.category] ?? p.category}</td>
                    <td className={t.td}>{formatPrice(p)}</td>
                    <td className={t.td}>{p.durationMinutes != null ? `${p.durationMinutes} мин` : '—'}</td>
                    <td className={t.td}>{p.sortOrder}</td>
                    <td className={t.td}>
                      <Switch checked={p.isActive} onChange={() => toggleActive(p)} light={L} ariaLabel={`Активность: ${p.name}`} />
                    </td>
                    <td className={`${t.td} whitespace-nowrap`}>
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className={`mr-2 inline-flex items-center gap-1 text-sm font-medium ${t.link}`}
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {modalOpen ? (
          <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/70 p-4" onClick={() => setModalOpen(false)}>
            <div
              className={`my-8 w-full max-w-2xl rounded-2xl border p-6 shadow-2xl ${L ? 'border-[#c3c4c7] bg-white' : 'border-white/[0.08] bg-[#141414]'}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className={t.h2}>{editingId ? 'Редактировать позицию' : 'Новая позиция'}</h2>
                <button type="button" onClick={() => setModalOpen(false)} className={t.muted}>
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Название *</label>
                  <input
                    className={t.input}
                    value={form.name}
                    onChange={(e) => setField('name', e.target.value)}
                    onBlur={() => {
                      if (!editingId && !form.slug.trim()) setField('slug', suggestSlug(form.name));
                    }}
                    placeholder="Signature Touch"
                  />
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Название (RU)</label>
                  <input
                    className={t.input}
                    value={form.russianName}
                    onChange={(e) => setField('russianName', e.target.value)}
                    placeholder="Фирменное прикосновение"
                  />
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Slug *</label>
                  <input
                    className={t.input}
                    value={form.slug}
                    onChange={(e) => setField('slug', e.target.value)}
                    placeholder="signature-touch"
                  />
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Вид</label>
                  <SelectDropdown value={form.kind} onChange={(v) => setField('kind', v as ModelProgram['kind'])} options={KIND_OPTIONS} light={L} />
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Категория</label>
                  <SelectDropdown value={form.category} onChange={(v) => setField('category', v as ModelProgram['category'])} options={CATEGORY_OPTIONS} light={L} />
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Цена (₽)</label>
                  <input
                    type="number"
                    min={0}
                    className={t.input}
                    value={form.price}
                    onChange={(e) => setField('price', e.target.value)}
                    placeholder="15000"
                  />
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Подпись цены</label>
                  <input
                    className={t.input}
                    value={form.priceLabel}
                    onChange={(e) => setField('priceLabel', e.target.value)}
                    placeholder="Обсуждается лично"
                  />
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
                    className={t.input}
                    value={form.durationMinutes}
                    onChange={(e) => setField('durationMinutes', e.target.value)}
                    placeholder="75"
                  />
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Кол-во мастеров</label>
                  <input
                    type="number"
                    min={0}
                    className={t.input}
                    value={form.mastersCount}
                    onChange={(e) => setField('mastersCount', e.target.value)}
                    placeholder="1"
                  />
                </div>
                <div>
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Порядок сортировки</label>
                  <input
                    type="number"
                    className={t.input}
                    value={form.sortOrder}
                    onChange={(e) => setField('sortOrder', e.target.value)}
                    placeholder="0"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <Switch checked={form.isActive} onChange={(v) => setField('isActive', v)} light={L} ariaLabel="Активна" />
                    <span className={t.muted}>Активна (видна моделям и в анкетах)</span>
                  </label>
                </div>
                <div className="sm:col-span-2">
                  <label className={`mb-1 block text-xs font-medium ${t.label}`}>Описание</label>
                  <textarea
                    className={t.textarea}
                    rows={2}
                    value={form.description}
                    onChange={(e) => setField('description', e.target.value)}
                  />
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
                      <div key={i} className={`rounded-lg border p-3 ${L ? 'border-[#c3c4c7]' : 'border-white/[0.08]'}`}>
                        <div className="mb-2 flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <input
                              className={t.input}
                              value={s.title}
                              onChange={(e) => setSectionField(i, 'title', e.target.value)}
                              placeholder={`Раздел ${i + 1} — например, «Эротическая часть»`}
                            />
                          </div>
                          <div className="w-24 shrink-0">
                            <input
                              type="number"
                              min={0}
                              className={t.input}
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
                          className={t.textarea}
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
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
