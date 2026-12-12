import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Поддержка — My Muse',
  description: 'Поможем с вопросами по работе каталога, верификацией и размещением анкет моделей.',
};

export default function ContactsLayout({ children }: { children: ReactNode }) {
  return children;
}
