import type { ModelProgram } from '@/types/model';

export const MODEL_PROGRAM_CATEGORY_LABEL: Record<ModelProgram['category'], string> = {
  hourly: 'Часовые программы',
  '90_minutes': 'Полуторачасовые программы',
  '120_minutes': 'Двухчасовые программы',
  vip: 'Трёхчасовая VIP-программа',
  consumption: 'Консумация',
  all_inclusive: 'Формат «Всё включено»',
  additional: 'Дополнительные услуги',
  travel: 'Выезд',
};

const CATEGORY_LABEL = MODEL_PROGRAM_CATEGORY_LABEL;

function priceLabel(program: ModelProgram): string {
  if (program.priceLabel) return program.priceLabel;
  if (!program.price) return '';
  return `${program.priceFrom ? 'от ' : ''}${Number(program.price).toLocaleString('ru-RU')} ₽`;
}

/** Карточка программы в том виде, как она показывается на сайте (в карточке модели). */
export function ModelProgramCard({ program, compact = false }: { program: ModelProgram; compact?: boolean }) {
  const price = priceLabel(program);
  const meta = [
    program.durationMinutes ? `${program.durationMinutes} минут` : null,
    program.mastersCount ? `${program.mastersCount} мастер` : null,
  ].filter(Boolean).join(' · ');

  return (
    <article className={`rounded-xl border border-white/[0.07] bg-white/[0.025] ${compact ? 'p-3' : 'p-4'}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <h4 className={`${compact ? 'text-xs' : 'text-sm'} font-display font-semibold leading-relaxed text-white`}>
            {program.name}
          </h4>
          {program.russianName ? (
            <p className="mt-0.5 font-body text-xs text-white/45">{program.russianName}</p>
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

      {meta ? <p className="mt-2 font-body text-[11px] text-white/40">{meta}</p> : null}
      {program.description ? (
        <p className="mt-2 whitespace-pre-line font-body text-xs leading-relaxed text-white/50">{program.description}</p>
      ) : null}

      {program.sections?.length ? (
        <div className="mt-3 space-y-3 border-t border-white/[0.06] pt-3">
          {program.sections.map((section) => (
            <div key={`${program.id}-${section.title}`}>
              <p className="font-body text-[11px] font-semibold text-white/65">
                {section.title}{section.durationMinutes ? ` — ${section.durationMinutes} минут` : ''}:
              </p>
              <ul className="mt-1.5 space-y-1">
                {section.items.map((item) => (
                  <li key={item} className="flex gap-2 font-body text-xs leading-relaxed text-white/45">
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
}: {
  programs: ModelProgram[];
  variant?: 'mobile' | 'sidebar';
}) {
  const compact = variant === 'sidebar';
  const selectedPrograms = programs.filter((program) => program.kind === 'program');
  const addons = programs.filter((program) => program.kind === 'addon');
  const categories = [...new Set(selectedPrograms.map((program) => program.category))];

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      <p className="rounded-lg border border-[#d4af37]/15 bg-[#d4af37]/[0.05] px-3 py-2.5 font-body text-xs leading-relaxed text-[#d4af37]/75">
        Любые программы и дополнения исключают интим.
      </p>

      {programs.length === 0 ? (
        <p className="font-body text-sm text-white/35">Программы пока не выбраны.</p>
      ) : (
        <>
          {categories.map((category) => (
            <section key={category} aria-label={CATEGORY_LABEL[category]}>
              <h3 className="mb-2.5 font-display text-[10px] font-bold uppercase tracking-[0.12em] text-white/40">
                {CATEGORY_LABEL[category]}
              </h3>
              <div className="space-y-2.5">
                {selectedPrograms.filter((program) => program.category === category).map((program) => (
                  <ModelProgramCard key={program.id} program={program} compact={compact} />
                ))}
              </div>
            </section>
          ))}

          {addons.length > 0 ? (
            <section aria-label="Дополнительные услуги">
              <h3 className="mb-2.5 font-display text-[10px] font-bold uppercase tracking-[0.12em] text-white/40">
                Дополнительные услуги
              </h3>
              <div className="space-y-2.5">
                {addons.map((program) => (
                  <ModelProgramCard key={program.id} program={program} compact={compact} />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
