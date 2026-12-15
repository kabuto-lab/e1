'use client';

import { useState } from 'react';
import { CircleHelp } from 'lucide-react';
import type { ModelProgram } from '@/types/model';
import { formatMoneyRu } from '@/lib/format-date';

/**
 * Карточка выбора программы/услуги из общего справочника: чекбокс + «?» с раскрытием
 * состава и условий. Используется в кабинете модели и в админском редакторе анкеты.
 * light — светлая тема WP-admin дашборда.
 */
export function ModelProgramSelectorCard({
  program,
  checked,
  onToggle,
  light = false,
  mc = false,
}: {
  program: ModelProgram;
  checked: boolean;
  onToggle: () => void;
  light?: boolean;
  mc?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const price = program.priceLabel ?? (program.price
    ? `${program.priceFrom ? 'от ' : ''}${formatMoneyRu(program.price)} ₽`
    : '');
  const meta = [
    program.durationMinutes ? `${program.durationMinutes} минут` : null,
    program.mastersCount ? `${program.mastersCount} мастер` : null,
  ].filter(Boolean).join(' · ');
  const hasDetails = Boolean(program.description || program.sections?.some((section) => section.items.length > 0));
  const detailsId = `program-details-${program.id}`;

  const box = mc
    ? checked
      ? 'border-[#d4af37]/45 bg-[#d4af37]/[0.07]'
      : 'mc-border mc-surface-2 mc-hover-border'
    : light
      ? checked
        ? 'border-[#94700f]/40 bg-[#fdfaf2]'
        : 'border-[#e7e5e4] bg-white hover:border-[#78716c]'
      : checked
        ? 'border-[#d4af37]/45 bg-[#d4af37]/[0.07]'
        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15';
  const title = mc ? 'mc-text' : light ? 'text-[#1b1712]' : 'text-white';
  const priceCls = mc ? 'mc-gold' : light ? 'text-[#94700f]' : 'text-[#d4af37]/85';
  const desc = mc ? 'mc-text-muted' : light ? 'text-[#57534e]' : 'text-white/45';
  const sectionTitle = mc ? 'mc-text-2' : light ? 'text-[#3c434a]' : 'text-white/65';
  const item = mc ? 'mc-text-muted' : light ? 'text-[#78716c]' : 'text-white/60';
  const divider = mc ? 'mc-border' : light ? 'border-[#e7e5e4]' : 'border-white/[0.07]';
  const infoBtn = mc
    ? expanded
      ? 'border-[#d4af37]/45 bg-[#d4af37]/10 mc-gold'
      : 'mc-border mc-text-faint mc-hover-gold mc-hover-gold-text'
    : light
      ? expanded
        ? 'border-[#94700f]/50 bg-[#fdfaf2] text-[#94700f]'
        : 'border-[#e7e5e4] text-[#78716c] hover:border-[#94700f]/50 hover:text-[#94700f]'
      : expanded
        ? 'border-[#d4af37]/45 bg-[#d4af37]/10 text-[#d4af37]'
        : 'border-white/10 text-white/65 hover:border-[#d4af37]/35 hover:text-[#d4af37]';

  return (
    <div className={`rounded-xl border p-3 transition-colors ${box}`}>
      <div className="flex items-start gap-3">
        <input
          id={`program-${program.id}`}
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          className="mt-1 h-4 w-4 shrink-0 accent-[#d4af37]"
        />
        <label htmlFor={`program-${program.id}`} className="min-w-0 flex-1 cursor-pointer">
          <span className={`block pr-1 font-body text-sm font-medium ${title}`}>
            {program.name}{program.russianName ? ` — ${program.russianName}` : ''}
          </span>
          {(price || meta) && (
            <span className={`mt-1 block font-body text-xs ${priceCls}`}>
              {[price, meta].filter(Boolean).join(' · ')}
            </span>
          )}
        </label>
        {hasDetails && (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-label={`Описание: ${program.name}`}
            aria-expanded={expanded}
            aria-controls={detailsId}
            title={expanded ? 'Скрыть описание' : 'Показать описание'}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors ${infoBtn}`}
          >
            <CircleHelp className="h-4 w-4" />
          </button>
        )}
      </div>

      {expanded && hasDetails && (
        <div id={detailsId} className={`ml-7 mt-3 space-y-3 border-t pt-3 ${divider}`}>
          {program.description && (
            <p className={`whitespace-pre-line font-body text-xs leading-relaxed ${desc}`}>{program.description}</p>
          )}
          {program.sections?.map((section) => (
            <div key={section.title}>
              <p className={`font-body text-[11px] font-semibold ${sectionTitle}`}>
                {section.title}{section.durationMinutes ? ` — ${section.durationMinutes} минут` : ''}:
              </p>
              <ul className="mt-1.5 space-y-1">
                {section.items.map((itemText) => (
                  <li key={itemText} className={`flex gap-2 font-body text-xs leading-relaxed ${item}`}>
                    <span className="mt-[0.65em] h-1 w-1 shrink-0 rounded-full bg-[#d4af37]/60" aria-hidden />
                    <span>{itemText}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
