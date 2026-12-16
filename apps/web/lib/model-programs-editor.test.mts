import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEditorPrograms, buildSyncPayload, createCustomProgram } from './model-programs-editor.ts';

const tpl = (overrides: Record<string, unknown> = {}) => ({
  id: 'tpl-1',
  slug: 'warm-entry',
  kind: 'program',
  category: 'hourly',
  ownerModelId: null,
  sourceProgramId: null,
  name: 'Warm Entry',
  russianName: 'Тёплая встреча',
  description: 'Шаблон',
  price: '10000.00',
  priceFrom: false,
  priceLabel: null,
  durationMinutes: 60,
  mastersCount: null,
  sections: null,
  sortOrder: 10,
  isActive: true,
  createdAt: '2026-12-15T00:00:00Z',
  updatedAt: '2026-12-15T00:00:00Z',
  ...overrides,
});

const travel = tpl({
  id: 'tpl-travel',
  slug: 'travel',
  kind: 'addon',
  category: 'travel',
  name: 'Выезд',
  price: null,
  priceLabel: 'от 2 часов или от 20 000 ₽',
});

test('buildEditorPrograms: неизменённый шаблон остаётся шаблоном, выезд получает флаг isTravel', () => {
  const items = buildEditorPrograms({ catalog: [tpl(), travel], own: [], selectedProgramIds: ['tpl-1'] });
  assert.equal(items.length, 2);
  assert.equal(items[0].isTemplate, true);
  assert.equal(items[0].selected, true);
  assert.equal(items[1].isTravel, true);
  assert.equal(items[1].selected, false);
});

test('buildEditorPrograms: переопределение шаблона моделью заменяет карточку шаблона без дубля', () => {
  const own = tpl({
    id: 'own-travel',
    ownerModelId: 'm1',
    sourceProgramId: 'tpl-travel',
    price: '8000.00',
    priceLabel: null,
    description: 'По городу',
  });
  const items = buildEditorPrograms({ catalog: [travel], own: [own], selectedProgramIds: ['own-travel'] });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'own-travel');
  assert.equal(items[0].isTemplate, false);
  assert.equal(items[0].isTravel, true);
  assert.equal(items[0].price, '8000');
});

test('buildSyncPayload: шаблоны идут в selectedIds, новые и изменённые — в upserts', () => {
  const items = buildEditorPrograms({ catalog: [tpl()], own: [], selectedProgramIds: ['tpl-1'] });
  const custom = createCustomProgram('program', 'new:1');
  custom.name = 'Авторская';
  custom.price = '12000';
  custom.durationMinutes = '90';
  items.push(custom);

  const payload = buildSyncPayload(items, ['deleted-1']);
  assert.deepEqual(payload.selectedIds, ['tpl-1']);
  assert.equal(payload.upserts?.length, 1);
  assert.deepEqual(payload.upserts?.[0], {
    clientKey: 'new:1',
    id: undefined,
    sourceProgramId: undefined,
    kind: 'program',
    name: 'Авторская',
    description: null,
    durationMinutes: 90,
    price: '12000',
    priceFrom: false,
    priceLabel: null,
    selected: true,
  });
  assert.deepEqual(payload.deleteIds, ['deleted-1']);
});
