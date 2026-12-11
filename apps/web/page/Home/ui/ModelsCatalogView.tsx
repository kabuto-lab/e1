'use client';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import type { CatalogCardModel } from '@/components/CatalogModelCard';
import type { CatalogCity } from '@/lib/cities';
import { CTA } from '@/page/Home/ui';
import { ModelsLanding } from '@/page/Home/ui/ModelsLanding';
import { HomeFAQ, HowItWorks, Support, Verification } from '@/page/Home/ui/TrustContent';

/**
 * Единый вид каталога для `/` и `/models`:
 * одинаковые шапка, hero с городами, сетка карточек и нижние блоки.
 * Отличается только низ сетки: на главной — кнопка «Все модели», на /models — пагинация.
 */
export function ModelsCatalogView({
  initialModels,
  initialTotal,
  initialCity,
  mode = 'preview',
}: {
  initialModels?: CatalogCardModel[];
  initialTotal: number;
  initialCity: CatalogCity;
  mode?: 'preview' | 'full';
}) {
  return (
    <div className="pub-page">
      <Navbar />
      <ModelsLanding
        initialModels={initialModels}
        initialTotal={initialTotal}
        initialCity={initialCity}
        mode={mode}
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
