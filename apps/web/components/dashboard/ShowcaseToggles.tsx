'use client';

import { Crown, Infinity as InfinityIcon, Loader2, Sparkles } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';

export type ShowcaseFlag = 'top' | 'fresh' | 'permanent';

export function ShowcaseToggles({
  model,
  busy = null,
  compact = false,
  onToggle,
}: {
  model: { isFeaturedTop?: boolean; isFeaturedNew?: boolean; permanentPlacement?: boolean };
  busy?: ShowcaseFlag | null;
  compact?: boolean;
  onToggle: (flag: ShowcaseFlag) => void;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const items: Array<{ key: ShowcaseFlag; label: string; title: string; active: boolean; Icon: typeof Crown }> = [
    { key: 'top', label: 'Топ', title: 'Закрепить в «Топ анкеты» на главной', active: Boolean(model.isFeaturedTop), Icon: Crown },
    { key: 'fresh', label: 'Новая', title: 'Показывать первой в блоке «Новые» на главной', active: Boolean(model.isFeaturedNew), Icon: Sparkles },
    { key: 'permanent', label: 'Бессрочно', title: 'Бессрочный показ в каталоге без оплаты размещения', active: Boolean(model.permanentPlacement), Icon: InfinityIcon },
  ];

  return (
    <div className={`inline-flex items-center gap-1 ${compact ? '' : 'flex-wrap gap-1.5'}`} data-qa-showcase-toggles>
      {items.map(({ key, label, title, active, Icon }) => (
        <button
          key={key}
          type="button"
          aria-pressed={active}
          aria-label={title}
          title={title}
          disabled={busy === key}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(key);
          }}
          className={`inline-flex items-center justify-center gap-1 rounded-md border font-medium transition-colors disabled:opacity-50 ${
            compact ? 'h-8 px-2 text-[11px]' : 'px-2.5 py-1.5 text-xs'
          } ${
            active
              ? L
                ? 'border-[#94700f]/45 bg-[#94700f]/12 text-[#7c5c0b]'
                : 'border-[#d4af37]/50 bg-[#d4af37]/15 text-[#f5d76e]'
              : L
                ? 'border-[#e7e5e4] bg-white text-[#78716c] hover:bg-[#f6f2eb]'
                : 'border-white/[0.08] bg-transparent text-gray-400 hover:bg-white/[0.06]'
          }`}
        >
          {busy === key ? <Loader2 className="h-3 w-3 animate-spin" /> : <Icon className="h-3 w-3" strokeWidth={2} aria-hidden />}
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
