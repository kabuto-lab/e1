import { Home } from '@/page/Home';
import { serverFetchArticles, serverFetchMassageMode, serverFetchModels, serverFetchModelsWithTotal, serverFetchPreviewModels, serverFetchPromotedModels } from '@/lib/api-server';
import { DEFAULT_CATALOG_CITY, normalizeCatalogCity } from '@/lib/cities';
import type { CatalogCardModel } from '@/components/CatalogModelCard';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ city?: string }>;
}) {
  const params = await searchParams;
  const city = normalizeCatalogCity(params?.city) || DEFAULT_CATALOG_CITY;
  const cityQuery = `city=${encodeURIComponent(city)}`;
  const freshAfter = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const massageMode = await serverFetchMassageMode();
  if (massageMode.enabled) {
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

  const promoted = await serverFetchPromotedModels(`${cityQuery}&limit=24`);
  const excludeIds = promoted.map((p) => p.id).filter(Boolean);
  const [catalog, fresh, journal] = await Promise.all([
    serverFetchModelsWithTotal(
      `orderBy=rating&order=desc&limit=20&${cityQuery}${excludeIds.length > 0 ? `&excludeIds=${encodeURIComponent(excludeIds.join(','))}` : ''}`,
    ),
    serverFetchModels(`${cityQuery}&createdAfter=${encodeURIComponent(freshAfter)}&orderBy=createdAt&order=desc&limit=12`),
    serverFetchArticles(),
  ]);

  return (
    <Home
      initialCatalog={[]}
      initialModels={catalog?.items as any}
      initialTotal={catalog?.total ?? 0}
      initialCity={city}
      initialPromoted={promoted}
      initialFresh={fresh as unknown as CatalogCardModel[]}
      initialJournal={journal as unknown as import('@/lib/api-client').ArticleCard[]}
    />
  );
}
