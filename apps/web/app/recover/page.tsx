"use client";

import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { CatalogSectionsBar } from '@/components/CatalogSectionsBar';
import { Recover } from '@/page/Recover';
import { Suspense } from 'react';

export default function RecoverPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#0a0a0a] pt-[var(--site-header-height)]">
      <Header variant="page" />
        <CatalogSectionsBar />
      <Suspense fallback={null}>
        <Recover />
      </Suspense>
      <Footer />
    </div>
  );
}
