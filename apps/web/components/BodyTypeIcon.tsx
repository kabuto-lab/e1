'use client';

/**
 * Иконка типа фигуры для анкеты: тонкая золотая силуэтная линия.
 * Три варианта силуэта (стройная / спортивная / пышная) —
 * различимы на вид, но остаются в сдержанной стилистике сайта.
 */

export type BodyTypeIconKind = 'slim' | 'fit' | 'curvy';

const BODY_OUTLINE: Record<BodyTypeIconKind, string> = {
  slim: 'M12 7C9.6 7.2 8.2 8.6 8.2 10.6C8.2 12.7 9.9 13.9 10.4 15.8C10.8 17.4 10.1 19.2 9.7 21C9.2 23.5 9.5 26.4 9.9 29C10.1 31 10 32.6 9.9 34H14.1C14 32.6 13.9 31 14.1 29C14.5 26.4 14.8 23.5 14.3 21C13.9 19.2 13.2 17.4 13.6 15.8C14.1 13.9 15.8 12.7 15.8 10.6C15.8 8.6 14.4 7.2 12 7Z',
  fit: 'M12 7C9 7.2 7.4 8.8 7.4 11C7.4 13.2 9.7 14.1 10.3 15.9C10.7 17.4 9.9 19.1 9.4 21C8.8 23.4 9.2 26.3 9.7 29C10 31 9.9 32.6 9.8 34H14.2C14.1 32.6 14 31 14.3 29C14.8 26.3 15.2 23.4 14.6 21C14.1 19.1 13.3 17.4 13.7 15.9C14.3 14.1 16.6 13.2 16.6 11C16.6 8.8 15 7.2 12 7Z',
  curvy: 'M12 7C9.9 7.2 8.6 8.5 8.6 10.5C8.6 12.7 10.1 13.9 10.5 15.9C10.9 17.7 10.7 19.1 10 20.7C8.8 23.1 6.8 24.7 7 27.1C7.2 29.6 9 31.1 9.6 34H14.4C15 31.1 16.8 29.6 17 27.1C17.2 24.7 15.2 23.1 14 20.7C13.3 19.1 13.1 17.7 13.5 15.9C13.9 13.9 15.4 12.7 15.4 10.5C15.4 8.5 14.1 7.2 12 7Z',
};

function resolveKind(bodyType: string): BodyTypeIconKind {
  if (bodyType === 'slim') return 'slim';
  if (bodyType === 'fit' || bodyType === 'normal') return 'fit';
  return 'curvy';
}

export function BodyTypeIcon({ bodyType, className }: { bodyType: string; className?: string }) {
  const kind = resolveKind(bodyType);
  return (
    <svg
      viewBox="0 0 24 38"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx={12} cy={4.4} r={2.4} />
      <path d={BODY_OUTLINE[kind]} />
    </svg>
  );
}
