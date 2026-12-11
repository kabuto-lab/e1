'use client';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { useMassageMode } from '@/hooks/useMassageMode';
import { About, Catalog, CTA, Hero } from '@/page/Home/ui';
import { ModelsLanding } from '@/page/Home/ui/ModelsLanding';
import { HomeFAQ, HowItWorks, Support, Verification } from './ui/TrustContent';
import type { CatalogCardModel } from '@/components/CatalogModelCard';
import type { CatalogCity } from '@/lib/cities';
import { Profile } from "@/types/model";

interface IProps {
    initialCatalog: Profile[];
    initialModels: CatalogCardModel[];
    initialTotal: number;
    initialCity: CatalogCity;
}

export const Home = ({ initialCatalog, initialModels, initialTotal, initialCity }: IProps) => {
    const massage = useMassageMode();

    if (!massage.enabled) {
        return (
            <div className="pub-page">
                <Navbar showCitySwitcher />
                <ModelsLanding initialModels={initialModels} initialTotal={initialTotal} initialCity={initialCity} />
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
