'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';

/** Сворачиваемый спойлер с тарифами и правилами (по умолчанию закрыт, чтобы не перегружать экран). */
export function TariffSpoiler({
  title = 'Тарифы и как это работает',
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section className="mc-card overflow-hidden rounded-xl">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-qa-tariff-spoiler
        className="mc-hover-row flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors"
      >
        <span className="flex items-center gap-2 font-body text-sm font-medium mc-text-2">
          <Info className="mc-gold h-4 w-4 shrink-0" />
          {title}
        </span>
        {open ? <ChevronUp className="mc-text-muted h-4 w-4 shrink-0" /> : <ChevronDown className="mc-text-muted h-4 w-4 shrink-0" />}
      </button>
      {open ? (
        <div data-qa-tariff-spoiler-body className="mc-border mc-surface-2 space-y-2.5 border-t px-4 py-3.5 font-body text-xs leading-relaxed mc-text-muted">
          {children}
        </div>
      ) : null}
    </section>
  );
}
