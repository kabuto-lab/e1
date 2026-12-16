import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Вопросы и ответы — My Muse',
  description: 'Как выбрать проверенную анкету модели, связаться с ней напрямую и разместить свою анкету в каталоге.',
};

export default function HelpLayout({ children }: { children: ReactNode }) {
  return children;
}
