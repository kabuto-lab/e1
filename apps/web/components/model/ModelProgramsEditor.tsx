'use client';

import { useState } from 'react';
import { ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { SyncModelProgramsInput } from '@/lib/api-client';
import { formatMoneyRu } from '@/lib/format-date';
import { type EditorProgram } from '@/lib/model-programs-editor';
import type { ModelProgramEditorState } from '@/lib/api-client';

const LABEL = 'mc-label mb-1.5 block font-body text-[11px] font-medium uppercase tracking-wide';
const INPUT = 'mc-input w-full rounded-lg px-3 py-2.5 font-body text-sm transition-colors';

export interface ModelProgramsEditorController {
  items: EditorProgram[];
  deletedIds: string[];
  dirty: boolean;
  addItem: (kind: 'program' | 'addon') => void;
  updateItem: (key: string, patch: Partial<EditorProgram>) => void;
  removeItem: (item: EditorProgram) => void;
  resetFromState: (state: ModelProgramEditorState) => void;
  buildPayload: () => SyncModelProgramsInput;
}

function ProgramRow({
  item,
  onChange,
  onRemove,
}: {
  item: EditorProgram;
  onChange: (patch: Partial<EditorProgram>) => void;
  onRemove: () => void;
}) {
  const [editing, setEditing] = useState(!item.id && !item.isTemplate);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const priceText = item.price
    ? `${item.priceFrom ? 'от ' : ''}${formatMoneyRu(item.price)} ₽`
    : item.priceLabel || 'Цена не указана';
  const meta = item.kind === 'program' && item.durationMinutes ? `${item.durationMinutes} мин` : '';
  const hasSections = Boolean(item.sections?.some((s) => s.items.length > 0));

  const startCustomize = () => {
    onChange({ isTemplate: false, dirty: true });
    setEditing(true);
  };

  return (
    <div className={`rounded-xl border p-3.5 transition-colors ${item.selected ? 'border-[#d4af37]/45 bg-[#d4af37]/[0.06]' : 'mc-border mc-surface-2'}`}>
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={item.selected}
          onChange={(e) => onChange({ selected: e.target.checked })}
          className="mt-1 h-4 w-4 shrink-0 accent-[#d4af37]"
          aria-label={`Выбрать ${item.name || 'позицию'}`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="mc-text font-body text-sm font-semibold">
              {item.name || (item.kind === 'program' ? 'Новая программа' : 'Новая допуслуга')}
            </span>
            {item.isTravel ? (
              <span className="mc-pill mc-text-faint rounded-full border mc-border px-2 py-0.5 font-body text-[10px]">Обязательная позиция</span>
            ) : item.isTemplate ? (
              <span className="mc-pill mc-text-faint rounded-full border mc-border px-2 py-0.5 font-body text-[10px]">Шаблон</span>
            ) : (
              <span className="mc-gold rounded-full border border-[#d4af37]/25 bg-[#d4af37]/10 px-2 py-0.5 font-body text-[10px]">Своя</span>
            )}
          </div>
          <div className="mc-gold mt-1 font-body text-xs">
            {[priceText, meta].filter(Boolean).join(' · ')}
          </div>
          {item.description ? (
            <p className="mc-text-muted mt-1 whitespace-pre-line font-body text-xs leading-relaxed">{item.description}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {hasSections ? (
            <button
              type="button"
              onClick={() => setDetailsOpen((v) => !v)}
              title="Состав программы"
              aria-label={`Состав: ${item.name}`}
              className="mc-border mc-text-muted mc-hover-gold mc-hover-gold-text flex h-8 w-8 items-center justify-center rounded-lg border transition-colors"
            >
              <ChevronDown className={`h-4 w-4 transition-transform ${detailsOpen ? 'rotate-180' : ''}`} />
            </button>
          ) : null}
          {!editing ? (
            <button
              type="button"
              onClick={startCustomize}
              title={item.isTemplate ? 'Настроить под себя' : 'Изменить'}
              aria-label={`Изменить ${item.name}`}
              className="mc-border mc-text-muted mc-hover-gold mc-hover-gold-text flex h-8 w-8 items-center justify-center rounded-lg border transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {!item.isTravel && !editing ? (
            <button
              type="button"
              onClick={onRemove}
              title="Удалить"
              aria-label={`Удалить ${item.name}`}
              className="mc-border mc-text-faint flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:border-red-400/50 hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {detailsOpen && hasSections ? (
        <div className="mc-border mt-3 space-y-3 border-t pt-3">
          {item.sections!.map((section) => (
            <div key={section.title}>
              <p className="mc-text-2 font-body text-xs font-semibold">
                {section.title}{section.durationMinutes ? ` — ${section.durationMinutes} мин` : ''}:
              </p>
              <ul className="mc-text-muted mt-1 space-y-0.5 font-body text-xs">
                {section.items.map((line) => <li key={line}>• {line}</li>)}
              </ul>
            </div>
          ))}
        </div>
      ) : null}

      {editing ? (
        <div className="mc-border mt-4 space-y-3 border-t pt-4">
          <div>
            <label className={LABEL}>Название</label>
            <input
              value={item.name}
              onChange={(e) => onChange({ name: e.target.value })}
              placeholder={item.kind === 'program' ? 'Например, Расслабляющий релакс' : 'Например, Массаж стоп'}
              maxLength={150}
              className={INPUT}
            />
          </div>
          <div>
            <label className={LABEL}>Описание</label>
            <textarea
              value={item.description}
              onChange={(e) => onChange({ description: e.target.value })}
              placeholder="Что входит, особенности, условия…"
              maxLength={2000}
              rows={3}
              className={`${INPUT} resize-y`}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {item.kind === 'program' ? (
              <div>
                <label className={LABEL}>Длительность, мин</label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={item.durationMinutes}
                  onChange={(e) => onChange({ durationMinutes: e.target.value })}
                  placeholder="60"
                  className={INPUT}
                />
              </div>
            ) : null}
            <div className={item.kind === 'program' ? '' : 'col-span-2'}>
              <label className={LABEL}>Цена, ₽</label>
              <input
                type="number"
                min={0}
                step={100}
                value={item.price}
                onChange={(e) => onChange({ price: e.target.value, priceLabel: '' })}
                placeholder={item.isTravel ? 'Например, 8000' : '5000'}
                className={INPUT}
              />
            </div>
          </div>
          {item.isTravel && !item.price ? (
            <div>
              <label className={LABEL}>Подпись к цене (если цена не фиксирована)</label>
              <input
                value={item.priceLabel}
                onChange={(e) => onChange({ priceLabel: e.target.value })}
                placeholder="от 2 часов или от 20 000 ₽"
                maxLength={255}
                className={INPUT}
              />
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            {!item.id && !item.sourceProgramId ? (
              <button
                type="button"
                onClick={onRemove}
                className="mc-text-muted inline-flex items-center gap-1 rounded-lg px-3 py-2 font-body text-xs hover:text-red-400"
              >
                <X className="h-3.5 w-3.5" /> Отмена
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setEditing(false)}
              disabled={!item.name.trim()}
              className="rounded-lg bg-[#d4af37] px-4 py-2 font-body text-xs font-semibold text-black transition-opacity disabled:opacity-40"
            >
              Готово
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ModelProgramsEditor({
  controller,
}: {
  controller: ModelProgramsEditorController;
}) {
  const { items, addItem, updateItem, removeItem } = controller;
  const [poolOpen, setPoolOpen] = useState<Record<'program' | 'addon', boolean>>({ program: false, addon: false });

  return (
    <div className="space-y-6" data-qa="model-programs-editor">
      {(['program', 'addon'] as const).map((kind) => {
        const group = items.filter((it) => it.kind === kind);
        // Свои позиции, выбранные шаблоны, «Тёплая встреча» и «Выезд» — всегда на виду;
        // остальные шаблоны справочника сворачиваем, чтобы не растягивать мастер на тысячи пикселей.
        const primary = group.filter((it) => !it.isTemplate || it.selected || it.isTravel);
        const warm = group.find((it) => it.isTemplate && !it.selected && it.name === 'Warm Entry');
        const visible = warm && !primary.includes(warm) ? [...primary, warm] : primary;
        const pool = group.filter((it) => !visible.includes(it));

        return (
          <div key={kind} className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="mc-text-muted font-display text-[11px] font-semibold uppercase tracking-wide">
                {kind === 'program' ? 'Программы' : 'Дополнительные услуги'}
              </h3>
              <button
                type="button"
                onClick={() => addItem(kind)}
                className="mc-border mc-text-muted mc-hover-gold mc-hover-gold-text inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-body text-xs font-medium transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                {kind === 'program' ? 'Своя программа' : 'Своя допуслуга'}
              </button>
            </div>
            <div className="grid grid-cols-1 items-start gap-2.5">
              {visible.map((item) => (
                <ProgramRow
                  key={item.key}
                  item={item}
                  onChange={(patch) => updateItem(item.key, patch)}
                  onRemove={() => removeItem(item)}
                />
              ))}
              {visible.length === 0 && pool.length === 0 ? (
                <p className="mc-text-faint rounded-xl border border-dashed mc-border p-4 text-center font-body text-xs">
                  {kind === 'program' ? 'Добавьте свою программу' : 'Добавьте свою дополнительную услугу'}
                </p>
              ) : null}
            </div>
            {pool.length > 0 ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setPoolOpen((prev) => ({ ...prev, [kind]: !prev[kind] }))}
                  aria-expanded={poolOpen[kind]}
                  className="mc-border mc-text-muted mc-hover-gold mc-hover-gold-text inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-body text-xs transition-colors"
                >
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${poolOpen[kind] ? 'rotate-180' : ''}`} />
                  {poolOpen[kind]
                    ? 'Скрыть шаблоны справочника'
                    : `Выбрать из шаблонов справочника (${pool.length})`}
                </button>
                {poolOpen[kind] ? (
                  <div className="grid grid-cols-1 items-start gap-2.5">
                    {pool.map((item) => (
                      <ProgramRow
                        key={item.key}
                        item={item}
                        onChange={(patch) => updateItem(item.key, patch)}
                        onRemove={() => removeItem(item)}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      <p className="mc-text-faint font-body text-[11px] leading-relaxed">
        «Тёплая встреча» и другие позиции справочника можно использовать как есть или настроить под себя. Услугу «Выезд» можно включить/выключить и указать свою цену, но нельзя удалить. Все программы и дополнения исключают интим.
      </p>
    </div>
  );
}
