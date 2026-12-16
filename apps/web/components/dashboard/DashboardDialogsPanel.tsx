'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  BadgeCheck,
  ExternalLink,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { publicMediaUrl } from '@/lib/public-media-url';
import { formatDateRu, formatMoneyRu, formatTimeRu, mskDateInputValue } from '@/lib/format-date';
import { supportStaffApi, type StaffSupportThread } from '@/lib/support-staff-api';
import { api } from '@/lib/api-client';
import type { MessagesConversation } from '@/types/chat';
import ChatPanel from '@/components/ChatPanel';
import { DashboardSupportInbox } from '@/components/DashboardSupportInbox';

type DialogTab = 'all' | 'users' | 'guests';

type UnifiedItem =
  | { kind: 'user'; id: string; name: string; roleLabel: string; avatarUrl: string | null; preview: string; at: string | null; unread: boolean; conv: MessagesConversation }
  | { kind: 'guest'; id: string; name: string; roleLabel: string; avatarUrl: null; preview: string; at: string | null; unread: boolean; thread: StaffSupportThread };

function roleLabel(role?: string): string {
  switch (role) {
    case 'model': return 'Анкета';
    case 'client': return 'Клиент';
    case 'admin': return 'Админ';
    case 'moderator': return 'Модератор';
    case 'manager': return 'Менеджер';
    case 'employee': return 'Сотрудник';
    default: return 'Пользователь';
  }
}

function convName(c: MessagesConversation): string {
  const i = c.interlocutor;
  if (!i) return 'Диалог';
  return i.modelDisplayName?.trim() || i.fullName?.trim() || i.login?.trim() || i.email?.split('@')[0] || `@${i.telegramUsername ?? ''}` || roleLabel(i.role);
}

function formatListTime(iso: string | null): string {
  if (!iso) return '';
  if (mskDateInputValue(iso) === mskDateInputValue()) return formatTimeRu(iso, { hour: '2-digit', minute: '2-digit' });
  return formatDateRu(iso, { day: '2-digit', month: '2-digit' });
}

function Avatar({ name, url, guest, size = 40 }: { name: string; url: string | null; guest?: boolean; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    return (
      <Image
        unoptimized
        width={size}
        height={size}
        src={publicMediaUrl(url)}
        alt=""
        onError={() => setBroken(true)}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full font-body font-semibold ${
        guest ? 'bg-[#e7e5e4] text-[#57534e]' : 'bg-[#d4af37]/15 text-[#8a6808]'
      }`}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {guest ? <User style={{ width: size * 0.45, height: size * 0.45 }} /> : (name.trim()[0]?.toUpperCase() ?? '?')}
    </div>
  );
}

/** Карточка контекста анкеты справа от диалога с моделью: статус, параметры, ставка и быстрые действия. */
function ModelDialogContextCard({ modelId, light }: { modelId: string; light: boolean }) {
  const t = dashboardTone(light);
  const [profile, setProfile] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      api.getModelById(modelId),
      api.getProfileMedia(modelId).catch(() => []),
    ])
      .then(([p, media]) => {
        if (cancelled) return;
        const list = Array.isArray(media) ? media : (media as any)?.items ?? [];
        const publicMedia = list.filter((m: any) => !['verified', 'verification_video'].includes(m.albumCategory) && m.moderationStatus !== 'rejected');
        setProfile({
          ...p,
          publicMedia,
          photoCount: publicMedia.filter((m: any) => m.fileType === 'photo').length,
          videoCount: publicMedia.filter((m: any) => m.fileType === 'video').length,
        });
      })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Не удалось загрузить анкету'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [modelId]);

  if (loading) {
    return (
      <div className={`${t.card} flex min-h-[220px] items-center justify-center ${t.muted}`}>
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }
  if (error || !profile) {
    return <div className={`${t.card} p-4 text-sm ${t.muted}`}>{error ?? 'Анкета не найдена'}</div>;
  }

  const pa = profile.physicalAttributes ?? {};
  const verif = profile.verificationStatus === 'verified' ? 'Проверена' : profile.verificationStatus === 'rejected' ? 'Отклонена' : 'На проверке';
  const photo = profile.mainPhotoUrl || profile.publicMedia.find((m: any) => m.fileType === 'photo')?.url;

  return (
    <aside className={`${t.card} flex w-[260px] shrink-0 flex-col overflow-hidden`} data-qa-dialog-context>
      <div className={`relative aspect-[4/3] w-full overflow-hidden ${light ? 'bg-[#f6f2eb]' : 'bg-[#0f0e0d]'}`}>
        {photo ? (
          <Image unoptimized width={260} height={195} src={publicMediaUrl(photo)} alt={profile.displayName} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center"><User className="h-10 w-10 opacity-30" /></div>
        )}
        <span className={`absolute left-2.5 top-2.5 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
          profile.verificationStatus === 'verified'
            ? 'bg-emerald-500/90 text-white'
            : profile.verificationStatus === 'rejected'
              ? 'bg-red-500/90 text-white'
              : 'bg-amber-400/95 text-[#1b1712]'
        }`}>
          {profile.verificationStatus === 'verified' ? <BadgeCheck className="mr-1 inline h-3 w-3" /> : null}
          {verif}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <h3 className={`font-display text-base font-semibold ${light ? 'text-[#1b1712]' : 'text-white'}`}>
            {profile.displayName}{pa.age ? `, ${pa.age}` : ''}
          </h3>
          <p className={`mt-0.5 text-xs ${t.muted}`}>
            {[pa.city, pa.district].filter(Boolean).join(' · ') || 'Город не указан'}
          </p>
        </div>
        <div className={`space-y-1.5 border-y py-2.5 text-xs ${light ? 'border-[rgba(28,22,14,0.08)]' : 'border-white/[0.07]'}`}>
          <div className="flex justify-between"><span className={t.muted}>Ставка</span><span className="font-semibold tabular-nums">{profile.rateHourly ? `${formatMoneyRu(Number(profile.rateHourly))} ₽/ч` : '—'}</span></div>
          <div className="flex justify-between"><span className={t.muted}>Публикация</span><span>{profile.isPublished ? 'Опубликована' : 'Черновик'}</span></div>
          <div className="flex justify-between"><span className={t.muted}>Медиа</span><span>{profile.photoCount} фото · {profile.videoCount} видео</span></div>
        </div>
        <div className="mt-auto flex flex-col gap-2">
          <Link href={`/dashboard/models/${profile.id}/edit`} className={t.btnPrimary + ' w-full text-xs'}>
            <Pencil className="h-3.5 w-3.5" /> Редактировать анкету
          </Link>
          <Link href={`/dashboard/models/${profile.id}/view`} className={t.btnSecondary + ' w-full text-xs'}>
            <ExternalLink className="h-3.5 w-3.5" /> Просмотр в админке
          </Link>
        </div>
      </div>
    </aside>
  );
}

export function DashboardDialogsPanel() {
  const { user } = useAuth();
  const { isWpAdmin: light } = useDashboardTheme();
  const t = dashboardTone(light);
  const searchParams = useSearchParams();

  const initialTab = (searchParams.get('tab') as DialogTab) || 'all';
  const [tab, setTab] = useState<DialogTab>(['all', 'users', 'guests'].includes(initialTab) ? initialTab : 'all');
  const [query, setQuery] = useState('');
  const [convs, setConvs] = useState<MessagesConversation[]>([]);
  const [threads, setThreads] = useState<StaffSupportThread[]>([]);
  const [active, setActive] = useState<{ kind: 'user' | 'guest'; id: string } | null>(null);
  const [activeInterlocutor, setActiveInterlocutor] = useState<MessagesConversation['interlocutor'] | null>(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const deepLinkHandled = useRef(false);

  const loadLists = useCallback(async () => {
    if (!user) return;
    await Promise.all([
      api.getConversations().then(setConvs).catch(() => {}),
      supportStaffApi.threads(50).then((p) => setThreads(p.items)).catch(() => {}),
    ]);
  }, [user]);

  useEffect(() => {
    void loadLists();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void loadLists(); }, 15000);
    return () => clearInterval(timer);
  }, [loadLists]);

  // Deep-link: ?with=<userId> или ?conversation=<convId> (со старых /dashboard/messages и /model-уведомлений)
  useEffect(() => {
    if (deepLinkHandled.current || convs.length === 0) return;
    const withUser = searchParams.get('with');
    const convId = searchParams.get('conversation');
    if (convId) {
      deepLinkHandled.current = true;
      setTab('users');
      setActive({ kind: 'user', id: convId });
      setMobileChatOpen(true);
    } else if (withUser) {
      deepLinkHandled.current = true;
      const existing = convs.find((c) => c.interlocutor?.userId === withUser);
      if (existing) {
        setTab('users');
        setActive({ kind: 'user', id: existing.conversationId });
        setMobileChatOpen(true);
      } else {
        api.startConversation(withUser, searchParams.get('modelId') ?? undefined).then(({ conversationId }) => {
          setTab('users');
          setActive({ kind: 'user', id: conversationId });
          setMobileChatOpen(true);
          void loadLists();
        }).catch(() => {});
      }
    }
  }, [convs, searchParams, loadLists]);

  const items = useMemo<UnifiedItem[]>(() => {
    const u: UnifiedItem[] = convs.map((c) => ({
      kind: 'user',
      id: c.conversationId,
      name: convName(c),
      roleLabel: roleLabel(c.interlocutor?.role),
      avatarUrl: c.interlocutor?.avatarUrl ?? null,
      preview: c.lastMessage?.content ?? 'Нет сообщений',
      at: c.lastMessage?.createdAt ?? null,
      unread: c.unread,
      conv: c,
    }));
    const g: UnifiedItem[] = threads.map((th) => ({
      kind: 'guest',
      id: th.id,
      name: th.displayName,
      roleLabel: 'Гость сайта',
      avatarUrl: null,
      preview: th.lastMessage ? `${th.lastMessage.sender === 'operator' ? 'Вы: ' : ''}${th.lastMessage.text}` : 'Нет сообщений',
      at: th.updatedAt ?? th.lastMessage?.createdAt ?? null,
      unread: th.unreadCount > 0,
      thread: th,
    }));
    const all = [...u, ...g].sort((a, b) => new Date(b.at ?? 0).getTime() - new Date(a.at ?? 0).getTime());
    const q = query.trim().toLowerCase();
    return all.filter((item) => {
      if (tab === 'users' && item.kind !== 'user') return false;
      if (tab === 'guests' && item.kind !== 'guest') return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || item.preview.toLowerCase().includes(q);
    });
  }, [convs, threads, tab, query]);

  const unreadUsers = useMemo(() => convs.filter((c) => c.unread).length, [convs]);
  const unreadGuests = useMemo(() => threads.reduce((sum, th) => sum + (th.unreadCount > 0 ? 1 : 0), 0), [threads]);

  const selectItem = (item: UnifiedItem) => {
    setActive({ kind: item.kind, id: item.id });
    setMobileChatOpen(true);
    if (item.kind === 'user') {
      setConvs((prev) => prev.map((c) => (c.conversationId === item.id ? { ...c, unread: false } : c)));
    } else {
      setThreads((prev) => prev.map((th) => (th.id === item.id ? { ...th, unreadCount: 0 } : th)));
    }
  };

  const openNewDialog = async () => {
    setShowNewDialog(true);
    if (allUsers.length === 0) {
      const users = await api.getMessagesUsers().catch(() => []);
      setAllUsers(users);
    }
  };

  const startWithUser = async (targetUserId: string) => {
    setShowNewDialog(false);
    setUserSearch('');
    try {
      const { conversationId } = await api.startConversation(targetUserId);
      await loadLists();
      setTab('users');
      setActive({ kind: 'user', id: conversationId });
      setMobileChatOpen(true);
    } catch { /* ignore */ }
  };

  if (!user) return null;

  const isModelContext = active?.kind === 'user' && activeInterlocutor?.role === 'model' && !!activeInterlocutor.modelId;
  const chipCls = (activeChip: boolean) =>
    `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
      activeChip
        ? 'bg-[#d4af37] text-[#1b1712] font-semibold'
        : lightChipCls(light)
    }`;

  return (
    <div className={`flex h-[calc(100dvh-150px)] min-h-[540px] flex-col gap-4 overflow-hidden font-body ${t.page}`} data-qa-dashboard-dialogs>
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className={t.h1}>Диалоги</h1>
          <p className={`mt-1 text-sm ${t.muted}`}>Переписка с моделями, клиентами и обращения гостей с сайта — в одном окне.</p>
        </div>
        <button type="button" onClick={() => void openNewDialog()} className={t.btnPrimary}>
          <Plus className="h-4 w-4" /> Новый диалог
        </button>
      </div>

      <div className={`flex min-h-0 flex-1 overflow-hidden rounded-xl border ${light ? 'border-[rgba(28,22,14,0.1)] bg-white shadow-[0_1px_2px_rgba(28,22,14,0.04)]' : 'border-white/[0.08] bg-[#111111]'}`}>
        {/* Unified list */}
        <div className={`min-h-0 w-full shrink-0 flex-col border-r md:w-[320px] ${light ? 'border-[rgba(28,22,14,0.08)]' : 'border-white/[0.06]'} ${mobileChatOpen ? 'hidden md:flex' : 'flex'}`}>
          <div className={`space-y-2.5 border-b p-3 ${light ? 'border-[rgba(28,22,14,0.08)]' : 'border-white/[0.06]'}`}>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              <button type="button" className={chipCls(tab === 'all')} onClick={() => setTab('all')}>
                Все {unreadUsers + unreadGuests > 0 ? <span className="opacity-75">({unreadUsers + unreadGuests})</span> : null}
              </button>
              <button type="button" className={chipCls(tab === 'users')} onClick={() => setTab('users')}>
                Пользователи {unreadUsers > 0 ? <span className="opacity-75">({unreadUsers})</span> : null}
              </button>
              <button type="button" className={chipCls(tab === 'guests')} onClick={() => setTab('guests')}>
                Гости сайта {unreadGuests > 0 ? <span className="opacity-75">({unreadGuests})</span> : null}
              </button>
            </div>
            <div className="relative">
              <Search className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${t.muted}`} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск по диалогам…"
                data-qa-dialogs-search
                className={`${t.input} pl-9 text-xs`}
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {items.length === 0 ? (
              <div className={`flex flex-col items-center justify-center gap-2 px-6 py-10 text-center text-xs ${t.muted}`}>
                <MessageSquare className="h-7 w-7 opacity-40" />
                {query ? 'Ничего не найдено по запросу' : 'Диалогов пока нет'}
              </div>
            ) : (
              items.map((item) => {
                const isActive = active?.kind === item.kind && active.id === item.id;
                return (
                  <button
                    key={`${item.kind}:${item.id}`}
                    type="button"
                    data-qa-dialog-item={item.kind}
                    onClick={() => selectItem(item)}
                    className={`flex w-full items-center gap-3 border-b px-3.5 py-3 text-left transition-colors ${
                      light ? 'border-[rgba(28,22,14,0.06)]' : 'border-white/[0.04]'
                    } ${isActive ? 'bg-[#d4af37]/[0.12]' : light ? 'hover:bg-[#faf8f4]' : 'hover:bg-white/[0.03]'}`}
                  >
                    <Avatar name={item.name} url={item.avatarUrl} guest={item.kind === 'guest'} size={38} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`truncate text-sm font-medium ${light ? 'text-[#1b1712]' : 'text-white'}`}>{item.name}</span>
                        <span className={`shrink-0 text-[10px] tabular-nums ${t.muted}`}>{formatListTime(item.at)}</span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className={`truncate text-xs ${t.muted}`}>{item.preview}</span>
                        {item.unread ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#d4af37]" aria-label="Непрочитано" />
                        ) : null}
                      </div>
                      <span className={`mt-1 inline-block rounded px-1.5 py-px text-[9px] font-medium ${
                        item.kind === 'guest'
                          ? light ? 'bg-[#f6f2eb] text-[#57534e]' : 'bg-white/[0.06] text-white/50'
                          : light ? 'bg-[#d4af37]/15 text-[#8a6808]' : 'bg-[#d4af37]/10 text-[#e0c25a]'
                      }`}>
                        {item.roleLabel}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active conversation */}
        <div className={`min-h-0 min-w-0 flex-1 ${mobileChatOpen ? 'flex' : 'hidden md:flex'}`}>
          {active?.kind === 'user' ? (
            <ChatPanel
              key="user-chat"
              currentUserId={user.id}
              light={light}
              hideSidebar
              controlledConvId={active.id}
              onConversationsChange={setConvs}
              onActiveInterlocutorChange={setActiveInterlocutor}
            />
          ) : active?.kind === 'guest' ? (
            <DashboardSupportInbox
              key={`guest-${active.id}`}
              light={light}
              hideSidebar
              controlledThreadId={active.id}
              onThreadsChange={(list) => setThreads(list)}
            />
          ) : (
            <div className={`flex flex-1 flex-col items-center justify-center gap-3 ${t.muted}`}>
              <ShieldCheck className="h-10 w-10 opacity-30" strokeWidth={1.5} />
              <p className="text-sm">Выберите диалог слева, чтобы ответить</p>
            </div>
          )}
        </div>

        {/* Context card for model dialogs */}
        {isModelContext ? <ModelDialogContextCard key={activeInterlocutor!.modelId!} modelId={activeInterlocutor!.modelId!} light={light} /> : null}

        {/* Mobile back overlay button when chat is open */}
        {mobileChatOpen && active ? (
          <button
            type="button"
            onClick={() => { setMobileChatOpen(false); setActive(null); }}
            className={`absolute left-3 top-3 z-10 rounded-lg p-1.5 md:hidden ${light ? 'bg-white text-[#1b1712] shadow' : 'bg-[#1c1917] text-white shadow'}`}
            aria-label="К списку диалогов"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {/* New dialog modal */}
      {showNewDialog ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setShowNewDialog(false)}>
          <div
            className={`w-full max-w-md rounded-xl border p-4 shadow-2xl ${light ? 'border-[rgba(28,22,14,0.12)] bg-white' : 'border-white/[0.08] bg-[#141414]'}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className={`font-display text-base font-semibold ${light ? 'text-[#1b1712]' : 'text-white'}`}>Новый диалог</h3>
              <button type="button" onClick={() => setShowNewDialog(false)} className={t.muted} aria-label="Закрыть"><X className="h-4 w-4" /></button>
            </div>
            <input
              autoFocus
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Поиск по имени, логину или email…"
              className={`${t.input} mb-3`}
            />
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {allUsers
                .filter((u) => {
                  const q = userSearch.trim().toLowerCase();
                  if (!q) return true;
                  return [u.modelDisplayName, u.fullName, u.login, u.email, u.telegramUsername].some((v) => v?.toLowerCase().includes(q));
                })
                .map((u) => {
                  const name = u.modelDisplayName || u.fullName || u.login || u.email || roleLabel(u.role);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => void startWithUser(u.id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${light ? 'hover:bg-[#faf8f4]' : 'hover:bg-white/[0.04]'}`}
                    >
                      <Avatar name={name} url={u.avatarUrl} size={34} />
                      <div className="min-w-0 flex-1">
                        <div className={`truncate text-sm font-medium ${light ? 'text-[#1b1712]' : 'text-white'}`}>{name}</div>
                        <div className={`truncate text-xs ${t.muted}`}>{u.email ?? roleLabel(u.role)}</div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function lightChipCls(light: boolean): string {
  return light
    ? 'border border-[rgba(28,22,14,0.1)] bg-[#faf8f4] text-[#44403c] hover:bg-white'
    : 'border border-white/[0.08] bg-white/[0.03] text-white/60 hover:bg-white/[0.06]';
}
