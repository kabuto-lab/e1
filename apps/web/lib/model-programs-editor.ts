import type { ModelProgram } from '@/types/model';
import type { ModelProgramEditorState, SyncModelProgramsInput } from './api-client';

export interface EditorProgram {
  key: string;
  id?: string;
  sourceProgramId?: string;
  kind: 'program' | 'addon';
  category: ModelProgram['category'];
  name: string;
  description: string;
  price: string;
  priceFrom: boolean;
  priceLabel: string;
  durationMinutes: string;
  sections?: ModelProgram['sections'];
  selected: boolean;
  /** Неизменённый общий шаблон справочника — сохраняется по template.id без копии. */
  isTemplate: boolean;
  /** Well-known услуга «Выезд»: можно включить/выключить и настроить, но нельзя удалить. */
  isTravel: boolean;
  dirty: boolean;
}

export function buildEditorPrograms(state: ModelProgramEditorState): EditorProgram[] {
  const selected = new Set(state.selectedProgramIds);
  const overrideBySource = new Map(
    state.own.filter((p) => p.sourceProgramId).map((p) => [p.sourceProgramId!, p]),
  );
  const items: EditorProgram[] = [];

  for (const tpl of state.catalog) {
    const override = overrideBySource.get(tpl.id);
    const row = override ?? tpl;
    items.push({
      key: override ? `own:${override.id}` : `tpl:${tpl.id}`,
      id: override?.id,
      sourceProgramId: tpl.id,
      kind: row.kind,
      category: row.category,
      name: row.name,
      description: row.description ?? '',
      price: row.price ? String(Number(row.price)) : '',
      priceFrom: row.priceFrom,
      priceLabel: row.priceLabel ?? '',
      durationMinutes: row.durationMinutes ? String(row.durationMinutes) : '',
      sections: row.sections ?? undefined,
      selected: override ? selected.has(override.id) : selected.has(tpl.id),
      isTemplate: !override,
      isTravel: tpl.category === 'travel',
      dirty: false,
    });
  }

  for (const row of state.own) {
    if (row.sourceProgramId) continue;
    items.push({
      key: `own:${row.id}`,
      id: row.id,
      kind: row.kind,
      category: row.category,
      name: row.name,
      description: row.description ?? '',
      price: row.price ? String(Number(row.price)) : '',
      priceFrom: row.priceFrom,
      priceLabel: row.priceLabel ?? '',
      durationMinutes: row.durationMinutes ? String(row.durationMinutes) : '',
      sections: row.sections ?? undefined,
      selected: selected.has(row.id),
      isTemplate: false,
      isTravel: false,
      dirty: false,
    });
  }

  return items;
}

export function createCustomProgram(kind: 'program' | 'addon', clientKey: string): EditorProgram {
  return {
    key: clientKey,
    kind,
    category: kind === 'program' ? 'all_inclusive' : 'additional',
    name: '',
    description: '',
    price: '',
    priceFrom: false,
    priceLabel: '',
    durationMinutes: '',
    selected: true,
    isTemplate: false,
    isTravel: false,
    dirty: true,
  };
}

export function buildSyncPayload(items: EditorProgram[], deletedIds: string[]): SyncModelProgramsInput {
  const selectedIds: string[] = [];
  const upserts: NonNullable<SyncModelProgramsInput['upserts']> = [];

  for (const item of items) {
    if (item.isTemplate && !item.dirty) {
      if (item.selected && item.sourceProgramId) selectedIds.push(item.sourceProgramId);
      continue;
    }
    if (item.id && !item.dirty) {
      if (item.selected) selectedIds.push(item.id);
      continue;
    }
    upserts.push({
      clientKey: item.key,
      id: item.id,
      sourceProgramId: item.sourceProgramId,
      kind: item.kind,
      name: item.name.trim(),
      description: item.description.trim() || null,
      durationMinutes: item.kind === 'program' && item.durationMinutes.trim()
        ? Number(item.durationMinutes)
        : null,
      price: item.price.trim() || null,
      priceFrom: item.priceFrom,
      priceLabel: item.priceLabel.trim() || null,
      selected: item.selected,
    });
  }

  return { selectedIds, upserts, deleteIds: deletedIds };
}
