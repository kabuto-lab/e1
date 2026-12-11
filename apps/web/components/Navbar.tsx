'use client';

import { Header } from '@/components/Header';

export function Navbar({ showCitySwitcher = false }: { showCitySwitcher?: boolean }) {
  return <Header variant="home" showCitySwitcher={showCitySwitcher} />;
}
