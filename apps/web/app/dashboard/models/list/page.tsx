/**
 * Список моделей в админке: компактная таблица со статусами верификации, публикации,
 * оплаченного показа и продвижения. Клик по строке — просмотр анкеты, массовые действия.
 */

'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { useAuth } from '@/components/AuthProvider';
import { Search, Plus, User, Edit, ExternalLink, Trash2, Loader2, Eye, EyeOff, ChevronLeft, ChevronRight, Crown, CheckCircle2, Infinity as InfinityIcon } from 'lucide-react';
import { ShowcaseToggles, type ShowcaseFlag } from '@/components/dashboard/ShowcaseToggles';
import { api, type EmployeeRow, type ExtraTelegramAccount } from '@/lib/api-client';
import { Profile } from '@/types/model';
import { AVAILABILITY_LABEL, type AvailabilityStatus } from '@/lib/availability';
import { SelectDropdown } from '@/components/SelectDropdown';
import { formatDateTimeRu, formatMoneyRu } from '@/lib/format-date';

const PAGE_SIZE = 25;

type VerificationFilter = 'all' | 'pending' | 'verified' | 'rejected';
type StatusFilter = 'all' | 'published' | 'draft' | 'live' | 'expired';

function isLive(model: Profile): boolean {
  return Boolean(model.activeSlotEndsAt && new Date(model.activeSlotEndsAt).getTime() > Date.now());
}

function isExpired(model: Profile): boolean {
  return Boolean(!model.permanentPlacement && model.isPublished && model.verificationStatus === 'verified' && !isLive(model) && !model.nextSlotStartsAt);
}

function verificationBadge(status: Profile['verificationStatus']): { label: string; light: string; dark: string } {
  if (status === 'verified') {
    return { label: 'Проверена', light: 'border-[#059669]/30 bg-[#edfaef] text-[#047857]', dark: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400' };
  }
  if (status === 'rejected') {
    return { label: 'Отклонена', light: 'border-[#dc2626]/30 bg-[#fef2f2] text-[#b91c1c]', dark: 'border-red-500/25 bg-red-500/10 text-red-400' };
  }
  return { label: 'На проверке', light: 'border-[#d97706]/30 bg-[#fdf3d7] text-[#b45309]', dark: 'border-amber-500/25 bg-amber-500/10 text-amber-300' };
}

export default function ModelsListPage() {
  return (
    <Suspense fallback={null}>
      <ModelsListInner />
    </Suspense>
  );
}

function ModelsListInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const { user } = useAuth();
  const isEmployee = user?.role === 'employee';
  const isManager = user?.role === 'manager';
  const isStaff = user?.role === 'admin' || user?.role === 'moderator';
  const isPending = user?.role === 'manager' && user?.status === 'pending_verification';
  const canDelete = isStaff || isManager;

  const initialPlacement = searchParams.get('placement');
  const initialFilter: StatusFilter =
    initialPlacement === 'expired'
      ? 'expired'
      : initialPlacement === 'live'
        ? 'live'
        : 'all';

  const [models, setModels] = useState<Profile[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterVerification, setFilterVerification] = useState<VerificationFilter>('all');
  const [filterStatus, setFilterStatus] = useState<StatusFilter>(initialFilter);
  const [filterAvailability, setFilterAvailability] = useState<'all' | AvailabilityStatus>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [featuring, setFeaturing] = useState<{ id: string; flag: ShowcaseFlag } | null>(null);
  const [bulkBusy, setBulkBusy] = useState<'publish' | 'unpublish' | null>(null);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [myTgAccounts, setMyTgAccounts] = useState<ExtraTelegramAccount[]>([]);
  const [myTelegramUsername, setMyTelegramUsername] = useState<string | null>(null);
  const [, setUpdatingOperatorId] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!isManager) return;
    api.getEmployees().then(setEmployees).catch(() => setEmployees([]));
    api.getExtraTelegramAccounts().then(setMyTgAccounts).catch(() => setMyTgAccounts([]));
    api.getTelegramStatus().then((s) => setMyTelegramUsername(s.telegramUsername)).catch(() => setMyTelegramUsername(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const loadModels = useCallback(async (targetPage: number) => {
    const seq = ++requestSeqRef.current;
    try {
      setLoading(true);
      const serverPublished = filterStatus === 'published' || filterStatus === 'live' || filterStatus === 'expired'
        ? true
        : filterStatus === 'draft'
          ? false
          : undefined;
      const { items, total: totalCount } = await api.getMyModelsPage({
        limit: PAGE_SIZE,
        offset: (targetPage - 1) * PAGE_SIZE,
        search: debouncedSearch || undefined,
        isPublished: serverPublished,
        availabilityStatus: filterAvailability === 'all' ? undefined : filterAvailability,
        verificationStatus: filterVerification === 'all' ? undefined : filterVerification,
      });
      if (seq !== requestSeqRef.current) return;
      setModels(items);
      setTotal(totalCount);
      setSelectedIds((prev) => {
        const visible = new Set(items.map((m) => m.id));
        return new Set(Array.from(prev).filter((id) => visible.has(id)));
      });
    } catch (error) {
      if (seq !== requestSeqRef.current) return;
      console.error('Failed to load models:', error);
      setModels([]);
      setTotal(0);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [debouncedSearch, filterVerification, filterStatus, filterAvailability]);

  useEffect(() => {
    void loadModels(page);
  }, [page, loadModels]);

  const visibleModels = models.filter((m) => {
    if (filterStatus === 'live') return isLive(m);
    if (filterStatus === 'expired') return isExpired(m);
    return true;
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected = visibleModels.length > 0 && visibleModels.every((m) => selectedIds.has(m.id));
  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleModels.map((m) => m.id)));
    }
  };

  const handleBulkPublish = async (publish: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkBusy(publish ? 'publish' : 'unpublish');
    try {
      for (const id of ids) {
        await api.publishProfile(id, publish);
      }
      await loadModels(page);
      setSelectedIds(new Set());
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Не удалось выполнить массовое действие');
    } finally {
      setBulkBusy(null);
    }
  };

  const handleDelete = async (model: Profile) => {
    if (!window.confirm(`Удалить анкету «${model.displayName}»? Это действие необратимо.`)) return;
    setDeletingId(model.id);
    try {
      await api.deleteModel(model.id);
      setModels((prev) => prev.filter((m) => m.id !== model.id));
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Не удалось удалить анкету');
    } finally {
      setDeletingId(null);
    }
  };

  const handleTogglePublish = async (model: Profile) => {
    setTogglingId(model.id);
    try {
      const updated = await api.publishProfile(model.id, !model.isPublished);
      setModels((prev) => prev.map((m) => (m.id === model.id ? { ...m, isPublished: updated.isPublished } : m)));
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Не удалось изменить видимость анкеты');
    } finally {
      setTogglingId(null);
    }
  };

  const handleOperatorChange = async (model: Profile, rawValue: string) => {
    const [operatorUserId, tgAccountId] = rawValue === '' ? [null, null] : rawValue.split(':');
    const currentValue = model.operatorTelegramAccountId
      ? `${model.operatorUserId}:${model.operatorTelegramAccountId}`
      : (model.operatorUserId ?? '');
    if (rawValue === currentValue) return;
    setUpdatingOperatorId(model.id);
    try {
      const updated = await api.updateModelOperator(model.id, operatorUserId, tgAccountId ?? null);
      setModels((prev) =>
        prev.map((m) =>
          m.id === model.id
            ? { ...m, operatorUserId: updated.operatorUserId, operatorTelegramAccountId: updated.operatorTelegramAccountId }
            : m,
        ),
      );
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Не удалось назначить оператора');
    } finally {
      setUpdatingOperatorId(null);
    }
  };

  const handleToggleShowcase = async (model: Profile, flag: ShowcaseFlag) => {
    const patch =
      flag === 'top'
        ? { top: !model.isFeaturedTop }
        : flag === 'fresh'
          ? { fresh: !model.isFeaturedNew }
          : { permanent: !model.permanentPlacement };
    setFeaturing({ id: model.id, flag });
    try {
      const updated = await api.setModelFeatured(model.id, patch);
      setModels((prev) =>
        prev.map((m) =>
          m.id === model.id
            ? { ...m, isFeaturedTop: updated.isFeaturedTop, isFeaturedNew: updated.isFeaturedNew, permanentPlacement: updated.permanentPlacement }
            : m,
        ),
      );
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Не удалось изменить настройки витрины');
    } finally {
      setFeaturing(null);
    }
  };

  const hasActiveFilters = Boolean(debouncedSearch || filterVerification !== 'all' || filterStatus !== 'all' || filterAvailability !== 'all');
  const chipCls = (active: boolean) =>
    `inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
      active
        ? L ? 'bg-[#94700f] text-white' : 'bg-[#d4af37] text-black'
        : L ? 'border border-[#d6d3d1] bg-white text-[#44403c] hover:bg-[#f6f2eb]' : 'border border-white/[0.08] bg-[#141414] text-gray-400 hover:text-white'
    }`;
  const thCls = `px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`;
  const tdCls = `px-3 py-2.5 align-middle ${L ? 'border-[#f0ede8]' : 'border-white/[0.04]'}`;

  return (
    <ProtectedRoute requiredRoles={['admin', 'manager', 'moderator', 'employee']}>
      <div className={`py-4 font-body ${t.page}`} data-qa-models-table>
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className={`text-2xl font-bold ${L ? 'font-body font-semibold text-[#1b1712]' : 'font-display text-white'}`}>
              Модели
            </h1>
            <p className={`mt-0.5 text-xs ${t.muted}`}>
              Всего: {total} · Клик по строке открывает просмотр анкеты
            </p>
          </div>
          {user?.role === 'employee' ? null : isPending ? (
            <span className={`inline-flex cursor-not-allowed items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium opacity-40 ${L ? 'bg-[#94700f] text-white' : 'bg-[#d4af37] text-black'}`}>
              <Plus className="h-4 w-4" /> Добавить модель
            </span>
          ) : (
            <Link href="/dashboard/models/create" className={`${t.btnPrimary} px-3.5 py-2 text-xs`}>
              <Plus className="h-4 w-4" /> Добавить модель
            </Link>
          )}
        </div>

        {/* Поиск и фильтры */}
        <div className={`${t.card} mb-4 flex flex-col gap-3 rounded-xl p-3.5`}>
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className={`absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${t.muted}`} />
              <input
                type="text"
                placeholder={isStaff ? 'Поиск по имени, slug или логину...' : 'Поиск по имени...'}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`${t.input} h-9 pl-9 text-xs`}
              />
            </div>
            <div className="w-full shrink-0 lg:w-44">
              <SelectDropdown
                value={filterAvailability}
                onChange={(v) => { setFilterAvailability(v as 'all' | AvailabilityStatus); setPage(1); }}
                light={L}
                options={[
                  { value: 'all', label: 'Все статусы' },
                  ...(Object.keys(AVAILABILITY_LABEL) as AvailabilityStatus[]).map((key) => ({ value: key, label: AVAILABILITY_LABEL[key] })),
                ]}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {isStaff ? (
              <>
                <span className={`mr-1 text-[11px] ${t.muted}`}>Верификация:</span>
                {(['all', 'pending', 'verified', 'rejected'] as const).map((key) => (
                  <button key={key} type="button" onClick={() => { setFilterVerification(key); setPage(1); }} className={chipCls(filterVerification === key)}>
                    {key === 'all' ? 'Все' : key === 'pending' ? 'На проверке' : key === 'verified' ? 'Проверенные' : 'Отклонённые'}
                  </button>
                ))}
                <span className={`ml-3 mr-1 hidden text-[11px] md:inline ${t.muted}`}>Показ:</span>
              </>
            ) : null}
            {(['all', 'published', 'draft', ...(isStaff ? ['live', 'expired'] as const : [])] as StatusFilter[]).map((key) => (
              <button key={key} type="button" onClick={() => { setFilterStatus(key); setPage(1); }} className={chipCls(filterStatus === key)}>
                {key === 'all' ? 'Все' : key === 'published' ? 'Опубликованные' : key === 'draft' ? 'Черновики' : key === 'live' ? 'В эфире' : 'Без оплаты показа'}
              </button>
            ))}
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => { setSearchTerm(''); setFilterVerification('all'); setFilterStatus('all'); setFilterAvailability('all'); setPage(1); }}
                className={`ml-auto text-xs ${t.link}`}
              >
                Сбросить
              </button>
            ) : null}
          </div>
        </div>

        {/* Массовые действия */}
        {selectedIds.size > 0 ? (
          <div className={`mb-3 flex flex-wrap items-center gap-2 rounded-lg border px-3.5 py-2.5 ${L ? 'border-[#d6d3d1] bg-[#f6f2eb]' : 'border-[#d4af37]/25 bg-[#d4af37]/[0.06]'}`}>
            <span className={`mr-2 text-xs font-medium ${L ? 'text-[#1b1712]' : 'text-white'}`}>Выбрано: {selectedIds.size}</span>
            <button type="button" disabled={bulkBusy !== null} onClick={() => void handleBulkPublish(true)} className={`${t.btnSecondary} px-3 py-1.5 text-xs`}>
              {bulkBusy === 'publish' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
              Опубликовать
            </button>
            <button type="button" disabled={bulkBusy !== null} onClick={() => void handleBulkPublish(false)} className={`${t.btnSecondary} px-3 py-1.5 text-xs`}>
              {bulkBusy === 'unpublish' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <EyeOff className="h-3.5 w-3.5" />}
              Снять с публикации
            </button>
            <button type="button" onClick={() => setSelectedIds(new Set())} className={`ml-auto text-xs ${t.link}`}>Снять выбор</button>
          </div>
        ) : null}

        {/* Таблица моделей */}
        <div className={`${t.card} overflow-hidden rounded-xl`}>
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className={`h-6 w-6 animate-spin ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} />
            </div>
          ) : visibleModels.length === 0 ? (
            <div className="py-16 text-center">
              <h3 className={`text-base font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>Модели не найдены</h3>
              <p className={`mt-1 text-sm ${t.muted}`}>{hasActiveFilters ? 'Измените поиск или фильтры' : 'Добавьте первую модель'}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead>
                  <tr className={`border-b ${L ? 'border-[#e7e5e4] bg-[#f6f2eb]' : 'border-white/[0.06] bg-black/20'}`}>
                    <th className={`${thCls} w-10`}>
                      <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} className="h-3.5 w-3.5 accent-[#94700f]" aria-label="Выбрать все на странице" />
                    </th>
                    <th className={thCls}>Анкета</th>
                    <th className={thCls}>Верификация</th>
                    <th className={thCls}>Публикация</th>
                    {isStaff ? <th className={thCls}>Оплаченный показ</th> : null}
                    {isStaff ? <th className={thCls}>Продвижение</th> : null}
                    {isStaff ? <th className={thCls}>Витрина</th> : null}
                    <th className={thCls}>Ставка</th>
                    {isManager ? <th className={thCls}>Оператор</th> : null}
                    <th className={`${thCls} text-right`}>Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleModels.map((model) => {
                    const vb = verificationBadge(model.verificationStatus);
                    const pa = model.physicalAttributes;
                    const live = isLive(model);
                    const rate = Number(model.rateHourly ?? 0);
                    const isPremium = rate >= 15000;
                    return (
                      <tr
                        key={model.id}
                        onClick={() => router.push(`/dashboard/models/${model.id}/view`)}
                        className={`cursor-pointer border-b transition-colors last:border-0 ${L ? 'hover:bg-[#fdfaf2]' : 'hover:bg-white/[0.03]'}`}
                      >
                        <td className={tdCls} onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" checked={selectedIds.has(model.id)} onChange={() => toggleSelect(model.id)} className="h-3.5 w-3.5 accent-[#94700f]" aria-label={`Выбрать ${model.displayName}`} />
                        </td>
                        <td className={`${tdCls} min-w-[220px]`}>
                          <div className="flex items-center gap-3">
                            <div className={`relative h-14 w-11 shrink-0 overflow-hidden rounded-md ${L ? 'bg-[#f6f2eb]' : 'bg-[#1a1a1a]'}`}>
                              {model.mainPhotoUrl ? (
                                <Image unoptimized src={model.mainPhotoUrl} alt={model.displayName} fill className="object-cover" sizes="44px" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center">
                                  <User className={`h-5 w-5 ${L ? 'text-[#c9c4bc]' : 'text-gray-600'}`} />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className={`flex items-center gap-1.5 font-semibold ${L ? 'text-[#1b1712]' : 'text-white'}`}>
                                <span className="max-w-[200px] truncate">{model.displayName}{pa?.age ? `, ${pa.age}` : ''}</span>
                                {model.eliteStatus ? <Crown className={`h-3.5 w-3.5 shrink-0 ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`} aria-label="Элитная" /> : null}
                              </div>
                              <div className={`mt-0.5 text-[11px] ${t.muted}`}>
                                @{model.slug || model.id.slice(0, 8)}
                                {model.userLogin ? ` · ${model.userLogin}` : ''}
                              </div>
                              <div className={`mt-0.5 text-[11px] ${t.muted}`}>
                                {[pa?.height ? `${pa.height} см` : null, pa?.city || '—', pa?.district].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className={tdCls}>
                          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${L ? vb.light : vb.dark}`}>
                            {model.verificationStatus === 'verified' ? <CheckCircle2 className="h-3 w-3" /> : null}
                            {vb.label}
                          </span>
                        </td>
                        <td className={tdCls}>
                          <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${model.isPublished ? (L ? 'text-[#047857]' : 'text-emerald-400') : t.muted}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${model.isPublished ? 'bg-emerald-500' : L ? 'bg-[#a8a29e]' : 'bg-gray-500'}`} />
                            {model.isPublished ? 'Опубликована' : 'Черновик'}
                          </span>
                        </td>
                        {isStaff ? (
                          <td className={`${tdCls} whitespace-nowrap`}>
                            {model.permanentPlacement ? (
                              <span className={`inline-flex items-center gap-1 font-medium ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`}>
                                <InfinityIcon className="h-3.5 w-3.5" /> Бессрочно
                              </span>
                            ) : live ? (
                              <>
                                <span className={`inline-flex items-center gap-1.5 font-medium ${L ? 'text-[#047857]' : 'text-emerald-400'}`}>
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_6px] shadow-emerald-500/60" />
                                  В эфире
                                </span>
                                <div className={`mt-0.5 text-[11px] ${t.muted}`}>
                                  до {formatDateTimeRu(model.activeSlotEndsAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                </div>
                              </>
                            ) : model.nextSlotStartsAt ? (
                              <>
                                <span className={`font-medium ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`}>Оплачено вперёд</span>
                                <div className={`mt-0.5 text-[11px] ${t.muted}`}>
                                  с {formatDateTimeRu(model.nextSlotStartsAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                </div>
                              </>
                            ) : (
                              <span className={`text-[11px] ${t.muted}`}>Не оплачен</span>
                            )}
                          </td>
                        ) : null}
                        {isStaff ? (
                          <td className={`${tdCls} whitespace-nowrap`}>
                            {model.activeBoostTier ? (
                              <>
                                <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${L ? 'border-[#94700f]/30 bg-[#fdf3d7] text-[#94700f]' : 'border-[#d4af37]/30 bg-[#d4af37]/10 text-[#d4af37]'}`}>
                                  <Crown className="h-3 w-3" />
                                  {model.activeBoostTier === 'home' ? 'Главная + каталог' : 'Каталог'}
                                </span>
                                {model.activeBoostEndsAt ? (
                                  <div className={`mt-0.5 text-[11px] ${t.muted}`}>
                                    до {formatDateTimeRu(model.activeBoostEndsAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                  </div>
                                ) : null}
                              </>
                            ) : (
                              <span className={`text-[11px] ${t.muted}`}>—</span>
                            )}
                          </td>
                        ) : null}
                        {isStaff ? (
                          <td className={`${tdCls} whitespace-nowrap`} onClick={(e) => e.stopPropagation()}>
                            <ShowcaseToggles
                              model={model}
                              compact
                              busy={featuring?.id === model.id ? featuring.flag : null}
                              onToggle={(flag) => void handleToggleShowcase(model, flag)}
                            />
                          </td>
                        ) : null}
                        <td className={`${tdCls} whitespace-nowrap`}>
                          {rate > 0 ? (
                            <>
                              <div className={`font-semibold tabular-nums ${L ? 'text-[#1b1712]' : 'text-white'}`}>{formatMoneyRu(rate)} ₽<span className={`font-normal ${t.muted}`}>/ч</span></div>
                              {isPremium ? <span className={`text-[10px] font-medium ${L ? 'text-[#94700f]' : 'text-[#d4af37]'}`}>Премиум</span> : null}
                            </>
                          ) : (
                            <span className={`text-[11px] ${t.muted}`}>Не указана</span>
                          )}
                        </td>
                        {isManager ? (
                          <td className={`${tdCls} min-w-[180px]`} onClick={(e) => e.stopPropagation()}>
                            <SelectDropdown
                              value={model.operatorTelegramAccountId ? `${model.operatorUserId}:${model.operatorTelegramAccountId}` : (model.operatorUserId ?? '')}
                              onChange={(v) => void handleOperatorChange(model, v)}
                              light={L}
                              options={[
                                { value: '', label: 'Вся команда' },
                                { value: user!.id, label: `Мой ТГ - ${myTelegramUsername || 'не привязан'}` },
                                ...myTgAccounts.map((acc) => ({ value: `${user!.id}:${acc.id}`, label: `Мой ТГ - ${acc.label || acc.telegramUsername || 'без имени'}` })),
                                ...employees.map((e, i) => ({ value: e.userId, label: `Сотрудник - ${e.fullName?.trim() || e.login || 'Без имени'}`, dividerBefore: i === 0 })),
                              ]}
                            />
                          </td>
                        ) : null}
                        <td className={`${tdCls} whitespace-nowrap text-right`} onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            <Link href={`/dashboard/models/${model.id}/view`} title="Просмотр анкеты" className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${L ? 'border-[#e7e5e4] text-[#44403c] hover:bg-[#f6f2eb]' : 'border-white/[0.08] text-gray-300 hover:bg-white/[0.06]'}`}>
                              <Eye className="h-3.5 w-3.5" />
                            </Link>
                            {model.slug ? (
                              <a href={`/models/${model.slug}`} target="_blank" rel="noopener noreferrer" title="Открыть на сайте" className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${L ? 'border-[#e7e5e4] text-[#44403c] hover:bg-[#f6f2eb]' : 'border-white/[0.08] text-gray-300 hover:bg-white/[0.06]'}`}>
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            ) : null}
                            {!isEmployee ? (
                              <Link href={`/dashboard/models/${model.id}/edit`} title="Редактировать" className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${L ? 'border-[#e7e5e4] text-[#94700f] hover:bg-[#fdfaf2]' : 'border-white/[0.08] text-[#d4af37] hover:bg-[#d4af37]/10'}`}>
                                <Edit className="h-3.5 w-3.5" />
                              </Link>
                            ) : null}
                            {canDelete ? (
                              <button type="button" disabled={togglingId === model.id} onClick={() => void handleTogglePublish(model)} title={model.isPublished ? 'Снять с публикации' : 'Опубликовать'} className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors disabled:opacity-50 ${L ? 'border-[#e7e5e4] text-[#44403c] hover:bg-[#f6f2eb]' : 'border-white/[0.08] text-gray-300 hover:bg-white/[0.06]'}`}>
                                {togglingId === model.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : model.isPublished ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                              </button>
                            ) : null}
                            {canDelete ? (
                              <button type="button" disabled={deletingId === model.id} onClick={() => void handleDelete(model)} title="Удалить анкету" className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors disabled:opacity-50 ${L ? 'border-[#e7e5e4] text-[#b32d2e] hover:bg-[#fef2f2]' : 'border-white/[0.08] text-red-400 hover:bg-red-500/10'}`}>
                                {deletingId === model.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {!loading && total > PAGE_SIZE ? (
          <div className="mt-4 flex items-center justify-center gap-3">
            <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className={`${t.btnSecondary} px-3 py-1.5 text-xs disabled:pointer-events-none disabled:opacity-40`}>
              <ChevronLeft className="h-4 w-4" /> Назад
            </button>
            <span className={`text-xs tabular-nums ${t.muted}`}>Стр. {page} из {Math.max(1, Math.ceil(total / PAGE_SIZE))}</span>
            <button type="button" onClick={() => setPage((p) => (p * PAGE_SIZE < total ? p + 1 : p))} disabled={page * PAGE_SIZE >= total} className={`${t.btnSecondary} px-3 py-1.5 text-xs disabled:pointer-events-none disabled:opacity-40`}>
              Вперёд <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
