const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const web = path.resolve(__dirname, '../apps/web');

// Execute the real modules while replacing only network/context dependencies.
function load(relative, mocks = {}, globals = {}) {
  const filename = path.join(web, relative);
  const source = process.env.CATALOG_TEST_BASE
    ? execFileSync('git', ['show', `${process.env.CATALOG_TEST_BASE}:apps/web/${relative}`], { cwd: path.join(web, '../..'), encoding: 'utf8' })
    : fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const customRequire = name => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    if (name.startsWith('@/')) {
      const target = name.slice(2);
      return load(fs.existsSync(path.join(web, `${target}.ts`)) ? `${target}.ts` : `${target}.tsx`, mocks, globals);
    }
    return require(name);
  };
  vm.runInNewContext(output, { module, exports: module.exports, require: customRequire, process, console, URLSearchParams, ...globals }, { filename });
  return module.exports;
}

test('failed SSR request remains a failure rather than a successful empty catalog', async () => {
  for (const fetch of [async () => { throw new Error('offline'); }, async () => ({ ok: false })]) {
    const api = load('lib/api-server.ts', {}, { fetch });
    assert.equal(await api.serverFetchModelsWithTotal(), null);
  }
});

test('a genuinely empty successful catalog remains valid server data', async () => {
  const api = load('lib/api-server.ts', {}, { fetch: async () => ({ ok: true, json: async () => [], headers: new Headers({ 'X-Total-Count': '0' }) }) });
  const result = await api.serverFetchModelsWithTotal();
  assert.equal(result.total, 0);
  assert.equal(result.items.length, 0);
});

test('successful SSR keeps the API pagination total', async () => {
  const api = load('lib/api-server.ts', {}, { fetch: async () => ({ ok: true, json: async () => [{ id: 'fixture' }], headers: new Headers({ 'X-Total-Count': '37' }) }) });
  const result = await api.serverFetchModelsWithTotal();
  assert.equal(result.total, 37);
  assert.equal(result.items.length, 1);
});

test('home page renders catalog route view with the requested city', async () => {
  const { default: page } = load('app/page.tsx', {
    '@/page/Home': { Home: () => null },
    '@/page/Home/CatalogRouteView': { CatalogRouteView: () => null },
    '@/lib/api-server': {
      serverFetchModelsWithTotal: async () => null,
      serverFetchPreviewModels: async () => [],
      serverFetchMassageMode: async () => ({ enabled: false, catalogMode: 'open', siteName: 'My Muse', landingMode: 'main' }),
    },
  });
  const element = await page({ searchParams: Promise.resolve({ city: 'Сочи' }) });
  assert.equal(element.props.city, 'Сочи');
});

test('catalog route data keeps SSR failure as undefined initialModels so the mount effect fetches', async () => {
  const { fetchCatalogRouteData } = load('page/Home/catalogRouteData.ts', {
    '@/lib/api-server': {
      serverFetchModelsWithTotal: async () => null,
      serverFetchModels: async () => [],
      serverFetchPromotedModels: async () => [],
      serverFetchArticles: async () => [],
    },
  });
  const data = await fetchCatalogRouteData('Москва');
  assert.equal(data.initialModels, undefined);
  assert.equal(data.initialTotal, 0);
  assert.equal(data.initialJournal.length, 0);
});

test('successful empty SSR is not converted into an unavailable request', async () => {
  const { fetchCatalogRouteData } = load('page/Home/catalogRouteData.ts', {
    '@/lib/api-server': {
      serverFetchModelsWithTotal: async () => ({ items: [], total: 0 }),
      serverFetchModels: async () => [],
      serverFetchPromotedModels: async () => [],
      serverFetchArticles: async () => [],
    },
  });
  const data = await fetchCatalogRouteData('Сочи');
  assert.equal(data.initialModels.length, 0);
  assert.equal(data.initialTotal, 0);
});

test('server-provided profiles and pagination render on the home page in the first HTML pass', () => {
  const { ModelsLanding } = load('page/Home/ui/ModelsLanding.tsx', {
    '@/components/CitySwitcher': { CitySwitcher: () => null },
    '@/components/CatalogModelCard': {
      CatalogModelCard: ({ model }) => React.createElement('a', { href: `/models/${model.slug}` }, model.displayName),
    },
    '@/components/AuthProvider': { useAuth: () => ({ user: null }) },
    '@/lib/api-client': { __esModule: true, default: {}, api: {} },
  });
  const items = Array.from({ length: 20 }, (_, i) => ({
    id: `catalog-fixture-${i}`,
    slug: `catalog-fixture-${i}`,
    displayName: i === 0 ? 'Catalog fixture' : `Model ${i}`,
    userId: 'fixture-owner',
    managerId: null,
  }));
  const html = renderToStaticMarkup(
    React.createElement(ModelsLanding, { initialModels: items, initialTotal: 30, initialCity: 'Москва' }),
  );
  assert.match(html, /href="\/models\/catalog-fixture-0"/);
  assert.match(html, /Catalog fixture/);
  assert.match(html, /aria-label="Страницы каталога"/);
  assert.doesNotMatch(html, /Все модели — /);
});

test('catalog sections bar renders home/all/fresh/journal sections and journal strip cards', () => {
  const { ModelsLanding } = load('page/Home/ui/ModelsLanding.tsx', {
    '@/components/CitySwitcher': { CitySwitcher: () => null },
    '@/components/CatalogModelCard': {
      CatalogModelCard: ({ model }) => React.createElement('a', { href: `/models/${model.slug}` }, model.displayName),
    },
    '@/components/ArticleCover': { ArticleCover: ({ title }) => React.createElement('span', null, `cover:${title}`) },
    '@/components/AuthProvider': { useAuth: () => ({ user: null }) },
    '@/lib/api-client': { __esModule: true, default: {}, api: {} },
  });
  const items = Array.from({ length: 4 }, (_, i) => ({
    id: `m${i}`, slug: `model-${i}`, displayName: `Model ${i}`, userId: null, managerId: null,
  }));
  const html = renderToStaticMarkup(
    React.createElement(ModelsLanding, {
      initialModels: items,
      initialTotal: 30,
      initialCity: 'Москва',
      initialJournal: [
        { id: 'a1', slug: 'pervaya', title: 'Первая статья', subtitle: null, imageUrl: null, publishedAt: '2026-12-20T12:00:00Z' },
      ],
    }),
  );
  assert.match(html, /data-qa="catalog-sections-bar"/);
  assert.match(html, /data-qa="section-home"/);
  assert.match(html, /data-qa="section-all"/);
  assert.match(html, /data-qa="section-fresh"/);
  assert.match(html, /href="\/articles"/);
  assert.match(html, /data-qa="journal-strip"/);
  assert.match(html, /href="\/articles\/pervaya"/);
  assert.match(html, /cover:Первая статья/);
});

test('catalog filters drawer renders programs and subtitle no longer mentions removed reviews', () => {
  const { CatalogFiltersPanel } = load('components/CatalogFiltersPanel.tsx', {
    '@/components/SelectDropdown': { SelectDropdown: () => null },
  });
  const html = renderToStaticMarkup(
    React.createElement(CatalogFiltersPanel, {
      drawer: true,
      value: {
        search: '', districtOrMetro: '', onlineOnly: false, premiumOnly: false, hasVideoOnly: false,
        priceMin: '', priceMax: '', ageMin: '', ageMax: '', heightMin: '', heightMax: '',
        weightMin: '', weightMax: '', bustMin: '', bustMax: '', programIds: [], sort: 'default',
      },
      onChange() {},
      resultCount: 3,
      loading: false,
      programs: [{ id: 'p1', name: 'Classic', russianName: 'Классическая', kind: 'program', category: 'hourly', price: 16000, isActive: true }],
    }),
  );
  assert.match(html, /Классическая/);
  assert.match(html, /16/);
  const landingSource = fs.readFileSync(path.join(web, 'page/Home/ui/ModelsLanding.tsx'), 'utf8');
  assert.match(landingSource, /programs=\{programs\}/);
  assert.doesNotMatch(landingSource, /отзывы/);
});

test('catalog card renders name/params without a duplicated Top badge and seed creates paid placement slots', () => {
  const { CatalogModelCard } = load('components/CatalogModelCard.tsx', {
    'next/image': { __esModule: true, default: () => null },
    'next/link': { __esModule: true, default: ({ children, href }) => React.createElement('a', { href }, children) },
    'next/navigation': { useRouter: () => ({ push() {} }) },
    '@/components/ModelFavoriteButton': { ModelFavoriteButton: () => null },
  });
  const html = renderToStaticMarkup(
    React.createElement(CatalogModelCard, { model: { id: 'b1', slug: 'b1', displayName: 'Буст', activeBoostTier: 'home' } }),
  );
  assert.match(html, /Буст/);
  assert.doesNotMatch(html, /Топ/);
  const seed = fs.readFileSync(path.resolve(web, '../api/src/scripts/seed-models-simple.ts'), 'utf8');
  assert.match(seed, /INSERT INTO model_placement_slots/);
});

test('retired /models route redirects to /#catalog and header keeps city select without duplicated left nav', () => {
  const config = require(path.join(web, 'next.config.js'));
  assert.equal(fs.existsSync(path.join(web, 'app/models/page.tsx')), false);
  return config.redirects().then((rules) => {
    assert.ok(rules.some((r) => r.source === '/models' && r.destination === '/#catalog' && r.permanent === true));
    const headerSource = fs.readFileSync(path.join(web, 'components/Header.tsx'), 'utf8');
    assert.match(headerSource, /CitySwitcher/);
    assert.doesNotMatch(headerSource, /MAIN_NAV|SiteHeaderCrumbs|segment\?:/);
    assert.match(headerSource, /интим-услуги запрещены/);
    assert.match(headerSource, /только массаж/);
    assert.doesNotMatch(headerSource, /Проверенные анкеты/);
  });
});
