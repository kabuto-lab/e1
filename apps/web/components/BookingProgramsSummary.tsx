'use client';

/**
 * BookingProgramsSummary — список программ/допуслуг, выбранных при брони.
 *
 * Рендерит снимки из bookings.programs (BookingProgramSnapshot), поэтому показывает
 * цены на момент заявки, а не текущие из справочника. Используется в кабинете клиента,
 * кабинете модели и карточке брони в дашборде (light — для светлой темы дашборда).
 */

import type { BookingProgramSnapshot } from '@/lib/api-client';

interface IProps {
  programs?: BookingProgramSnapshot[] | null;
  /** Светлая тема (дашборд). */
  light?: boolean;
}

function priceLabel(p: BookingProgramSnapshot): string {
  if (p.price != null) {
    return `${p.priceFrom ? 'от ' : ''}${Number(p.price).toLocaleString('ru-RU')} ₽`;
  }
  return p.priceLabel?.trim() || 'Обсуждается';
}

export function BookingProgramsSummary({ programs, light = false }: IProps) {
  if (!programs || programs.length === 0) return null;

  const items = programs.filter((p) => p.kind === 'program');
  const addons = programs.filter((p) => p.kind === 'addon');

  const renderGroup = (title: string, group: BookingProgramSnapshot[]) =>
    group.length > 0 ? (
      <div key={title}>
        <p className={`font-body text-[11px] uppercase tracking-wide ${light ? 'text-[#8a9199]' : 'text-white/30'}`}>
          {title}
        </p>
        <div className="mt-1 flex flex-col gap-1">
          {group.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3">
              <span className={`font-body text-sm ${light ? 'text-[#2c3338]' : 'text-white/80'}`}>
                {p.russianName || p.name}
              </span>
              <span className={`font-body text-xs shrink-0 ${light ? 'text-[#57606a]' : 'text-white/40'}`}>
                {priceLabel(p)}
              </span>
            </div>
          ))}
        </div>
      </div>
    ) : null;

  return (
    <div
      className={`flex flex-col gap-2.5 rounded-lg border px-3 py-2.5 ${
        light ? 'border-[#d0d7de] bg-[#f6f8fa]' : 'border-white/[0.06] bg-white/[0.02]'
      }`}
    >
      {renderGroup('Программы', items)}
      {renderGroup('Допуслуги', addons)}
    </div>
  );
}
