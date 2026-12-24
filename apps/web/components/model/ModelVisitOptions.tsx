'use client';

/**
 * Блок условий приёма на анкете (как на референсе): галочки «Принимаю у себя»
 * и «Выезжаю к вам» с условиями выезда. Источник — well-known допуслуги справочника:
 * slug 'incall' и категория 'travel' (включая личные копии моделей).
 */

import { Check } from 'lucide-react';
import type { ModelProgram } from '@/types/model';

const INCALL_NAME = 'Принимаю у себя';
const TRAVEL_NAME = 'Выезжаю к вам';

/** Допуслуга «Принимаю у себя» — шаблон slug 'incall' или его личная копия/переопределение. */
function isIncallAddon(p: ModelProgram): boolean {
  return p.kind === 'addon' && (p.slug === 'incall' || p.name.trim() === INCALL_NAME);
}

/** Допуслуга «Выезд» — шаблон slug 'travel' или личная копия (у копий category сохраняется 'travel'). */
function isTravelAddon(p: ModelProgram): boolean {
  return p.kind === 'addon' && (p.category === 'travel' || p.slug === 'travel');
}

export function findVisitAddons(programs: ModelProgram[]): { incall: ModelProgram | null; travel: ModelProgram | null } {
  return {
    incall: programs.find(isIncallAddon) ?? null,
    travel: programs.find(isTravelAddon) ?? null,
  };
}

/** Условия выезда: пункты секций программы, затем строки описания. */
export function travelBullets(travel: ModelProgram): string[] {
  const fromSections = (travel.sections ?? []).flatMap((s) => s.items ?? []);
  const fromDescription = (travel.description ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return [...fromSections, ...fromDescription];
}

function GoldCheck({ large = false }: { large?: boolean }) {
  const size = large ? 'h-7 w-7' : 'h-6 w-6';
  const icon = large ? 'h-4 w-4' : 'h-3.5 w-3.5';
  return (
    <span className={`inline-flex ${size} shrink-0 items-center justify-center rounded-md border border-[#d4af37]/70`} aria-hidden>
      <Check className={`${icon} text-[#d4af37]`} strokeWidth={2.5} />
    </span>
  );
}

export function ModelVisitOptions({ programs }: { programs: ModelProgram[] }) {
  const { incall, travel } = findVisitAddons(programs);
  if (!incall && !travel) return null;
  const bullets = travel ? travelBullets(travel) : [];

  return (
    <section aria-label="Условия приёма" className="pub-border border-t pt-5">
      <ul className="space-y-3.5">
        {incall ? (
          <li className="flex items-center gap-3">
            <GoldCheck />
            <span className="pub-text font-body text-[17px] font-semibold">{INCALL_NAME}</span>
          </li>
        ) : null}
        {travel ? (
          <li>
            <div className="flex items-center gap-3">
              <GoldCheck />
              <span className="pub-text font-body text-[17px] font-semibold">{TRAVEL_NAME}</span>
            </div>
            {bullets.length > 0 ? (
              <ul className="mt-2.5 space-y-1.5 pl-9">
                {bullets.map((b) => (
                  <li key={b} className="pub-text-2 flex gap-2.5 font-body text-[14px] leading-relaxed">
                    <span className="pub-text-muted mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-50" aria-hidden />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ) : null}
      </ul>
    </section>
  );
}
