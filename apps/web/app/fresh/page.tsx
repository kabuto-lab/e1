import type { Metadata } from 'next';
import { CatalogRouteView } from '@/page/Home/CatalogRouteView';
import { DEFAULT_CATALOG_CITY, normalizeCatalogCity } from '@/lib/cities';

export const metadata: Metadata = {
  title: 'Свежачок — новые анкеты за месяц — My Muse',
  description: 'Новые анкеты моделей за последний месяц — с разбивкой по дням регистрации.',
};

/** «Свежачок» — отдельный роут месячного вида (не search-параметр). */
export default async function FreshPage({
  searchParams,
}: {
  searchParams: Promise<{ city?: string }>;
}) {
  const params = await searchParams;
  const city = normalizeCatalogCity(params?.city) || DEFAULT_CATALOG_CITY;
  return <CatalogRouteView city={city} hideStrips initialView="fresh" />;
}
