'use client';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { useMassageMode } from '@/hooks/useMassageMode';
import { About, Catalog, CTA, Hero } from '@/page/Home/ui';
import { ModelsCatalogView } from '@/page/Home/ui/ModelsCatalogView';
import type { CatalogCardModel } from '@/components/CatalogModelCard';
import type { CatalogCity } from '@/lib/cities';
import { Profile } from "@/types/model";

interface IProps {
    initialCatalog: Profile[];
    initialModels?: CatalogCardModel[];
    initialTotal: number;
    initialCity: CatalogCity;
    initialPromoted?: CatalogCardModel[];
    initialFresh?: CatalogCardModel[];
}

export const Home = ({ initialCatalog, initialModels, initialTotal, initialCity, initialPromoted, initialFresh }: IProps) => {
    const massage = useMassageMode();

    if (!massage.enabled) {
        return (
            <ModelsCatalogView
                initialModels={initialModels}
                initialTotal={initialTotal}
                initialCity={initialCity}
                initialPromoted={initialPromoted}
                initialFresh={initialFresh}
            />
        );
    }

    return (
        <div className="bg-[#0a0a0a] text-white">
            <Navbar />
            <Hero />
            <About />
            <Catalog initialCatalog={initialCatalog} />
            <CTA />
            <div id="contact">
                <Footer variant="home" />
            </div>
        </div>
    )
};
