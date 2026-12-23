import { Home } from '@/page/Home';
import { CatalogRouteView } from '@/page/Home/CatalogRouteView';
import { serverFetchMassageMode, serverFetchModelsWithTotal, serverFetchPreviewModels } from '@/lib/api-server';
import { DEFAULT_CATALOG_CITY, normalizeCatalogCity } from '@/lib/cities';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ city?: string }>;
}) {
  const params = await searchParams;
  const city = normalizeCatalogCity(params?.city) || DEFAULT_CATALOG_CITY;

  const massageMode = await serverFetchMassageMode();
  if (massageMode.enabled) {
    const cityQuery = `city=${encodeURIComponent(city)}`;
    const [catalog, fallbackPreview] = await Promise.all([
      serverFetchModelsWithTotal(`orderBy=rating&order=desc&limit=20&${cityQuery}`),
      serverFetchPreviewModels(),
    ]);
    return (
      <Home
        initialCatalog={fallbackPreview}
        initialModels={catalog?.items as any}
        initialTotal={catalog?.total ?? 0}
        initialCity={city}
      />
    );
  }

  // Эскорт-режим: главная показывает тот же каталог, что и /catalog.
  return <CatalogRouteView city={city} />;
}
