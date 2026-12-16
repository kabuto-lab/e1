'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, Trash2, ListOrdered, Pencil } from 'lucide-react';
import { api, type MassageMaster } from '@/lib/api-client';
import { formatMoneyRu } from '@/lib/format-date';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';

export default function MastersPage() {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const [masters, setMasters] = useState<MassageMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    api
      .getAllMassageMasters()
      .then(setMasters)
      .catch(() => setError('Не удалось загрузить список мастеров'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const remove = async (id: string) => {
    if (!confirm('Удалить мастера?')) return;
    try {
      await api.deleteMassageMaster(id);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить');
    }
  };

  return (
    <div className="flex-1 font-body">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className={t.h1}>Мастера</h1>
          <p className={`mt-0.5 text-xs ${t.muted}`}>Массажный режим — управление карточками мастеров</p>
        </div>
        <Link
          href="/dashboard/masters/create"
          className="flex items-center justify-center gap-1.5 rounded-md bg-gradient-to-r from-[#d4af37] to-[#b8941f] px-4 py-2 text-sm font-semibold text-black hover:shadow-md hover:shadow-[#d4af37]/15 sm:shrink-0"
        >
          <Plus className="h-4 w-4" /> Добавить мастера
        </Link>
      </div>

      {error ? (
        <div className="mb-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</div>
      ) : null}

      {loading ? (
        <div className="flex flex-1 items-center justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#d4af37]/20 border-t-[#d4af37]" />
        </div>
      ) : masters.length === 0 ? (
        <p className={`py-16 text-center text-sm ${t.muted}`}>Мастеров пока нет.</p>
      ) : (
        <div className={t.tableWrap}>
          <table className="w-full text-left text-sm">
            <thead className={t.th}>
              <tr>
                <th className="px-4 py-2.5 min-w-[160px] font-semibold">Имя</th>
                <th className="px-4 py-2.5 min-w-[200px] font-semibold">Slug</th>
                <th className="px-4 py-2.5 min-w-[120px] font-semibold">Цена от</th>
                <th className="px-4 py-2.5 min-w-[120px] font-semibold">Статус</th>
                <th className="px-4 py-2.5 font-semibold">Опубликован</th>
                <th className="px-4 py-2.5 min-w-0" />
              </tr>
            </thead>
            <tbody className={`divide-y ${L ? 'divide-[rgba(28,22,14,0.08)]' : 'divide-white/[0.06]'}`}>
              {masters.map((m) => (
                <tr key={m.id} className={t.tr}>
                  <td className="px-4 py-2.5 font-medium">{m.displayName}</td>
                  <td className={`px-4 py-2.5 ${t.muted}`}>{m.slug}</td>
                  <td className="px-4 py-2.5">{m.priceFrom ? `${formatMoneyRu(m.priceFrom)} ₽` : '—'}</td>
                  <td className={`px-4 py-2.5 ${t.muted}`}>{m.availabilityStatus}</td>
                  <td className="px-4 py-2.5 flex justify-center">{m.isPublished ? '✓' : '—'}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-2">
                      <Link
                        href={`/dashboard/masters/${m.id}/programs`}
                        className={`rounded-md border p-1.5 transition-colors hover:border-[#d4af37]/50 hover:text-[#d4af37] ${L ? 'border-[rgba(28,22,14,0.14)] text-[#57534e]' : 'border-white/[0.08] text-white/60'}`}
                        title="Программы"
                      >
                        <ListOrdered className="h-4 w-4" />
                      </Link>
                      <Link
                        href={`/dashboard/masters/${m.id}/edit`}
                        className={`flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs transition-colors hover:border-[#d4af37]/50 hover:text-[#d4af37] ${L ? 'border-[rgba(28,22,14,0.14)] text-[#292524]' : 'border-white/[0.08] text-white/70'}`}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Править
                      </Link>
                      <button type="button" onClick={() => remove(m.id)} className={`rounded-md border p-1.5 transition-colors hover:border-red-500/40 hover:text-red-500 ${L ? 'border-[rgba(28,22,14,0.14)] text-red-600/70' : 'border-white/[0.08] text-red-400/70'}`}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
