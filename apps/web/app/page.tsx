import { Home } from '@/page/Home';
import { serverFetchModelsWithTotal, serverFetchPreviewModels } from '@/lib/api-server';
import { DEFAULT_CATALOG_CITY, normalizeCatalogCity } from '@/lib/cities';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ city?: string }>;
}) {
  const params = await searchParams;
  const city = normalizeCatalogCity(params?.city) || DEFAULT_CATALOG_CITY;
  const query = `orderBy=rating&order=desc&limit=20&city=${encodeURIComponent(city)}`;

  const [catalog, fallbackPreview] = await Promise.all([
    serverFetchModelsWithTotal(query),
    // Для массажного режима сохраняем прежний источник превью мастеров/моделей.
    serverFetchPreviewModels(),
  ]);

  return (
    <Home
      initialCatalog={fallbackPreview}
      initialModels={(catalog?.items as any) ?? []}
      initialTotal={catalog?.total ?? 0}
      initialCity={city}
    />
  );
}
