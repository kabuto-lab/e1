import type { Metadata } from 'next';
import { fetchCatalogRouteData } from '@/page/Home/catalogRouteData';
import { ModelsCatalogView } from '@/page/Home/ui/ModelsCatalogView';
import type { CatalogCity } from '@/lib/cities';

export const metadata: Metadata = {
  title: 'Все анкеты — My Muse',
  description: 'Каталог проверенных анкет моделей: фильтры по городу, параметрам, цене и программам.',
};

interface CatalogRouteViewProps {
  city: CatalogCity;
  /** /catalog — без полос «Свежачок»/«Журнал». */
  hideStrips?: boolean;
  /** /fresh — месячный «Свежачок» по дням. */
  initialView?: 'all' | 'fresh';
}

/** Общий роут каталога: главная, «Все анкеты» (/catalog) и «Свежачок» (/fresh). */
export async function CatalogRouteView({ city, hideStrips = false, initialView = 'all' }: CatalogRouteViewProps) {
  const data = await fetchCatalogRouteData(city);
  return <ModelsCatalogView {...data} hideStrips={hideStrips} initialView={initialView} />;
}
