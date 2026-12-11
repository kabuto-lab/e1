import { ModelsCatalogPageClient } from './ModelsCatalogPageClient';
import { serverFetchModelsWithTotal } from '@/lib/api-server';
import { DEFAULT_CATALOG_CITY, normalizeCatalogCity } from '@/lib/cities';

export default async function ModelsPage({
  searchParams,
}: {
  searchParams: Promise<{ city?: string }>;
}) {
  const params = await searchParams;
  const city = normalizeCatalogCity(params?.city) || DEFAULT_CATALOG_CITY;
  const query = `orderBy=rating&order=desc&limit=20&city=${encodeURIComponent(city)}`;

  // При сбое SSR передаём undefined — клиент сам подгрузит каталог при монтировании.
  const catalog = await serverFetchModelsWithTotal(query);

  return (
    <ModelsCatalogPageClient
      initialModels={catalog?.items as any}
      initialTotal={catalog?.total ?? 0}
      initialCity={city}
    />
  );
}
