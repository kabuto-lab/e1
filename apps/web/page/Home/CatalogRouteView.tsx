import type { Metadata } from 'next';
import { fetchCatalogRouteData } from '@/page/Home/catalogRouteData';
import { ModelsCatalogView } from '@/page/Home/ui/ModelsCatalogView';
import type { CatalogCity } from '@/lib/cities';

export const metadata: Metadata = {
  title: 'Все анкеты — My Muse',
  description: 'Каталог проверенных анкет моделей: фильтры по городу, параметрам, цене и программам.',
};

/** «Все анкеты» (/catalog) — отдельная страница полного каталога с фильтрами (bare, без полос витрины). */
export async function CatalogRouteView({ city, bare = false }: { city: CatalogCity; bare?: boolean }) {
  const data = await fetchCatalogRouteData(city);
  return <ModelsCatalogView {...data} bare={bare} />;
}
