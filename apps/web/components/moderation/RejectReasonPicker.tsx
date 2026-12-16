'use client';

import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';

/**
 * Панель отклонения с готовыми причинами-чипсами и необязательным комментарием
 * вместо системного window.prompt.
 */
export function RejectReasonPicker({
  reasons,
  busy = false,
  onConfirm,
  onCancel,
  title = 'Причина отклонения',
  confirmLabel = 'Отклонить',
}: {
  reasons: readonly string[];
  busy?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
  onCancel: () => void;
  title?: string;
  confirmLabel?: string;
}) {
  const { isWpAdmin: L } = useDashboardTheme();
  const [selected, setSelected] = useState<string | null>(null);
  const [custom, setCustom] = useState('');

  const finalReason = [selected, custom.trim()].filter(Boolean).join(': ');

  return (
    <div
      className={`space-y-3 rounded-lg border p-3 ${
        L ? 'border-red-200 bg-red-50/70' : 'border-red-500/25 bg-red-500/[0.07]'
      }`}
      data-qa="reject-reason-picker"
    >
      <p className={`text-xs font-semibold uppercase tracking-wide ${L ? 'text-red-700' : 'text-red-300'}`}>
        {title}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {reasons.map((reason) => {
          const active = selected === reason;
          return (
            <button
              key={reason}
              type="button"
              onClick={() => setSelected(active ? null : reason)}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? L
                    ? 'border-red-600 bg-red-600 text-white'
                    : 'border-red-400/60 bg-red-500/25 text-red-100'
                  : L
                    ? 'border-red-200 bg-white text-red-700 hover:border-red-400'
                    : 'border-white/10 bg-black/20 text-gray-300 hover:border-red-400/40'
              }`}
            >
              {reason}
            </button>
          );
        })}
      </div>
      <textarea
        value={custom}
        onChange={(e) => setCustom(e.target.value)}
        rows={2}
        placeholder="Комментарий модели (необязательно)"
        className={`w-full resize-none rounded-lg border px-3 py-2 text-sm outline-none transition-colors ${
          L
            ? 'border-[#e7e5e4] bg-white text-[#1b1712] placeholder:text-[#78716c] focus:border-red-500'
            : 'border-white/10 bg-[#0f0e0d] text-white placeholder:text-white/35 focus:border-red-400/60'
        }`}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !finalReason}
          onClick={() => onConfirm(finalReason)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
            L
              ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
              : 'border-red-500/40 bg-red-500/20 text-red-100 hover:bg-red-500/30'
          }`}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
          {confirmLabel}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
            L ? 'border-[#e7e5e4] bg-white text-[#57534e] hover:bg-[#faf8f4]' : 'border-white/10 text-gray-300 hover:bg-white/5'
          }`}
        >
          Отмена
        </button>
      </div>
    </div>
  );
}
