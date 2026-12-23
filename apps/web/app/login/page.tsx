"use client";

import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { CatalogSectionsBar } from '@/components/CatalogSectionsBar';
import { useMassageMode } from '@/hooks/useMassageMode';
import { Auth } from '@/page/Auth';
import { useRouter } from 'next/navigation';
import { Suspense, useEffect } from 'react';

export default function LoginPage() {
  const isMassageMode = useMassageMode();
  const router = useRouter();

  useEffect(() => {
    if (isMassageMode.enabled) router.replace('/');
  }, [isMassageMode.enabled, router]);
  
  if (isMassageMode.enabled) return null;
  
  return (
    <div className="pub-page pub-auth-bg flex min-h-screen flex-col pt-[var(--site-header-height)]">
      <Header variant="page" />
        <CatalogSectionsBar />
      <Suspense fallback={null}>
        <Auth />
      </Suspense>
      <Footer />
    </div>
  );
}
