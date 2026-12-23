'use client';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import type { CatalogCardModel } from '@/components/CatalogModelCard';
import type { CatalogCity } from '@/lib/cities';
import type { ArticleCard } from '@/lib/api-client';
import { ModelsLanding } from '@/page/Home/ui/ModelsLanding';
import { HomeFAQ, TrustStrip } from '@/page/Home/ui/TrustContent';

/**
 * Главная страница с каталогом: шапка, фильтры, «Свежачок», «Топ анкеты», сетка анкет,
 * компактный блок доверия, FAQ и подвал.
 */
export function ModelsCatalogView({
  initialModels,
  initialTotal,
  initialCity,
  initialPromoted,
  initialFresh,
  initialJournal,
  hideStrips = false,
  initialView = 'all',
  onlineOnly = false,
}: {
  initialModels?: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
  initialPromoted?: CatalogCardModel[];
  initialFresh?: CatalogCardModel[];
  initialJournal?: ArticleCard[];
  /** /catalog: без полос «Свежачок»/«Журнал» — сразу сетка. */
  hideStrips?: boolean;
  /** /fresh: месячный «Свежачок» по дням. */
  initialView?: 'all' | 'fresh';
  /** /shift: «Все» с фильтром «В смене». */
  onlineOnly?: boolean;
}) {
  return (
    <div className="pub-page">
      <Navbar />
      <ModelsLanding
        initialModels={initialModels}
        initialTotal={initialTotal}
        initialCity={initialCity}
        initialPromoted={initialPromoted}
        initialFresh={initialFresh}
        initialJournal={initialJournal}
        hideStrips={hideStrips}
        initialView={initialView}
        onlineOnly={onlineOnly}
      />
      <TrustStrip />
      <HomeFAQ />
      <div id="contact">
        <Footer variant="home" />
      </div>
    </div>
  );
}
