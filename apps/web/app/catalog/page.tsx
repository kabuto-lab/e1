import { CatalogRouteView } from '@/page/Home/CatalogRouteView';
import { DEFAULT_CATALOG_CITY, normalizeCatalogCity } from '@/lib/cities';

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ city?: string }>;
}) {
  const params = await searchParams;
  const city = normalizeCatalogCity(params?.city) || DEFAULT_CATALOG_CITY;
  return <CatalogRouteView city={city} hideStrips />;
}
