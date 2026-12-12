'use client';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import type { CatalogCardModel } from '@/components/CatalogModelCard';
import type { CatalogCity } from '@/lib/cities';
import { CTA } from '@/page/Home/ui';
import { ModelsLanding } from '@/page/Home/ui/ModelsLanding';
import { HomeFAQ, HowItWorks, Support, Verification } from '@/page/Home/ui/TrustContent';

/**
 * Главная страница с каталогом: шапка, hero с городами, сетка карточек с пагинацией и нижние блоки.
 */
export function ModelsCatalogView({
  initialModels,
  initialTotal,
  initialCity,
}: {
  initialModels?: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
}) {
  return (
    <div className="pub-page">
      <Navbar />
      <ModelsLanding
        initialModels={initialModels}
        initialTotal={initialTotal}
        initialCity={initialCity}
      />
      <Verification />
      <HowItWorks />
      <HomeFAQ />
      <Support />
      <CTA />
      <div id="contact">
        <Footer variant="home" />
      </div>
    </div>
  );
}
