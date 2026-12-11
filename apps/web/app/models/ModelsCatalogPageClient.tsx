'use client';

import { useMassageMode } from '@/hooks/useMassageMode';
import { ModelsClientPage } from './ModelsClientPage';
import { ModelsCatalogView } from '@/page/Home/ui/ModelsCatalogView';
import type { CatalogCardModel } from '@/components/CatalogModelCard';
import type { CatalogCity } from '@/lib/cities';

export function ModelsCatalogPageClient({
  initialModels,
  initialTotal,
  initialCity,
}: {
  initialModels?: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
}) {
  const massage = useMassageMode();

  if (massage.enabled) {
    return <ModelsClientPage initialModels={initialModels as any} initialTotalCount={initialTotal} />;
  }

  return (
    <ModelsCatalogView
      mode="full"
      initialModels={initialModels}
      initialTotal={initialTotal}
      initialCity={initialCity}
    />
  );
}
