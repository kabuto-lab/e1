import type { Metadata } from 'next';
import { CatalogRouteView } from '@/page/Home/CatalogRouteView';
import { DEFAULT_CATALOG_CITY, normalizeCatalogCity } from '@/lib/cities';

export const metadata: Metadata = {
  title: 'В смене — анкеты онлайн — My Muse',
  description: 'Анкеты моделей, которые сейчас в смене: активный оплаченный день показа и открытые контакты.',
};

/** «В смене» — «Все анкеты» с включённым фильтром по онлайну. */
export default async function ShiftPage({
  searchParams,
}: {
  searchParams: Promise<{ city?: string }>;
}) {
  const params = await searchParams;
  const city = normalizeCatalogCity(params?.city) || DEFAULT_CATALOG_CITY;
  return <CatalogRouteView city={city} hideStrips onlineOnly />;
}
