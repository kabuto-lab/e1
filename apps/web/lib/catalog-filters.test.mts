import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogParams, countActiveFilters, DEFAULT_CATALOG_FILTERS, hasActiveFilters, sanitizeFilterNumber } from './catalog-filters.ts';

test('sanitizeFilterNumber — только цифры, без ведущих нулей, с ограничением длины', () => {
  assert.equal(sanitizeFilterNumber('abc'), '');
  assert.equal(sanitizeFilterNumber('007'), '7');
  assert.equal(sanitizeFilterNumber('0'), '0');
  assert.equal(sanitizeFilterNumber('5 000 ₽'), '5000');
  assert.equal(sanitizeFilterNumber('170,5'), '1705');
  assert.equal(sanitizeFilterNumber('1234567890123', 7), '1234567');
});

test('дефолтные фильтры → базовые параметры каталога', () => {
  const p = buildCatalogParams(DEFAULT_CATALOG_FILTERS, 'Москва', 0, 20);
  assert.equal(p.get('orderBy'), 'rating');
  assert.equal(p.get('order'), 'desc');
  assert.equal(p.get('limit'), '20');
  assert.equal(p.get('city'), 'Москва');
  assert.equal(p.has('offset'), false);
  assert.equal(p.has('search'), false);
  assert.equal(p.has('availabilityStatus'), false);
  assert.equal(hasActiveFilters(DEFAULT_CATALOG_FILTERS), false);
});

test('все фильтры и сортировка попадают в query, offset только при > 0', () => {
  const p = buildCatalogParams({
    search: '  Анна ',
    onlineOnly: true,
    priceMin: '3000',
    priceMax: '15000',
    ageMin: '21',
    ageMax: '30',
    heightMin: '165',
    heightMax: '178',
    weightMin: '50',
    weightMax: '65',
    bustMin: '2',
    bustMax: '4',
    sort: 'price_asc',
  }, 'Сочи', 40, 20);
  assert.equal(p.get('orderBy'), 'price');
  assert.equal(p.get('order'), 'asc');
  assert.equal(p.get('offset'), '40');
  assert.equal(p.get('city'), 'Сочи');
  assert.equal(p.get('search'), 'Анна');
  assert.equal(p.get('availabilityStatus'), 'online');
  assert.equal(p.get('priceMin'), '3000');
  assert.equal(p.get('priceMax'), '15000');
  assert.equal(p.get('ageMin'), '21');
  assert.equal(p.get('ageMax'), '30');
  assert.equal(p.get('heightMin'), '165');
  assert.equal(p.get('heightMax'), '178');
  assert.equal(p.get('weightMin'), '50');
  assert.equal(p.get('weightMax'), '65');
  assert.equal(p.get('bustMin'), '2');
  assert.equal(p.get('bustMax'), '4');
});

test('countActiveFilters — каждое заполненное поле и нестандартная сортировка', () => {
  assert.equal(countActiveFilters({ ...DEFAULT_CATALOG_FILTERS, search: '   ' }), 0);
  assert.equal(countActiveFilters({ ...DEFAULT_CATALOG_FILTERS, onlineOnly: true, priceMin: '5000', sort: 'price_desc' }), 3);
});
