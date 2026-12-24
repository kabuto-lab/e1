'use client';

import { ModelProgramSelectorCard } from '@/components/ModelProgramSelectorCard';
import type { ModelProgram } from '@/types/model';

/**
 * Общий блок «Программы и услуги» для создания и редактирования анкеты в админке.
 * Отмеченные шаблоны справочника копируются в собственные программы модели,
 * которые она затем может настроить под себя в кабинете.
 */
export function AdminModelProgramsSection({
  catalog,
  selectedIds,
  onChange,
  ownPrograms,
  detachedOwnIds,
  onOwnToggle,
  light,
  className,
}: {
  catalog: ModelProgram[];
  selectedIds: string[];
  onChange: (next: string[]) => void;
  /** Собственные позиции модели вне справочника (осиротевшие копии, авторские программы). */
  ownPrograms?: ModelProgram[];
  /** Id позиций, снятых галочкой — удалятся с анкеты при сохранении. */
  detachedOwnIds?: string[];
  onOwnToggle?: (programId: string, attached: boolean) => void;
  light: boolean;
  className: string;
}) {
  const detached = new Set(detachedOwnIds ?? []);
  return (
    <section className={className} aria-label="Программы и услуги модели" data-qa="admin-model-programs">
      <h2
        className={`mb-4 text-xs font-bold uppercase tracking-wide ${light ? 'text-[#1b1712]' : 'text-gray-400'}`}
        style={light ? undefined : { fontFamily: 'Unbounded, sans-serif' }}
      >
        Программы и услуги
      </h2>
      <p className={`mb-3 text-[10px] leading-relaxed ${light ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>
        Отметьте шаблоны из справочника — они скопируются в анкету модели, и она сможет настроить цену и описание под себя. Любые программы и дополнения исключают интим.
      </p>
      {catalog.length === 0 ? (
        <p className={`text-xs ${light ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>Загрузка списка…</p>
      ) : (
        (['program', 'addon'] as const).map((kind) => {
          const items = catalog.filter((program) => program.kind === kind);
          if (items.length === 0) return null;
          return (
            <div key={kind} className="mb-4 last:mb-0">
              <h3 className={`mb-2 text-[10px] font-semibold uppercase tracking-wide ${light ? 'text-[#3c434a]' : 'text-gray-400'}`}>
                {kind === 'program' ? 'Программы' : 'Дополнительные услуги'}
              </h3>
              <div className="grid grid-cols-1 items-start gap-2">
                {items.map((program) => (
                  <ModelProgramSelectorCard
                    key={program.id}
                    program={program}
                    light={light}
                    checked={selectedIds.includes(program.id)}
                    onToggle={() =>
                      onChange(
                        selectedIds.includes(program.id)
                          ? selectedIds.filter((id) => id !== program.id)
                          : [...selectedIds, program.id],
                      )
                    }
                  />
                ))}
              </div>
            </div>
          );
        })
      )}

      {(ownPrograms ?? []).length > 0 ? (
        <div className="mb-4 last:mb-0">
          <h3 className={`mb-2 text-[10px] font-semibold uppercase tracking-wide ${light ? 'text-[#3c434a]' : 'text-gray-400'}`}>
            Собственные позиции (вне справочника)
          </h3>
          <p className={`mb-2 text-[10px] leading-relaxed ${light ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>
            Позиции, созданные для анкеты напрямую или оставшиеся после удаления шаблона из справочника.
            Снятие галочки удалит позицию у модели при сохранении.
          </p>
          <div className="grid grid-cols-1 items-start gap-2">
            {(ownPrograms ?? []).map((program) => (
              <ModelProgramSelectorCard
                key={program.id}
                program={program}
                light={light}
                checked={!detached.has(program.id)}
                onToggle={() => onOwnToggle?.(program.id, detached.has(program.id))}
              />
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
