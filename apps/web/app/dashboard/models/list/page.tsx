/**
 * Models List Page
 * Browse and manage all model profiles
 */

'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { Search, Plus, User, Star, Edit, ExternalLink, Trash2, Loader2, Eye, EyeOff, ChevronLeft, ChevronRight } from 'lucide-react';
import { api, type EmployeeRow, type ExtraTelegramAccount } from '@/lib/api-client';
import { useAuth } from '@/components/AuthProvider';
import { Profile } from '@/types/model';
import { AVAILABILITY_LABEL, AVAILABILITY_DOT_COLOR, type AvailabilityStatus } from '@/lib/availability';
import { SelectDropdown } from '@/components/SelectDropdown';

import Image from 'next/image';
const PAGE_SIZE = 24;

export default function ModelsPage() {
  const router = useRouter();
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const { user } = useAuth();
  const isEmployee = user?.role === 'employee';
  const isManager = user?.role === 'manager';
  const showStatusSwitcher = isEmployee || isManager;
  const isPending = user?.role === 'manager' && user?.status === 'pending_verification';
  const canDelete = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'moderator';
  const [models, setModels] = useState<Profile[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  // Поиск/фильтры и сортировка теперь применяются на бэке ко всему набору анкет (не только к
  // уже загруженной странице) — см. getMyModelsPage → GET /models/my. Debounce, чтобы не
  // дёргать API на каждое нажатие клавиши.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'published' | 'draft'>('all');
  const [filterAvailability, setFilterAvailability] = useState<'all' | AvailabilityStatus>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState<{ modelId: string; status: AvailabilityStatus } | null>(null);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [myTgAccounts, setMyTgAccounts] = useState<ExtraTelegramAccount[]>([]);
  const [myTelegramUsername, setMyTelegramUsername] = useState<string | null>(null);
  const [, setUpdatingOperatorId] = useState<string | null>(null);

  useEffect(() => {
    if (!isManager) return;
    api.getEmployees().then(setEmployees).catch(() => setEmployees([]));
    api.getExtraTelegramAccounts().then(setMyTgAccounts).catch(() => setMyTgAccounts([]));
    api.getTelegramStatus().then((s) => setMyTelegramUsername(s.telegramUsername)).catch(() => setMyTelegramUsername(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager]);

  // Дебаунс поискового ввода — 350мс тишины после последней буквы. setPage(1) — в ТОМ ЖЕ
  // колбэке, что и setDebouncedSearch (не отдельным effect'ом): иначе они попадают в разные
  // рендеры, и loadModels успевает уйти со старой page + новым search до того, как page
  // сбросится — гонка ответов иногда показывала результат не на 1-й, а на следующей странице.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    loadModels(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch, filterStatus, filterAvailability]);

  // Счётчик запросов — если несколько вызовов loadModels наложились (например, начальная
  // загрузка без поиска ещё летит, когда уже ушёл запрос с поисковым текстом) и их ответы
  // пришли не в том порядке, применяем только результат САМОГО ПОСЛЕДНЕГО отправленного
  // запроса, устаревшие ответы просто игнорируем.
  const requestSeqRef = useRef(0);

  async function loadModels(targetPage: number) {
    const seq = ++requestSeqRef.current;
    try {
      setLoading(true);
      const { items, total: totalCount } = await api.getMyModelsPage({
        limit: PAGE_SIZE,
        offset: (targetPage - 1) * PAGE_SIZE,
        search: debouncedSearch || undefined,
        isPublished: filterStatus === 'all' ? undefined : filterStatus === 'published',
        availabilityStatus: filterAvailability === 'all' ? undefined : filterAvailability,
      });
      if (seq !== requestSeqRef.current) return;
      setModels(items);
      setTotal(totalCount);
    } catch (error) {
      if (seq !== requestSeqRef.current) return;
      console.error('Failed to load models:', error);
      setModels([]);
      setTotal(0);
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }

  const handleDelete = async (model: Profile) => {
    if (!window.confirm(`Удалить анкету «${model.displayName}»? Это действие необратимо.`)) return;
    setDeletingId(model.id);
    try {
      await api.deleteModel(model.id);
      setModels((prev) => prev.filter((m) => m.id !== model.id));
    } catch (error) {
      console.error('Failed to delete model:', error);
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
      console.error('Failed to toggle publish:', error);
      alert(error instanceof Error ? error.message : 'Не удалось изменить видимость анкеты');
    } finally {
      setTogglingId(null);
    }
  };

  const handleAvailabilityChange = async (model: Profile, status: AvailabilityStatus) => {
    if (status === model.availabilityStatus || updatingStatus) return;
    setUpdatingStatus({ modelId: model.id, status });
    try {
      const updated = await api.updateMyAvailability(model.id, status);
      setModels((prev) => prev.map((m) => (m.id === model.id ? { ...m, availabilityStatus: updated.availabilityStatus } : m)));
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Не удалось обновить статус');
    } finally {
      setUpdatingStatus(null);
    }
  };

  /** Значение select'а: '' (вся команда), userId (основной TG оператора), или userId:accountId (конкретный доп. слот). */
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

  const getStatusBadge = (model: Profile) => {
    if (!model.isPublished) return { label: 'Черновик', tone: 'draft' as const };
    if (model.verificationStatus === 'rejected') return { label: 'Отклонена', tone: 'rejected' as const };
    if (model.verificationStatus !== 'verified') return { label: 'На проверке', tone: 'pending' as const };
    return { label: 'Опубликована', tone: 'published' as const };
  };

  // Поиск/фильтры применены на бэке (см. loadModels) — models уже отфильтрованная страница.
  const filteredModels = models;
  const hasActiveFilters = !!debouncedSearch || filterStatus !== 'all' || filterAvailability !== 'all';

  // Без overflow-hidden на самой карточке — иначе выпадающий список «Оператор» обрезался бы
  // границами карточки. Скругление верхних углов фото теперь на его собственной обёртке ниже.
  const cardGrid = `${t.card} transition-all ${L ? 'hover:border-[#94700f]/40' : 'hover:border-[#d4af37]/30'} group`;

  return (
    <ProtectedRoute requiredRoles={['admin', 'manager', 'moderator', 'employee']}>
      <div className={`py-6 font-body sm:px-0 ${t.page}`}>
        <div className="mx-auto max-w-7xl">
          <div className="mb-8 flex items-center justify-between">
            <div>
              <h1 className={`text-3xl font-bold font-display ${L ? 'font-normal text-[#1b1712]' : 'text-white'}`}>
                Модели
              </h1>
              <p className={`mt-1 ${t.muted}`}>Управление анкетами моделей</p>
            </div>
            {user?.role === 'employee' ? null : isPending ? (
              <span
                title="Доступно после одобрения заявки"
                className={`inline-flex cursor-not-allowed items-center gap-2 rounded px-4 py-2 text-sm font-medium opacity-40 ${
                  L ? 'bg-[#94700f] text-white' : 'bg-gradient-to-r from-[#d4af37] to-[#b8941f] text-black'
                }`}
              >
                <Plus className="h-5 w-5" />
                <span className="hidden sm:inline">Добавить модель</span>
              </span>
            ) : (
              <Link href="/dashboard/models/create" className={t.btnPrimary + ' px-4 py-2'}>
                <Plus className="h-5 w-5" />
                <span className="hidden sm:inline">Добавить модель</span>
              </Link>
            )}
          </div>

          <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className={`absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 ${L ? 'text-[#57534e]' : 'text-gray-400'}`} />
              <input
                type="text"
                placeholder="Поиск по имени..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`${t.input} pl-10 ${L ? 'placeholder:text-[#57534e]' : 'placeholder-gray-500'}`}
              />
            </div>
            <div className="w-full shrink-0 md:w-48">
              <SelectDropdown
                value={filterAvailability}
                onChange={(v) => {
                  setFilterAvailability(v as 'all' | AvailabilityStatus);
                  setPage(1);
                }}
                light={L}
                options={[
                  { value: 'all', label: 'Все статусы' },
                  ...(Object.keys(AVAILABILITY_LABEL) as AvailabilityStatus[]).map((key) => ({
                    value: key,
                    label: AVAILABILITY_LABEL[key],
                  })),
                ]}
              />
            </div>
            <div className="flex shrink-0 flex-wrap gap-1.5 md:gap-2">
              {(['all', 'published', 'draft'] as const).map((key) => {
                const active = filterStatus === key;
                const colorClasses = active
                  ? L
                    ? 'border border-[#94700f] bg-[#94700f] text-white'
                    : 'bg-[#d4af37] text-black'
                  : L
                    ? 'border border-[#d6d3d1] bg-[#f6f2eb] text-[#44403c]'
                    : 'border border-white/[0.06] bg-[#141414] text-gray-400';
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setFilterStatus(key);
                      setPage(1);
                    }}
                    className={`rounded${L ? '' : '-lg'} px-2.5 py-1 text-xs font-medium md:px-4 md:py-2 md:text-sm ${colorClasses}`}
                  >
                    {key === 'all' ? 'Все' : key === 'published' ? 'Опубликованы' : 'Черновики'}
                  </button>
                );
              })}
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {[...Array(6)].map((_, i) => (
                <div key={i} className={`${t.card} overflow-hidden rounded-xl`}>
                  <div className="h-48 skeleton" />
                  <div className="space-y-3 p-4">
                    <div className="h-5 skeleton rounded" />
                    <div className="h-4 skeleton w-2/3 rounded" />
                    <div className="h-4 skeleton rounded" />
                    <div className="flex gap-2">
                      <div className="h-6 w-16 skeleton rounded-full" />
                      <div className="h-6 w-20 skeleton rounded-full" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {filteredModels.map((model) => (
                <div key={model.id} className={cardGrid}>
                  <div
                    className={`relative h-48 overflow-hidden ${L ? 'rounded-t-sm' : 'rounded-t-xl'} ${
                      L ? 'bg-gradient-to-br from-[#f6f2eb] to-[#e7e5e4]' : 'bg-gradient-to-br from-[#2a2a2a] to-[#1a1a1a]'
                    }`}
                  >
                    {model.mainPhotoUrl ? (
                      <Image unoptimized width={0} height={0} src={model.mainPhotoUrl} alt={model.displayName} className="h-full w-full object-cover" />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <User className={`h-16 w-16 ${L ? 'text-[#c9c4bc]' : 'text-gray-600'}`} />
                      </div>
                    )}
                    {model.eliteStatus && (
                      <div
                        className={`absolute right-2 top-2 rounded px-2 py-1 text-xs font-bold ${
                          L ? 'border border-[#d6d3d1] bg-[#f6f2eb] text-[#1b1712]' : 'bg-gradient-to-r from-[#d4af37] to-[#b8941f] text-black'
                        }`}
                      >
                        Элитная
                      </div>
                    )}
                    <div className="absolute bottom-2 right-2 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <a
                        href={`/models/${model.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`rounded p-1.5 transition-colors ${
                          L ? 'bg-white/90 text-[#94700f] hover:bg-[#fdfaf2]' : 'bg-black/50 hover:bg-[#d4af37]'
                        }`}
                        title="Открыть профиль"
                      >
                        <ExternalLink className={`h-4 w-4 ${L ? '' : 'text-white'}`} />
                      </a>
                      {isEmployee ? null : (
                        <Link
                          href={`/dashboard/models/${model.id}/edit`}
                          className={`rounded p-1.5 transition-colors ${
                            L ? 'bg-white/90 text-[#94700f] hover:bg-[#fdfaf2]' : 'bg-black/50 hover:bg-[#d4af37]'
                          }`}
                          title="Редактировать"
                        >
                          <Edit className={`h-4 w-4 ${L ? '' : 'text-white'}`} />
                        </Link>
                      )}
                      {canDelete ? (
                        <button
                          type="button"
                          disabled={togglingId === model.id}
                          onClick={() => handleTogglePublish(model)}
                          className={`rounded p-1.5 transition-colors disabled:opacity-50 ${
                            L ? 'bg-white/90 text-[#94700f] hover:bg-[#fdfaf2]' : 'bg-black/50 hover:bg-[#d4af37]'
                          }`}
                          title={model.isPublished ? 'Скрыть анкету' : 'Опубликовать анкету'}
                        >
                          {togglingId === model.id ? (
                            <Loader2 className={`h-4 w-4 animate-spin ${L ? '' : 'text-white'}`} />
                          ) : model.isPublished ? (
                            <EyeOff className={`h-4 w-4 ${L ? '' : 'text-white'}`} />
                          ) : (
                            <Eye className={`h-4 w-4 ${L ? '' : 'text-white'}`} />
                          )}
                        </button>
                      ) : null}
                      {canDelete ? (
                        <button
                          type="button"
                          disabled={deletingId === model.id}
                          onClick={() => handleDelete(model)}
                          className={`rounded p-1.5 transition-colors disabled:opacity-50 ${
                            L ? 'bg-white/90 text-[#dc2626] hover:bg-[#fef2f2]' : 'bg-black/50 text-red-400 hover:bg-red-500/80 hover:text-white'
                          }`}
                          title="Удалить анкету"
                        >
                          {deletingId === model.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="p-4">
                    <div className="mb-2 flex items-start justify-between">
                      <div>
                        <h3 className={`text-lg font-bold ${L ? 'text-[#1b1712]' : 'text-white'}`}>{model.displayName}</h3>
                        <p className={`text-sm ${t.muted}`}>@{model.slug}</p>
                      </div>
                      {model.verificationStatus === 'verified' && (
                        <div className="text-green-600" title="Проверена">
                          <Star className="h-5 w-5 fill-current" />
                        </div>
                      )}
                    </div>

                    <p className={`mb-3 line-clamp-2 text-sm ${t.muted}`}>
                      {model.biography || 'Биография не заполнена'}
                    </p>

                    {model.physicalAttributes && (
                      <div className={`mb-3 flex gap-3 text-xs ${L ? 'text-[#57534e]' : 'text-[#a8a29e]'}`}>
                        {model.physicalAttributes.age && <span>Возраст: {model.physicalAttributes.age}</span>}
                        {model.physicalAttributes.height && <span>{model.physicalAttributes.height} см</span>}
                      </div>
                    )}

                    {showStatusSwitcher ? (
                      <div className="grid grid-cols-2 gap-1.5">
                        {(Object.keys(AVAILABILITY_LABEL) as AvailabilityStatus[]).map((status) => {
                          const isActive = model.availabilityStatus === status;
                          const isLoadingStatus = updatingStatus?.modelId === model.id && updatingStatus.status === status;
                          const isBusy = updatingStatus?.modelId === model.id;
                          return (
                            <button
                              key={status}
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAvailabilityChange(model, status)}
                              className={`flex items-center gap-1.5 rounded px-2 py-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                isActive
                                  ? L
                                    ? 'border border-[#94700f] bg-[#94700f]/10 text-[#94700f]'
                                    : 'border border-[#d4af37]/40 bg-[#d4af37]/10 text-[#d4af37]'
                                  : L
                                    ? 'border border-[#d6d3d1] bg-white text-[#44403c] hover:bg-[#f6f2eb]'
                                    : 'border border-white/[0.08] bg-white/[0.04] text-gray-300 hover:bg-white/[0.08]'
                              }`}
                            >
                              {isLoadingStatus ? (
                                <div className={`h-2 w-2 shrink-0 animate-spin rounded-full border-2 border-t-transparent ${L ? 'border-[#94700f]/30 border-t-[#94700f]' : 'border-[#d4af37]/30 border-t-[#d4af37]'}`} />
                              ) : (
                                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${AVAILABILITY_DOT_COLOR[status]}`} />
                              )}
                              {AVAILABILITY_LABEL[status]}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between">
                        {(() => {
                          const badge = getStatusBadge(model);
                          const toneClasses: Record<typeof badge.tone, string> = {
                            published: L
                              ? 'border border-[#059669] bg-[#edfaef] text-[#059669]'
                              : 'bg-green-500/10 text-green-500',
                            pending: L
                              ? 'border border-[#94700f] bg-[#fdfaf2] text-[#94700f]'
                              : 'bg-blue-500/10 text-blue-400',
                            rejected: L
                              ? 'border border-[#dc2626] bg-[#fef2f2] text-[#dc2626]'
                              : 'bg-red-500/10 text-red-400',
                            draft: L
                              ? 'border border-[#dba617] bg-[#fcf9e8] text-[#996800]'
                              : 'bg-yellow-500/10 text-yellow-500',
                          };
                          return (
                            <span className={`rounded px-2 py-1 text-xs ${toneClasses[badge.tone]}`}>
                              {badge.label}
                            </span>
                          );
                        })()}
                      </div>
                    )}

                    {isManager && (
                      <div className="mt-3 border-t border-white/[0.06] pt-3">
                        <label className={`mb-1 block text-[10px] font-medium uppercase ${t.muted}`}>Оператор</label>
                        <SelectDropdown
                          value={
                            model.operatorTelegramAccountId
                              ? `${model.operatorUserId}:${model.operatorTelegramAccountId}`
                              : (model.operatorUserId ?? '')
                          }
                          onChange={(v) => handleOperatorChange(model, v)}
                          light={L}
                          options={[
                            { value: '', label: 'Вся команда' },
                            { value: user!.id, label: `Мой ТГ - ${myTelegramUsername || 'не привязан'}` },
                            ...myTgAccounts.map((acc) => ({
                              value: `${user!.id}:${acc.id}`,
                              label: `Мой ТГ - ${acc.label || acc.telegramUsername || 'без имени'}`,
                            })),
                            ...employees.map((e, i) => ({
                              value: e.userId,
                              label: `Сотрудник - ${e.fullName?.trim() || e.login || 'Без имени'}`,
                              dividerBefore: i === 0,
                            })),
                          ]}
                        />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && filteredModels.length === 0 && (
            <div className="py-20 text-center">
              <div
                className={`mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border ${
                  L ? 'border-[#d6d3d1] bg-white' : 'border-white/[0.06] bg-[#141414]'
                }`}
              >
                <svg className={`h-10 w-10 ${L ? 'text-[#c9c4bc]' : 'text-gray-600'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
                  />
                </svg>
              </div>
              <h3 className={`mb-2 text-xl font-bold ${L ? 'text-[#1b1712]' : 'text-white'}`}>Модели не найдены</h3>
              <p className={`mb-6 ${t.muted}`}>
                {hasActiveFilters ? 'Попробуйте изменить поиск или фильтры' : 'Добавьте первую модель'}
              </p>
              {!hasActiveFilters && (
                isPending ? (
                  <span
                    title="Доступно после одобрения заявки"
                    className={`inline-flex cursor-not-allowed items-center gap-2 rounded px-6 py-3 text-sm font-medium opacity-40 ${
                      L ? 'bg-[#94700f] text-white' : 'bg-gradient-to-r from-[#d4af37] to-[#b8941f] text-black'
                    }`}
                  >
                    <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Добавить модель
                  </span>
                ) : (
                  <button type="button" onClick={() => router.push('/dashboard/models/create')} className={t.btnPrimary + ' px-6 py-3'}>
                    <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Добавить модель
                  </button>
                )
              )}
            </div>
          )}

          {!loading && total > PAGE_SIZE && (
            // sticky bottom-0 — пагинация всегда видна внизу экрана при прокрутке списка,
            // не только когда домотал до конца страницы. Фон в цвет <main>, чтобы карточки
            // не просвечивали сквозь бар при скролле под ним.
            <div
              className={`sticky bottom-0 z-10 mt-8 flex items-center justify-center gap-3 border-t py-4 ${
                L ? 'border-[#d6d3d1] bg-[#faf8f4]' : 'border-white/[0.06] bg-[#0a0a0a]'
              }`}
            >
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className={t.btnSecondary + ' disabled:pointer-events-none'}
              >
                <ChevronLeft className="h-4 w-4" />
                Назад
              </button>
              <span className={`text-sm ${t.muted}`}>
                Стр. {page} из {Math.max(1, Math.ceil(total / PAGE_SIZE))}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => (p * PAGE_SIZE < total ? p + 1 : p))}
                disabled={page * PAGE_SIZE >= total}
                className={t.btnSecondary + ' disabled:pointer-events-none'}
              >
                Вперёд
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </ProtectedRoute>
  );
}
