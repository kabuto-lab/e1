'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import { LifeBuoy, ShieldCheck, UserRound, Paperclip, Loader2 } from 'lucide-react';
import api, { resolveUploadMimeType, refreshOnce } from '@/lib/api-client';
import { bindSocketSession } from '@/lib/socket-session';
import { publicMediaUrl } from '@/lib/public-media-url';
import { useAuth } from '@/components/AuthProvider';
import { ymGoal } from '@/lib/metrika';
import { ChatHelpPanel } from '@/components/chat/ChatHelpPanel';
import { ChatMessage, MessagesConversation, TeamInboxItem } from '@/types/chat';

import Image from 'next/image';
import { formatDateRu, formatTimeRu, mskDateInputValue } from '@/lib/format-date';
function roleLabel(role: string) {
  const map: Record<string, string> = {
    client: 'Клиент',
    model: 'Модель',
    manager: 'Менеджер',
    admin: 'Админ',
  };
  return map[role] ?? role;
}

/** displayName анкеты (для моделей) → fullName → login → email prefix → @telegramUsername → роль + короткий ID.
 * Большинство аккаунтов (регистрация по логину, без fullName) отличаются друг от друга
 * только логином — без него все диалоги одной роли выглядели бы одинаково ("Клиент", "Модель").
 * TG-only клиенты (первый /start боту, без регистрации) вообще не имеют ни login, ни fullName,
 * ни email, а telegramUsername есть не у всех Telegram-аккаунтов — тогда добавляем кусок userId,
 * чтобы разные диалоги хотя бы визуально не сливались в одинаковое "Клиент". */
function userDisplayName(
  modelDisplayName: string | null | undefined,
  fullName: string | null | undefined,
  login: string | null | undefined,
  email: string | null | undefined,
  telegramUsername: string | null | undefined,
  role: string,
  userId?: string | null,
) {
  if (modelDisplayName?.trim()) return modelDisplayName.trim();
  if (fullName?.trim()) return fullName.trim();
  if (login?.trim()) return login.trim();
  if (email?.trim()) return email.trim().split('@')[0];
  if (telegramUsername?.trim()) return `@${telegramUsername.trim()}`;
  const base = roleLabel(role);
  return userId ? `${base} #${userId.slice(0, 4).toUpperCase()}` : base;
}

function initials(name: string | null | undefined) {
  if (!name) return '?';
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function formatTime(iso: string) {
  return formatTimeRu(iso, { hour: '2-digit', minute: '2-digit' });
}

function formatDate(iso: string) {
  if (mskDateInputValue(iso) === mskDateInputValue()) return formatTime(iso);
  return formatDateRu(iso, { day: '2-digit', month: '2-digit' });
}

/** Подпись бейджа-разделителя дня в чате: «Сегодня» / «Вчера» / «9 октября» (+год, если не текущий). */
function formatDaySeparator(iso: string) {
  const dateKey = mskDateInputValue(iso);
  const todayKey = mskDateInputValue();
  const yesterday = new Date(`${todayKey}T12:00:00+03:00`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const yesterdayKey = mskDateInputValue(yesterday);

  if (dateKey === todayKey) return 'Сегодня';
  if (dateKey === yesterdayKey) return 'Вчера';

  return formatDateRu(iso, {
    day: '2-digit',
    month: 'long',
    year: dateKey.slice(0, 4) === todayKey.slice(0, 4) ? undefined : 'numeric',
  });
}

function Avatar({
  name,
  photoUrl,
  size = 36,
  onClick,
  title,
}: {
  name: string | null | undefined;
  photoUrl?: string | null;
  size?: number;
  onClick?: () => void;
  title?: string;
}) {
  const [broken, setBroken] = useState(false);
  const clickableClass = onClick
    ? 'cursor-pointer ring-2 ring-transparent ring-offset-2 ring-offset-[#141414] transition-all hover:ring-[#D4AF37]/60 hover:scale-105'
    : '';
  const interactiveProps = onClick
    ? {
        role: 'button' as const,
        tabIndex: 0,
        title,
        onClick,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); }
        },
      }
    : {};

  if (photoUrl && !broken) {
    return (
      <Image unoptimized width={0} height={0}
        src={publicMediaUrl(photoUrl)}
        alt=""
        className={`flex-shrink-0 rounded-full object-cover ${clickableClass}`}
        style={{ width: size, height: size }}
        onError={() => setBroken(true)}
        {...interactiveProps}
      />
    );
  }
  return (
    <div
      className={`flex flex-shrink-0 items-center justify-center rounded-full bg-[#D4AF37]/10 font-body font-semibold text-[#D4AF37] ${clickableClass}`}
      style={{ width: size, height: size, fontSize: size * 0.33 }}
      {...interactiveProps}
    >
      {initials(name)}
    </div>
  );
}

function IconPlus() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function IconSend() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  );
}

function IconBack() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <line x1="10" y1="11" x2="10" y2="17" />
      <line x1="14" y1="11" x2="14" y2="17" />
    </svg>
  );
}

interface IProps {
  currentUserId: string;
  /** Тема кабинетов модели/клиента (.mc-*); по умолчанию — исходная тёмная (дашборд). */
  mc?: boolean;
  /** Светлая тема дашборда (используется, когда mc=false). */
  light?: boolean;
  /** Режим «Поддержка»: показывать только диалог с администрацией и справку в начале диалога. */
  adminOnly?: boolean;
  /** Скрыть встроенный список диалогов (когда список общий в DashboardDialogsPanel). */
  hideSidebar?: boolean;
  /** Выбор диалога снаружи (для общего списка диалогов). */
  controlledConvId?: string | null;
  /** Уведомление родителя об изменении списка диалогов (для счётчиков и общего списка). */
  onConversationsChange?: (conversations: MessagesConversation[]) => void;
  /** Уведомление родителя об активном собеседнике (для карточки контекста анкеты). */
  onActiveInterlocutorChange?: (interlocutor: MessagesConversation['interlocutor'] | null) => void;
}

export default function ChatPanel({
  currentUserId,
  mc = false,
  light = false,
  adminOnly = false,
  hideSidebar = false,
  controlledConvId,
  onConversationsChange,
  onActiveInterlocutorChange,
}: IProps) {
  const th = (dark: string, mcCls: string, lightCls?: string) => (mc ? mcCls : light ? (lightCls ?? dark) : dark);
  const { user: authUser, logout } = useAuth();
  const [conversations, setConversations] = useState<MessagesConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [allUsers, setAllUsers] = useState<{ id: string; fullName: string | null; login: string | null; email: string | null; telegramUsername: string | null; role: string; avatarUrl: string | null; modelDisplayName: string | null }[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendWarning, setSendWarning] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');
  const [supportContacts, setSupportContacts] = useState<{ adminUserId: string | null; managerUserId: string | null } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [teamInbox, setTeamInbox] = useState<TeamInboxItem[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoAllowed, setPhotoAllowed] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const isTeamRole = authUser?.role === 'manager' || authUser?.role === 'employee';
  /** Актуальная роль для обработчиков сокета: без ref сокет пришлось бы переподключать при смене роли. */
  const isTeamRoleRef = useRef(isTeamRole);
  useEffect(() => {
    isTeamRoleRef.current = isTeamRole;
  }, [isTeamRole]);
  /** Грубый гейт по роли — экономит лишний запрос can-send-photo для ролей, которым фото
   * в принципе недоступны (клиент). Точный ответ для конкретного диалога — photoAllowed
   * (см. openConversation), именно он решает, показывать ли скрепку. */
  const roleMayHavePhotoAccess = isTeamRole || authUser?.role === 'admin' || authUser?.role === 'model';
  const canSendPhoto = roleMayHavePhotoAccess && photoAllowed;

  const socketRef = useRef<Socket | null>(null);
  const activeConvIdRef = useRef(activeConvId);
  useEffect(() => { activeConvIdRef.current = activeConvId; }, [activeConvId]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const token = localStorage.getItem('accessToken')?.replace(/^"|"$/g, '');
    if (!token) return;

    const explicitApi = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/$/, '');
    const rawBase = explicitApi || window.location.origin;
    // Extract just the origin (drop /api path if present) so socket.io uses namespace /messages
    const socketOrigin = (() => { try { return new URL(rawBase, window.location.origin).origin; } catch { return window.location.origin; } })();

    const socket = io(`${socketOrigin}/messages`, {
      auth: { token },
      transports: ['websocket'],
      reconnectionAttempts: 5,
    });

    socketRef.current = socket;
    const disposeSession = bindSocketSession(socket, {
      getToken: () => localStorage.getItem('accessToken')?.replace(/^"|"$/g, '') ?? null,
      refresh: refreshOnce,
      onUnauthorized: logout,
      onReady: () => {
        if (activeConvIdRef.current) socket.emit('join_conversation', { conversationId: activeConvIdRef.current });
      },
    });

    socket.on('new_message', (msg: ChatMessage) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
      if (isTeamRoleRef.current) {
        api.getTeamInbox().then(setTeamInbox).catch(() => {});
      }
      setConversations((prev) =>
        prev
          .map((c) =>
            c.conversationId === msg.conversationId
              ? { ...c, lastMessage: { content: msg.content, senderId: msg.senderId, createdAt: msg.createdAt }, unread: msg.senderId !== currentUserId }
              : c,
          )
          .sort((a, b) => {
            const at = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
            const bt = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
            return bt - at;
          }),
      );
    });

    return () => { disposeSession(); socket.disconnect(); socketRef.current = null; };
  }, [currentUserId, logout]);

  useEffect(() => {
    onConversationsChange?.(conversations);
  }, [conversations, onConversationsChange]);

  useEffect(() => {
    api.getConversations().then(setConversations).catch(() => {});
  }, []);

  useEffect(() => {
    if (!authUser || authUser.role === 'admin' || authUser.role === 'moderator' || authUser.role === 'employee') return;
    api.getSupportContacts().then(setSupportContacts).catch(() => {});
  }, [authUser]);

  const loadTeamInbox = useCallback(() => {
    if (!isTeamRole) return;
    api.getTeamInbox().then(setTeamInbox).catch(() => {});
  }, [isTeamRole]);

  useEffect(() => { loadTeamInbox(); }, [loadTeamInbox]);

  const openConversation = useCallback(
    async (convId: string) => {
      if (activeConvId && socketRef.current) {
        socketRef.current.emit('leave_conversation', { conversationId: activeConvId });
      }

      setActiveConvId(convId);
      setMessages([]);
      setLoadingMsgs(true);
      setMobileView('chat');
      setSendWarning(null);
      setPhotoAllowed(false);

      try {
        const history = await api.getMessages(convId);
        setMessages(history);
      } catch {
        // ignore
      } finally {
        setLoadingMsgs(false);
      }

      if (roleMayHavePhotoAccess) {
        api.getCanSendPhoto(convId)
          .then(({ allowed }) => setPhotoAllowed(allowed))
          .catch(() => setPhotoAllowed(false));
      }

      socketRef.current?.emit('join_conversation', { conversationId: convId });
      setConversations((prev) =>
        prev.map((c) => (c.conversationId === convId ? { ...c, unread: false } : c)),
      );

      setTimeout(() => inputRef.current?.focus(), 100);
    },
    [activeConvId, roleMayHavePhotoAccess],
  );

  const deleteConversation = useCallback(
    async (convId: string) => {
      if (!window.confirm('Удалить диалог? Вся переписка будет удалена безвозвратно.')) return;
      try {
        await api.deleteConversation(convId);
        setConversations((prev) => prev.filter((c) => c.conversationId !== convId));
        if (activeConvId === convId) {
          if (socketRef.current) socketRef.current.emit('leave_conversation', { conversationId: convId });
          setActiveConvId(null);
          setMessages([]);
          setMobileView('list');
        }
      } catch {
        // ignore
      }
    },
    [activeConvId],
  );

  useEffect(() => {
    const el = messagesScrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const sendMessage = useCallback(async () => {
    const text = input.trim();
    if (!text || !activeConvId || sending) return;

    // Реальная отправка первого сообщения клиента — отдельная цель в Метрике от клика «Написать»
    // (platform_message_click на странице анкеты): тот стреляет на намерение, этот — на факт.
    const isFirstClientMessage = authUser?.role === 'client' && messages.length === 0;
    const contactModelUserId = conversations.find((c) => c.conversationId === activeConvId)?.interlocutor?.userId ?? null;

    setSending(true);
    setSendWarning(null);

    const appendLocal = (msg: ChatMessage) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setConversations((prev) =>
        prev.map((c) =>
          c.conversationId === activeConvId
            ? { ...c, lastMessage: { content: msg.content, senderId: msg.senderId, createdAt: msg.createdAt } }
            : c,
        ),
      );
    };

    if (socketRef.current?.connected) {
      // Таймаут ack: если соединение оборвётся до ответа сервера, вернём текст и разблокируем кнопку.
      const ackTimeout = window.setTimeout(() => {
        setSending(false);
        setInput((cur) => (cur ? cur : text));
        setSendWarning('Нет ответа сервера — сообщение не подтверждено, попробуйте ещё раз');
      }, 10_000);
      socketRef.current.emit(
        'send_message',
        { conversationId: activeConvId, content: text },
        async (response: { ok?: boolean; error?: string }) => {
          window.clearTimeout(ackTimeout);
          if (response?.error) {
            setSendWarning(response.error);
            setInput((cur) => (cur ? cur : text));
            setSending(false);
            return;
          }
          // Не полагаемся только на broadcast в WS-комнату: подтягиваем историю, чтобы отправитель сразу увидел сообщение.
          try {
            const saved = await api.getMessages(activeConvId);
            setMessages(saved);
          } catch { /* new_message по сокету всё равно добавит сообщение */ }
          if (isFirstClientMessage) ymGoal('platform_message_sent', { modelUserId: contactModelUserId });
          setSending(false);
        },
      );
      setInput('');
    } else {
      // Fallback на REST, если сокет ещё подключается или отвалился — сообщение не теряется.
      try {
        const saved = await api.sendChatMessage(activeConvId, { content: text });
        appendLocal(saved);
        if (isFirstClientMessage) ymGoal('platform_message_sent', { modelUserId: contactModelUserId });
        setInput('');
      } catch (e: unknown) {
        setSendWarning(e instanceof Error ? e.message : 'Не удалось отправить сообщение');
      } finally {
        setSending(false);
      }
    }
  }, [input, activeConvId, sending, authUser?.role, messages.length, conversations]);

  const sendPhoto = useCallback(async (file: File) => {
    if (!activeConvId || uploadingPhoto) return;

    const mimeType = resolveUploadMimeType(file);
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'].includes(mimeType)) {
      setSendWarning('Можно отправить только изображение');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setSendWarning('Файл слишком большой (макс. 20MB)');
      return;
    }

    setUploadingPhoto(true);
    setSendWarning(null);
    try {
      const { uploadUrl, cdnUrl } = await api.getChatPhotoUploadUrl(activeConvId, {
        fileName: file.name,
        mimeType,
        fileSize: file.size,
      });
      await api.uploadToMinIO(uploadUrl, file, mimeType);

      if (socketRef.current?.connected) {
        await new Promise<void>((resolve) => {
          socketRef.current!.emit(
            'send_message',
            { conversationId: activeConvId, content: '', attachmentUrl: cdnUrl },
            (response: { ok?: boolean; error?: string }) => {
              if (response?.error) setSendWarning(response.error);
              resolve();
            },
          );
        });
      } else {
        // Fallback на REST для фото при отвалившемся WebSocket.
        const saved = await api.sendChatMessage(activeConvId, { attachmentUrl: cdnUrl });
        setMessages((prev) => (prev.some((m) => m.id === saved.id) ? prev : [...prev, saved]));
      }
    } catch (e: unknown) {
      setSendWarning(e instanceof Error ? e.message : 'Не удалось отправить фото');
    } finally {
      setUploadingPhoto(false);
    }
  }, [activeConvId, uploadingPhoto]);

  const openNewDialog = async () => {
    if (allUsers.length === 0) {
      const users = await api.getMessagesUsers().catch(() => []);
      setAllUsers(users);
    }
    setShowNewDialog(true);
  };

  const startConversation = async (targetUserId: string, modelId?: string) => {
    setShowNewDialog(false);
    setHelpOpen(false);
    try {
      const { conversationId } = await api.startConversation(targetUserId, modelId);
      const updated = await api.getConversations();
      setConversations(updated);
      openConversation(conversationId);
    } catch {
      // ignore
    }
  };

  const searchParams = useSearchParams();
  const router = useRouter();
  const autoStartedRef = useRef(false);

  useEffect(() => {
    const targetUserId = searchParams.get('with');
    if (targetUserId && !autoStartedRef.current) {
      autoStartedRef.current = true;
      startConversation(targetUserId, searchParams.get('modelId') ?? undefined);
      router.replace(window.location.pathname);
      return;
    }
    // Переход из настроек кабинета «Написать в поддержку» → сразу открываем диалог с администрацией.
    if (searchParams.get('support') === 'admin' && !autoStartedRef.current) {
      autoStartedRef.current = true;
      const adminId = supportContacts?.adminUserId;
      if (adminId) startConversation(adminId);
      else setHelpOpen(true);
      router.replace(window.location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, supportContacts?.adminUserId]);

  const autoOpenedConvRef = useRef(false);

  useEffect(() => {
    const conversationId = searchParams.get('conversation');
    if (!conversationId || autoOpenedConvRef.current) return;
    autoOpenedConvRef.current = true;
    openConversation(conversationId);
    router.replace(window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // В режиме «Поддержка» сразу открываем диалог с администрацией, если он ещё не выбран.
  useEffect(() => {
    if (!adminOnly || activeConvId || !supportContacts?.adminUserId) return;
    startConversation(supportContacts.adminUserId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminOnly, supportContacts?.adminUserId, activeConvId]);

  const lastControlledRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (controlledConvId === undefined || controlledConvId === lastControlledRef.current) return;
    lastControlledRef.current = controlledConvId;
    if (controlledConvId && controlledConvId !== activeConvId) {
      void openConversation(controlledConvId);
    } else if (!controlledConvId && activeConvId) {
      setActiveConvId(null);
      setMessages([]);
      setMobileView('list');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlledConvId]);

  const displayedConversations = adminOnly
    ? conversations.filter((c) => c.interlocutor?.role === 'admin' || c.interlocutor?.role === 'moderator')
    : conversations;
  const activeConv = conversations.find((c) => c.conversationId === activeConvId);
  const activeInterlocutor = activeConv?.interlocutor ?? null;
  useEffect(() => {
    onActiveInterlocutorChange?.(activeInterlocutor);
  }, [activeInterlocutor, onActiveInterlocutorChange]);

  // Диалог из общего инбокса команды может отсутствовать в личном списке — тогда
  // берём имя/аватар/слаг анкеты из teamInbox, чтобы шапка чата не была пустой.
  const activeTeamItem = teamInbox.find((t) => t.conversationId === activeConvId);
  const headerName = activeConv
    ? userDisplayName(activeConv.interlocutor?.modelDisplayName, activeConv.interlocutor?.fullName, activeConv.interlocutor?.login, activeConv.interlocutor?.email, activeConv.interlocutor?.telegramUsername, activeConv.interlocutor?.role ?? '', activeConv.interlocutor?.userId)
    : activeTeamItem?.model?.displayName || activeTeamItem?.client?.fullName || activeTeamItem?.client?.login || 'Диалог';
  const headerAvatarUrl = activeConv ? activeConv.interlocutor?.avatarUrl : activeTeamItem?.model?.avatarUrl;
  const headerRoleLabel = activeConv ? roleLabel(activeConv.interlocutor?.role ?? '') : (activeTeamItem?.model ? 'Модель' : '');
  const modelSlug = activeConv?.interlocutor?.role === 'model'
    ? activeConv.interlocutor.modelSlug
    : (activeTeamItem?.model?.slug ?? null);
  const goToModelProfile = modelSlug ? () => router.push(`/models/${modelSlug}`) : null;

  return (
    <>
      <div className={`relative flex overflow-hidden rounded-2xl ${mc ? 'h-[calc(100dvh-180px)] min-h-[440px]' : hideSidebar ? 'h-full min-h-0' : 'h-[calc(100dvh-120px)] sm:h-[calc(100dvh-96px)]'} ${th('border border-white/[0.06] bg-[#111111]', 'mc-card', 'border border-[rgba(28,22,14,0.1)] bg-white')}`}>

        {/* ── Sidebar (always visible on sm+; list-only on mobile). В режиме «Поддержка» список не нужен — сразу диалог с администрацией. ── */}
        {!adminOnly && !hideSidebar ? (
        <div data-qa-chat-sidebar className={`flex-col ${th('border-r border-white/[0.06]', 'mc-border border-r', 'border-r border-[rgba(28,22,14,0.08)]')} ${mobileView === 'chat' ? 'hidden sm:flex' : 'flex'} w-full sm:w-64 flex-shrink-0`}>
          <div className={`flex items-center justify-between ${th('border-b border-white/[0.06]', 'mc-border border-b', 'border-b border-[rgba(28,22,14,0.08)]')} px-4 py-3`}>
            <span className={`${th('font-display text-sm font-semibold text-white', 'mc-text font-display text-sm font-semibold', 'font-display text-sm font-semibold text-[#1b1712]')}`}>Диалоги</span>
            {!adminOnly ? (
              <button
                onClick={openNewDialog}
                className={`rounded-lg p-1.5 ${th('text-white/40 transition-colors hover:bg-white/[0.06] hover:text-[#D4AF37]', 'mc-text-muted mc-hover-row mc-hover-gold-text transition-colors')}`}
                title="Новый диалог"
              >
                <IconPlus />
              </button>
            ) : null}
          </div>

          {authUser && !adminOnly && authUser.role !== 'admin' && authUser.role !== 'moderator' && authUser.role !== 'employee' && (
            <div className={`flex flex-col gap-0.5 ${th('border-b border-white/[0.06]', 'mc-border border-b')} px-2 py-2`}>
              <button
                type="button"
                data-qa-chat-help-open
                onClick={() => setHelpOpen((v) => !v)}
                aria-expanded={helpOpen}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left font-body text-xs ${helpOpen ? th('bg-white/[0.06] text-[#D4AF37]', 'mc-pill mc-gold') : ''} ${th('text-white/50 transition-colors hover:bg-white/[0.06] hover:text-[#D4AF37]', 'mc-text-muted mc-hover-row mc-hover-gold-text transition-colors')}`}
              >
                <LifeBuoy className="h-3.5 w-3.5 shrink-0" />
                Помощь
              </button>
              {supportContacts?.adminUserId && (
                <button
                  type="button"
                  onClick={() => startConversation(supportContacts.adminUserId!)}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left font-body text-xs ${th('text-white/50 transition-colors hover:bg-white/[0.06] hover:text-[#D4AF37]', 'mc-text-muted mc-hover-row mc-hover-gold-text transition-colors')}`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  Чат с администратором
                </button>
              )}
              {supportContacts?.managerUserId && (
                <button
                  type="button"
                  onClick={() => startConversation(supportContacts.managerUserId!)}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left font-body text-xs ${th('text-white/50 transition-colors hover:bg-white/[0.06] hover:text-[#D4AF37]', 'mc-text-muted mc-hover-row mc-hover-gold-text transition-colors')}`}
                >
                  <UserRound className="h-3.5 w-3.5 shrink-0" />
                  Чат с менеджером
                </button>
              )}
            </div>
          )}

          <div className="flex-1 overflow-y-auto">
            {displayedConversations.length === 0 && (
              <div className={`px-4 py-8 text-center font-body text-xs ${th('text-white/30', 'mc-text-faint')}`}>
                {adminOnly ? 'Загружаем диалог с администрацией…' : <>Нет активных диалогов.<br />Нажмите + чтобы начать.</>}
              </div>
            )}
            {displayedConversations.map((c) => {
              const name = userDisplayName(c.interlocutor?.modelDisplayName, c.interlocutor?.fullName, c.interlocutor?.login, c.interlocutor?.email, c.interlocutor?.telegramUsername, c.interlocutor?.role ?? '', c.interlocutor?.userId);
              const isActive = c.conversationId === activeConvId;
              return (
                <button
                  key={c.conversationId}
                  onClick={() => openConversation(c.conversationId)}
                  className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${isActive ? 'bg-[#D4AF37]/[0.08]' : th('hover:bg-white/[0.04]', 'mc-hover-row')}`}
                >
                  <Avatar name={name} photoUrl={c.interlocutor?.avatarUrl} size={36} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className={`truncate font-body text-sm font-medium ${isActive ? (mc ? 'mc-gold' : 'text-[#D4AF37]') : th('text-white', 'mc-text')}`}>
                        {name}
                      </span>
                      <span className={`flex-shrink-0 ${th('rounded bg-white/[0.06]', 'mc-pill rounded')} px-1.5 py-0.5 font-body text-[10px] ${th('text-white/35', 'mc-text-muted')}`}>
                        {roleLabel(c.interlocutor?.role ?? '')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className={`truncate font-body text-xs ${th('text-white/30', 'mc-text-faint')}`}>
                        {c.lastMessage?.content ?? 'Нет сообщений'}
                      </span>
                      {c.lastMessage && (
                        <span className={`flex-shrink-0 font-body text-[10px] ${th('text-white/25', 'mc-text-faint')}`}>
                          {formatDate(c.lastMessage.createdAt)}
                        </span>
                      )}
                      {c.unread && <span className="ml-1 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-[#D4AF37]" />}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        ) : null}

        {/* ── Chat area (always visible on sm+; chat-only on mobile) ── */}
        <div className={`flex-col flex-1 min-w-0 ${mobileView === 'list' && !hideSidebar ? 'hidden sm:flex' : 'flex'}`}>
          {!activeConvId ? (
            adminOnly ? (
              <div className="flex-1 overflow-y-auto">
                <ChatHelpPanel inline open onClose={() => {}} adminUserId={supportContacts?.adminUserId ?? null} onContactAdmin={(id) => void startConversation(id)} th={th} />
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center">
                <p className={`font-body text-sm ${th('text-white/20', 'mc-text-faint', 'text-[#a8a29e]')}`}>Выберите диалог или начните новый</p>
              </div>
            )
          ) : (
            <>
              {/* Chat header */}
              <div data-qa-chat-header className={`flex items-center gap-3 ${th('border-b border-white/[0.06]', 'mc-border border-b', 'border-b border-[rgba(28,22,14,0.08)]')} px-4 py-3`}>
                {/* Back button — mobile only */}
                <button
                  onClick={() => setMobileView('list')}
                  className={`mr-1 rounded-lg p-1 ${th('text-white/40 transition-colors hover:text-white', 'mc-text-muted hover:mc-text transition-colors', 'text-[#78716c] transition-colors hover:text-[#1b1712]')} ${hideSidebar ? 'hidden' : 'sm:hidden'}`}
                  aria-label="Назад"
                >
                  <IconBack />
                </button>
                <Avatar
                  name={headerName}
                  photoUrl={headerAvatarUrl}
                  size={32}
                  title={goToModelProfile ? 'Открыть анкету' : undefined}
                  onClick={goToModelProfile ?? undefined}
                />
                <div>
                  <div
                    className={`${th('font-body text-sm font-semibold text-white', 'mc-text font-body text-sm font-semibold', 'font-body text-sm font-semibold text-[#1b1712]')} ${goToModelProfile ? 'cursor-pointer transition-colors hover:text-[#94700f]' : ''}`}
                    title={goToModelProfile ? 'Открыть анкету' : undefined}
                    role={goToModelProfile ? 'button' : undefined}
                    tabIndex={goToModelProfile ? 0 : undefined}
                    onClick={goToModelProfile ?? undefined}
                    onKeyDown={goToModelProfile ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goToModelProfile(); } } : undefined}
                  >
                    {headerName}
                  </div>
                  <div className={`font-body text-xs ${th('text-white/30', 'mc-text-faint', 'text-[#78716c]')}`}>
                    {headerRoleLabel}
                  </div>
                </div>
                {activeConv && !adminOnly && (
                  <button
                    onClick={() => activeConvId && deleteConversation(activeConvId)}
                    className={`ml-auto rounded-lg p-1.5 ${th('text-white/30 transition-colors hover:bg-red-500/10 hover:text-red-400', 'mc-text-faint transition-colors hover:bg-red-500/10 hover:text-red-400', 'text-[#a8a29e] transition-colors hover:bg-red-500/10 hover:text-red-600')}`}
                    title="Удалить диалог"
                    aria-label="Удалить диалог"
                  >
                    <IconTrash />
                  </button>
                )}
              </div>

              {/* В режиме «Поддержка» справка закреплена блоком в начале диалога */}
              {adminOnly ? (
                <ChatHelpPanel inline open onClose={() => {}} adminUserId={supportContacts?.adminUserId ?? null} onContactAdmin={(id) => void startConversation(id)} th={th} />
              ) : null}

              {/* Messages */}
              <div ref={messagesScrollRef} className="flex-1 overflow-y-auto space-y-3 px-4 py-4">
                {loadingMsgs && (
                  <div className={`py-8 text-center font-body text-xs ${th('text-white/20', 'mc-text-faint', 'text-[#a8a29e]')}`}>Загрузка…</div>
                )}
                {!loadingMsgs && messages.length === 0 && (
                  <div className={`py-8 text-center font-body text-xs ${th('text-white/20', 'mc-text-faint', 'text-[#a8a29e]')}`}>Начните переписку</div>
                )}
                {messages.map((msg, i) => {
                  const isMine = msg.senderId === currentUserId;
                  const prevMsg = messages[i - 1];
                  const showDaySeparator =
                    !prevMsg || new Date(prevMsg.createdAt).toDateString() !== new Date(msg.createdAt).toDateString();

                  return (
                    <div key={msg.id}>
                      {showDaySeparator && (
                        <div className="my-3 flex items-center justify-center">
                          <span className={`${th('rounded-full bg-white/[0.06]', 'mc-pill rounded-full', 'rounded-full bg-[#f6f2eb]')} px-3 py-1 font-body text-[10px] font-medium ${th('text-white/40', 'mc-text-muted', 'text-[#78716c]')}`}>
                            {formatDaySeparator(msg.createdAt)}
                          </span>
                        </div>
                      )}
                    <div className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`w-fit max-w-[300px] sm:max-w-[400px] rounded-2xl px-4 py-2.5 ${isMine ? 'rounded-br-sm ' + th('bg-[#D4AF37]/[0.12] text-white', 'mc-text bg-[#D4AF37]/[0.12]', 'bg-[#d4af37]/20 text-[#1b1712]') : 'rounded-bl-sm ' + th('bg-white/[0.06] text-white', 'mc-pill mc-text', 'bg-[#f6f2eb] text-[#1b1712]')}`}>
                        {!isMine && (
                          <div className={`mb-0.5 font-body text-[10px] font-medium ${th('text-[#D4AF37]/70', 'text-[#D4AF37]/70', 'text-[#8a6808]')}`}>
                            {msg.senderName?.trim() || msg.senderLogin?.trim() || roleLabel(msg.senderRole)}
                            <span className={`ml-1 ${th('text-white/30', 'mc-text-faint', 'text-[#a8a29e]')}`}>· {roleLabel(msg.senderRole)}</span>
                          </div>
                        )}
                        {msg.attachmentUrl && (
                          <button
                            type="button"
                            onClick={() => window.open(publicMediaUrl(msg.attachmentUrl), '_blank', 'noopener,noreferrer')}
                            title="Открыть фото целиком в новой вкладке"
                            className="mb-1.5 block max-w-[240px] overflow-hidden rounded-lg bg-black/20"
                          >
                            {/* contain: вертикальные фото не должны резаться до квадрата —
                                в чате фото смотрят как документ/договорённость. */}
                            <Image unoptimized width={0} height={0}
                              src={publicMediaUrl(msg.attachmentUrl)}
                              alt="Фото"
                              className="max-h-[280px] w-auto max-w-full object-contain"
                            />
                          </button>
                        )}
                        {msg.content && (
                          <p className="font-body text-sm leading-relaxed break-words whitespace-pre-wrap">{msg.content}</p>
                        )}
                        <div className={`mt-0.5 font-body text-[10px] ${isMine ? 'text-right ' + th('text-white/30', 'mc-text-faint', 'text-[#78716c]') : th('text-white/25', 'mc-text-faint', 'text-[#a8a29e]')}`}>
                          {formatTime(msg.createdAt)}
                        </div>
                      </div>
                    </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {/* Input */}
              <div className={`${th('border-t border-white/[0.06]', 'mc-border border-t', 'border-t border-[rgba(28,22,14,0.08)]')} px-4 py-3`}>
                {sendWarning && (
                  <div className={`mb-2 rounded-lg border border-rose-400/20 bg-rose-400/10 px-3 py-2 font-body text-xs ${th('text-rose-300', 'mc-err', 'text-rose-700')}`}>
                    {sendWarning}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  {canSendPhoto && (
                    <>
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) void sendPhoto(file);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        disabled={uploadingPhoto}
                        title="Отправить фото"
                        className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${th('border border-white/[0.08]', 'mc-border border', 'border border-[rgba(28,22,14,0.12)]')} ${th('text-white/50 transition-colors hover:bg-white/[0.04] hover:text-white', 'mc-text-muted mc-hover-row hover:mc-text transition-colors', 'text-[#78716c] transition-colors hover:bg-[#faf8f4] hover:text-[#1b1712]')} disabled:opacity-40`}
                      >
                        {uploadingPhoto ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
                      </button>
                    </>
                  )}
                  <div className="relative flex-1">
                    <textarea
                      ref={inputRef}
                      rows={2}
                      aria-label="Сообщение"
                      value={input}
                      maxLength={500}
                      onChange={(e) => { setInput(e.target.value); setSendWarning(null); }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendMessage(); }
                      }}
                      placeholder="Написать сообщение…"
                      className={`block max-h-40 min-h-10 w-full resize-y rounded-xl px-4 py-2.5 font-body text-sm outline-none transition-colors focus:border-[#b8941f]/60 ${th('border border-white/[0.08] bg-white/[0.04] text-white placeholder:text-white/20', 'mc-input', 'border border-[rgba(28,22,14,0.14)] bg-[#faf8f4] text-[#1b1712] placeholder:text-[#a8a29e] focus:bg-white')}`}
                    />
                    {input.length > 400 && (
                      <span className={`absolute right-3 top-1/2 -translate-y-1/2 font-body text-[10px] ${input.length >= 500 ? 'text-rose-500' : th('text-white/30', 'mc-text-faint', 'text-[#a8a29e]')}`}>
                        {500 - input.length}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={sendMessage}
                    disabled={!input.trim() || sending || input.length > 500}
                    aria-label="Отправить сообщение"
                    className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[#D4AF37] text-black transition-opacity hover:opacity-90 disabled:opacity-30"
                  >
                    <IconSend />
                  </button>
                </div>
                <p className={`mt-1.5 font-body text-[10px] ${th('text-white/30', 'mc-text-faint', 'text-[#a8a29e]')}`}>
                  Enter — отправить · Shift+Enter — новая строка
                </p>
              </div>
            </>
          )}
        </div>

        {/* Справка открывается справа прямо в «Сообщениях», без перехода на /contacts и без email-формы */}
        <ChatHelpPanel
          open={helpOpen}
          onClose={() => setHelpOpen(false)}
          adminUserId={supportContacts?.adminUserId ?? null}
          onContactAdmin={(adminId) => void startConversation(adminId)}
          th={th}
        />
      </div>

      {/* ── New conversation modal ── */}
      {showNewDialog && (() => {
        const q = userSearch.trim().toLowerCase();
        const filtered = q
          ? allUsers.filter((u) => {
              const name = userDisplayName(u.modelDisplayName, u.fullName, u.login, u.email, u.telegramUsername, u.role, u.id).toLowerCase();
              const email = (u.email ?? '').toLowerCase();
              const tg = (u.telegramUsername ?? '').toLowerCase();
              return name.includes(q) || email.includes(q) || tg.includes(q);
            })
          : allUsers;

        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center"
            onClick={() => { setShowNewDialog(false); setUserSearch(''); }}
          >
            <div
              className={`flex w-full flex-col rounded-t-2xl ${th('border border-white/[0.08] bg-[#141414]', 'mc-border mc-surface border')} shadow-2xl sm:w-[480px] sm:rounded-2xl`}
              style={{ maxHeight: 'min(560px, 85dvh)' }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className={`flex items-center justify-between ${th('border-b border-white/[0.06]', 'mc-border border-b')} px-5 py-4`}>
                <h3 className={`${th('font-display text-base font-semibold text-white', 'mc-text font-display text-base font-semibold')}`}>Новый диалог</h3>
                <button
                  onClick={() => { setShowNewDialog(false); setUserSearch(''); }}
                  className={`rounded-lg p-1.5 ${th('text-white/40 transition-colors hover:bg-white/[0.06] hover:text-white', 'mc-text-muted mc-hover-row hover:mc-text transition-colors')}`}
                >
                  <IconClose />
                </button>
              </div>

              {/* Search */}
              <div className="px-5 py-3">
                <div className="relative">
                  <svg className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${th('text-white/25', 'mc-text-faint')}`} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <input
                    autoFocus
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Поиск по имени или email…"
                    className={`w-full rounded-xl ${th('border border-white/[0.08]', 'mc-border border')} ${th('bg-white/[0.04] py-2.5 pl-9 pr-4 font-body text-sm text-white placeholder:text-white/25', 'mc-input py-2.5 pl-9 pr-4 font-body text-sm')} outline-none transition-colors focus:border-[#D4AF37]/30`}
                  />
                </div>
              </div>

              {/* User list */}
              <div className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
                {allUsers.length === 0 && (
                  <div className={`py-8 text-center font-body text-xs ${th('text-white/30', 'mc-text-faint')}`}>Нет других пользователей</div>
                )}
                {allUsers.length > 0 && filtered.length === 0 && (
                  <div className={`py-8 text-center font-body text-xs ${th('text-white/30', 'mc-text-faint')}`}>Ничего не найдено</div>
                )}
                {filtered.map((u) => {
                  const name = userDisplayName(u.modelDisplayName, u.fullName, u.login, u.email, u.telegramUsername, u.role, u.id);
                  return (
                    <button
                      key={u.id}
                      onClick={() => { startConversation(u.id); setUserSearch(''); }}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-white/[0.06]"
                    >
                      <Avatar name={name} photoUrl={u.avatarUrl} size={38} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`${th('truncate font-body text-sm font-medium text-white', 'mc-text truncate font-body text-sm font-medium')}`}>{name}</span>
                          <span className={`flex-shrink-0 ${th('rounded-md bg-white/[0.06]', 'mc-pill rounded-md')} px-1.5 py-0.5 font-body text-[10px] ${th('text-white/40', 'mc-text-muted')}`}>
                            {roleLabel(u.role)}
                          </span>
                        </div>
                        {u.email && (
                          <div className={`truncate font-body text-xs ${th('text-white/30', 'mc-text-faint')}`}>{u.email}</div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
};
