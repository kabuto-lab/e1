'use client';

/**
 * Звёздный рейтинг: readonly-отображение (закрашено по рейтингу, дробное — частично)
 * и интерактивный выбор оценки (hover-подсветка, клик фиксирует значение).
 */

import { Star } from 'lucide-react';

export function StarsDisplay({
  value,
  size = 14,
  className = '',
}: {
  /** 0–5, дробное допустимо (4.3). */
  value: number;
  size?: number;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  const row = (filled: boolean) => (
    <div className={`flex gap-0.5 ${filled ? 'text-[#d4af37]' : 'pub-text-faint'}`} aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} style={{ width: size, height: size }} className="fill-current" strokeWidth={0} />
      ))}
    </div>
  );
  return (
    <span className={`relative inline-flex align-middle ${className}`} role="img" aria-label={`Оценка ${value} из 5`}>
      {row(false)}
      <span className="absolute inset-0 overflow-hidden" style={{ width: `${pct}%` }}>
        {row(true)}
      </span>
    </span>
  );
}

export function StarsInput({
  value,
  onChange,
  size = 26,
  disabled = false,
}: {
  value: number;
  onChange: (v: number) => void;
  size?: number;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="Оценка от 1 до 5">
      {[1, 2, 3, 4, 5].map((v) => {
        const active = v <= value;
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            aria-label={`${v} из 5`}
            disabled={disabled}
            onClick={() => onChange(v)}
            className={`rounded p-0.5 transition-transform ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:scale-110'}`}
          >
            <Star
              style={{ width: size, height: size }}
              strokeWidth={1.5}
              className={active ? 'fill-[#d4af37] text-[#d4af37]' : 'pub-text-faint'}
            />
          </button>
        );
      })}
      <span className="pub-text-muted ml-1.5 font-body text-sm tabular-nums">{value > 0 ? `${value}/5` : '—'}</span>
    </div>
  );
}
