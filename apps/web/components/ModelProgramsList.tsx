'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ModelProgram } from '@/types/model';
import { formatMoneyRu } from '@/lib/format-date';
import { findVisitAddons } from '@/components/model/ModelVisitOptions';

export const MODEL_PROGRAM_CATEGORY_LABEL: Record<ModelProgram['category'], string> = {
  hourly: '1 час',
  '90_minutes': '1,5 часа',
  '120_minutes': '2 часа',
  vip: 'VIP · 3 часа',
  consumption: 'Консумация',
  all_inclusive: 'Всё включено',
  additional: 'Дополнительно',
  travel: 'Выезд',
};

const CATEGORY_LABEL = MODEL_PROGRAM_CATEGORY_LABEL;

function priceLabel(program: ModelProgram): string {
  if (program.priceLabel) return program.priceLabel;
  if (!program.price) return '';
  return `${program.priceFrom ? 'от ' : ''}${formatMoneyRu(program.price)} ₽`;
}

export function formatProgramDuration(minutes: number): string {
  if (minutes % 60 === 0) return `${minutes / 60} ч`;
  if (minutes > 60) return `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
  return `${minutes} мин`;
}

/** Карточка программы в том виде, как она показывается на сайте (в карточке модели). */
export function ModelProgramCard({
  program,
  compact = false,
  index,
  /** Светлая тема (админка wp-admin); публичный сайт всегда тёмный. */
  light = false,
}: {
  program: ModelProgram;
  compact?: boolean;
  /** Номер в нумерованном списке анкеты (как prog-number на референсе) */
  index?: number;
  light?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const price = priceLabel(program);
  const meta = [
    program.durationMinutes ? formatProgramDuration(program.durationMinutes) : null,
    program.mastersCount ? `${program.mastersCount} мастер` : null,
  ].filter(Boolean).join(' · ');

  if (index !== undefined) {
    const brief = program.russianName || program.description?.split('\n')[0] || '';
    return (
      <article className="pub-border border-t py-3.5 first:border-t-0 first:pt-0">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="group flex w-full items-start gap-3 text-left"
        >
          <span className="pub-text-faint w-6 shrink-0 pt-0.5 font-body text-base font-light tabular-nums">
            {index}.
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h4 className="pub-text pub-hover-text-gold min-w-0 flex-1 font-body text-[16px] font-semibold leading-snug transition-colors">
                {program.name}
              </h4>
              <ChevronDown
                className={`pub-text-muted mt-1 h-4 w-4 shrink-0 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
                strokeWidth={2}
                aria-hidden
              />
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              {price ? (
                <span className="pub-gold font-body text-[15px] font-semibold tabular-nums">{price}</span>
              ) : null}
              {meta ? <span className="pub-text-muted font-body text-sm">{meta}</span> : null}
            </div>
            {!expanded && brief ? (
              <p className="pub-text-muted mt-1 truncate font-body text-[13px]">{brief}</p>
            ) : null}
          </div>
        </button>

        {expanded ? (
          <div className="pl-9 pt-2">
            {program.russianName && program.russianName !== brief ? (
              <p className="pub-text-muted font-body text-sm">{program.russianName}</p>
            ) : null}
            {program.description ? (
              <p className="pub-text-2 mt-1.5 whitespace-pre-line font-body text-sm leading-relaxed">{program.description}</p>
            ) : null}
            {program.sections?.length ? (
              <div className="mt-3 space-y-3">
                {program.sections.map((section) => (
                  <div key={`${program.id}-${section.title}`}>
                    <p className="pub-text font-body text-[13px] font-semibold">
                      {section.title}{section.durationMinutes ? ` — ${formatProgramDuration(section.durationMinutes)}` : ''}:
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {section.items.map((item) => (
                        <li key={item} className="pub-text-muted flex gap-2 font-body text-[13px] leading-relaxed">
                          <span className="mt-[0.65em] h-1 w-1 shrink-0 rounded-full bg-[#d4af37]/60" aria-hidden />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </article>
    );
  }

  return (
    <article className={`rounded-xl border ${light ? 'border-[#e7e5e4] bg-[#fafafa]' : 'border-white/[0.07] bg-white/[0.025]'} ${compact ? 'p-3' : 'p-4'}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <h4 className={`${compact ? 'text-xs' : 'text-sm'} font-display font-semibold leading-relaxed ${light ? 'text-[#1b1712]' : 'text-white'}`}>
            {program.name}
          </h4>
          {program.russianName ? (
            <p className={`mt-0.5 font-body text-xs ${light ? 'text-[#78716c]' : 'text-white/45'}`}>{program.russianName}</p>
          ) : null}
        </div>
        {price && !program.priceLabel ? (
          <p className={`${compact ? 'text-xs' : 'text-sm'} max-w-full shrink-0 text-right font-display font-semibold leading-relaxed text-[#d4af37]`}>
            {price}
          </p>
        ) : null}
      </div>

      {/* Длинные текстовые условия (Консумация, «Всё включено», Выезд) — отдельной строкой слева,
          чтобы не ломать переносы в правой колонке */}
      {program.priceLabel ? (
        <p className={`mt-1.5 font-display font-semibold leading-relaxed text-[#d4af37] ${compact ? 'text-xs' : 'text-sm'}`}>
          {program.priceLabel}
        </p>
      ) : null}

      {meta ? <p className={`mt-2 font-body text-[11px] ${light ? 'text-[#a8a29e]' : 'text-white/40'}`}>{meta}</p> : null}
      {program.description ? (
        <p className={`mt-2 whitespace-pre-line font-body text-xs leading-relaxed ${light ? 'text-[#57534e]' : 'pub-text-muted'}`}>{program.description}</p>
      ) : null}

      {program.sections?.length ? (
        <div className={`mt-3 space-y-3 border-t pt-3 ${light ? 'border-[#e7e5e4]' : 'border-white/[0.06]'}`}>
          {program.sections.map((section) => (
            <div key={`${program.id}-${section.title}`}>
              <p className={`font-body text-[11px] font-semibold ${light ? 'text-[#44403c]' : 'text-white/65'}`}>
                {section.title}{section.durationMinutes ? ` — ${section.durationMinutes} минут` : ''}:
              </p>
              <ul className="mt-1.5 space-y-1">
                {section.items.map((item) => (
                  <li key={item} className={`flex gap-2 font-body text-xs leading-relaxed ${light ? 'text-[#78716c]' : 'text-white/45'}`}>
                    <span className="mt-[0.65em] h-1 w-1 shrink-0 rounded-full bg-[#d4af37]/60" aria-hidden />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  );
}

export function ModelProgramsList({
  programs,
  variant = 'mobile',
  light = false,
}: {
  programs: ModelProgram[];
  variant?: 'mobile' | 'sidebar' | 'reference';
  light?: boolean;
}) {
  const compact = variant === 'sidebar';
  const numbered = variant === 'reference';
  const selectedPrograms = programs.filter((program) => program.kind === 'program');
  // «Принимаю у себя» и «Выезжаю к вам» показываются блоком ModelVisitOptions
  // над списком — в перечне допуслуг дублировать их не нужно.
  const { incall, travel } = findVisitAddons(programs);
  const visitIds = new Set([incall?.id, travel?.id].filter(Boolean));
  const addons = programs.filter((program) => program.kind === 'addon' && !visitIds.has(program.id));
  const categories = [...new Set(selectedPrograms.map((program) => program.category))];
  let counter = 0;

  return (
    <div className={numbered ? 'space-y-5' : compact ? 'space-y-4' : 'space-y-5'}>
      <p className="pub-note rounded-lg px-3 py-2.5 font-body text-xs leading-relaxed">
        Любые программы и дополнения исключают интим.
      </p>

      {programs.length === 0 ? (
        <p className={`font-body text-sm ${light ? 'text-[#a8a29e]' : 'text-white/35'}`}>Программы пока не выбраны.</p>
      ) : (
        <>
          {categories.map((category) => (
            <section key={category} aria-label={CATEGORY_LABEL[category]}>
              <h3 className="mb-2.5 font-display text-[10px] font-bold uppercase tracking-[0.12em] pub-text-faint">
                {CATEGORY_LABEL[category]}
              </h3>
              {numbered ? (
                <div>
                  {selectedPrograms.filter((program) => program.category === category).map((program) => (
                    <ModelProgramCard key={program.id} program={program} index={++counter} />
                  ))}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {selectedPrograms.filter((program) => program.category === category).map((program) => (
                    <ModelProgramCard key={program.id} program={program} compact={compact} light={light} />
                  ))}
                </div>
              )}
            </section>
          ))}

          {addons.length > 0 ? (
            <section aria-label="Дополнительные услуги">
              <h3 className="mb-2.5 font-display text-[10px] font-bold uppercase tracking-[0.12em] pub-text-faint">
                Дополнительные услуги
              </h3>
              {numbered ? (
                <div>
                  {addons.map((program) => (
                    <ModelProgramCard key={program.id} program={program} index={++counter} />
                  ))}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {addons.map((program) => (
                    <ModelProgramCard key={program.id} program={program} compact={compact} light={light} />
                  ))}
                </div>
              )}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
