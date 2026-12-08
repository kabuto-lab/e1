'use client';

/**
 * BookingProgramPicker — мультивыбор программ/допуслуг модели в модалках брони.
 *
 * Используется в BookingTonModal (залогиненный клиент) и GuestBookingModal (гость),
 * чтобы выбор и расчёт вели себя одинаково. Позиции группируются по kind:
 * «Программы» / «Допуслуги». Позиции с гибкими условиями (priceFrom / без числовой
 * цены) помечают итог как «от» — финальную стоимость подтверждает менеджер.
 */

import { useMemo } from 'react';
import { Check, Sparkles } from 'lucide-react';
import type { ModelProgram } from '@/types/model';

/** Цена позиции для строки выбора: «5 000 ₽», «от 5 000 ₽» или priceLabel («Обсуждается»). */
export function programPriceLabel(p: ModelProgram): string {
  if (p.price != null) {
    return `${p.priceFrom ? 'от ' : ''}${Number(p.price).toLocaleString('ru-RU')} ₽`;
  }
  return p.priceLabel?.trim() || 'Обсуждается';
}

/** Сумма выбранных позиций с числовой ценой; «обсуждается лично» (price=NULL) в сумму не входит. */
export function sumSelectedPrograms(programs: ModelProgram[], selectedIds: string[]): number {
  return programs.reduce(
    (acc, p) => (selectedIds.includes(p.id) && p.price != null ? acc + Number(p.price) : acc),
    0,
  );
}

/** Итог считается «от», если среди выбранных есть позиция с priceFrom или без числовой цены. */
export function hasApproxSelected(programs: ModelProgram[], selectedIds: string[]): boolean {
  return programs.some((p) => selectedIds.includes(p.id) && (p.priceFrom || p.price == null));
}

interface IProps {
  programs: ModelProgram[];
  selectedIds: string[];
  onToggle: (id: string) => void;
}

export function BookingProgramPicker({ programs, selectedIds, onToggle }: IProps) {
  const byKind = useMemo(
    () => ({
      program: programs.filter((p) => p.kind === 'program'),
      addon: programs.filter((p) => p.kind === 'addon'),
    }),
    [programs],
  );

  if (programs.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <span className="font-body text-xs text-white/50 flex items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5" /> Программы и допуслуги
        <span className="text-white/25">(необязательно, можно несколько)</span>
      </span>
      {(['program', 'addon'] as const).map((kind) =>
        byKind[kind].length > 0 ? (
          <div key={kind} className="flex flex-col gap-1">
            <span className="font-body text-[11px] uppercase tracking-wide text-white/30">
              {kind === 'program' ? 'Программы' : 'Допуслуги'}
            </span>
            <div className="flex flex-col gap-1">
              {byKind[kind].map((p) => {
                const checked = selectedIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onToggle(p.id)}
                    aria-pressed={checked}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                      checked
                        ? 'border-[#d4af37]/50 bg-[#d4af37]/10'
                        : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          checked ? 'border-[#d4af37] bg-[#d4af37] text-black' : 'border-white/20 text-transparent'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                      </span>
                      <span className="font-body text-sm text-white/90 truncate">
                        {p.russianName || p.name}
                      </span>
                    </span>
                    <span className={`font-body text-xs shrink-0 ${checked ? 'text-[#d4af37]' : 'text-white/40'}`}>
                      {programPriceLabel(p)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null,
      )}
      {hasApproxSelected(programs, selectedIds) ? (
        <p className="font-body text-[11px] text-white/35">
          Часть позиций с гибкими условиями — итог «от», финальную стоимость подтвердит менеджер.
        </p>
      ) : null}
    </div>
  );
}
