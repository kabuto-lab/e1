/**
 * StatCard — плашка «подпись + число» для ЛК (заработок, статистика анкеты и т.д.).
 * Вынесен из EarningsPanel.tsx, чтобы не плодить копии в новых секциях.
 */

interface IProps {
  label: string;
  value: string;
  /** По умолчанию " ₽" (исходное поведение в EarningsPanel) — передайте '' для не-денежных значений. */
  suffix?: string;
  accent?: boolean;
  /** Светлая тема админки (wp-admin). По умолчанию тёмная. */
  light?: boolean;
}

export function StatCard({
  label,
  value,
  suffix = ' ₽',
  accent,
  light = false,
}: IProps) {
  if (light) {
    return (
      <div className="flex flex-col gap-1.5 rounded-lg border border-[rgba(28,22,14,0.1)] bg-[#faf8f4] px-4 py-3 sm:px-5 sm:py-4">
        <span className="whitespace-nowrap font-body text-[10px] uppercase tracking-wide text-[#57534e] sm:text-xs">{label}</span>
        <span className={`break-words font-display text-lg font-bold sm:text-xl ${accent ? 'text-[#94700f]' : 'text-[#1b1712]'}`}>
          {value}{suffix}
        </span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-2xl border border-white/[0.06] bg-[#141414] px-4 py-3 sm:px-5 sm:py-4">
      <span className="whitespace-nowrap font-body text-[10px] uppercase tracking-wide text-white/40 sm:text-xs">{label}</span>
      <span className={`break-words font-display text-lg font-bold sm:text-xl ${accent ? 'text-[#d4af37]' : 'text-white'}`}>
        {value}{suffix}
      </span>
    </div>
  );
}
