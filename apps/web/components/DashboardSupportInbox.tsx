'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, RefreshCw, Search, Send } from 'lucide-react';
import { supportAttempt } from '@/lib/support-chat-api';
import { supportStaffApi, type StaffSupportThread } from '@/lib/support-staff-api';
import type { SupportMessage } from '@/lib/support-chat-api';
import { formatDateTimeRu } from '@/lib/format-date';

export function DashboardSupportInbox({
  light = false,
  hideSidebar = false,
  controlledThreadId,
  onThreadsChange,
  onActiveThreadChange,
}: {
  light?: boolean;
  hideSidebar?: boolean;
  controlledThreadId?: string | null;
  onThreadsChange?: (threads: StaffSupportThread[]) => void;
  onActiveThreadChange?: (thread: StaffSupportThread | null) => void;
} = {}) {
  const th = (dark: string, lightCls: string) => (light ? lightCls : dark);
  const [threads, setThreads] = useState<StaffSupportThread[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef<ReturnType<typeof supportAttempt> | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;

  const scrollMessagesToEnd = useCallback((smooth = false) => {
    requestAnimationFrame(() => {
      const el = messagesScrollRef.current;
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    });
  }, []);

  useEffect(() => {
    onThreadsChange?.(threads);
  }, [threads, onThreadsChange]);

  useEffect(() => {
    onActiveThreadChange?.(threads.find((t) => t.id === selectedId) ?? null);
  }, [threads, selectedId, onActiveThreadChange]);

  const loadThreads = useCallback(async (append = false, cursor?: string | null) => {
    try {
      const page = await supportStaffApi.threads(30, append ? cursor ?? null : null, query);
      setThreads((prev) => append ? [...prev, ...page.items.filter((t) => !prev.some((p) => p.id === t.id))] : page.items);
      setNextCursor(page.nextCursor);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось загрузить диалоги');
    } finally {
      setLoadingList(false);
    }
  }, [query]);

  useEffect(() => {
    setLoadingList(true);
    const timer = setTimeout(() => void loadThreads(false), 250);
    return () => clearTimeout(timer);
  }, [loadThreads]);

  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void loadThreads(false); }, 12000);
    return () => clearInterval(timer);
  }, [loadThreads]);

  const markRead = useCallback(async (threadId: string, list: SupportMessage[]) => {
    const ids = list.filter((m) => m.sender === 'visitor').map((m) => m.id);
    if (!ids.length) return;
    try {
      await supportStaffApi.markRead(threadId, ids);
      setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, unreadCount: 0 } : t)));
    } catch { /* ignore */ }
  }, []);

  const openThread = useCallback(async (threadId: string) => {
    setSelectedId(threadId);
    setLoadingThread(true);
    setError(null);
    try {
      const page = await supportStaffApi.history(threadId);
      if (selectedRef.current !== threadId) return;
      setMessages(page.messages);
      await markRead(threadId, page.messages);
      scrollMessagesToEnd();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось открыть диалог');
    } finally {
      setLoadingThread(false);
    }
  }, [markRead, scrollMessagesToEnd]);

  useEffect(() => {
    if (!selectedId) return;
    const timer = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const page = await supportStaffApi.history(selectedId);
        if (selectedRef.current !== selectedId) return;
        setMessages((prev) => {
          const merged = [...prev, ...page.messages.filter((m) => !prev.some((p) => p.id === m.id))];
          void markRead(selectedId, page.messages);
          return merged;
        });
      } catch { /* ignore */ }
    }, 6000);
    return () => clearInterval(timer);
  }, [selectedId, markRead]);

  const lastControlledRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (controlledThreadId === undefined || controlledThreadId === lastControlledRef.current) return;
    lastControlledRef.current = controlledThreadId;
    if (controlledThreadId && controlledThreadId !== selectedId) {
      void openThread(controlledThreadId);
    } else if (!controlledThreadId && selectedId) {
      setSelectedId(null);
      setMessages([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlledThreadId]);

  const send = async () => {
    if (!selectedId || sending) return;
    let attempt;
    try {
      attempt = supportAttempt(draft, pendingRef.current, () => crypto.randomUUID());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Проверьте сообщение');
      return;
    }
    pendingRef.current = attempt;
    setSending(true);
    setError(null);
    try {
      const { message } = await supportStaffApi.send(selectedId, attempt);
      pendingRef.current = null;
      setMessages((prev) => prev.some((m) => m.id === message.id) ? prev : [...prev, message]);
      setDraft('');
      setThreads((prev) => prev.map((t) => (t.id === selectedId ? { ...t, lastMessage: message, updatedAt: message.createdAt } : t)));
      scrollMessagesToEnd(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отправить ответ');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className={`grid overflow-hidden rounded-2xl ${hideSidebar ? 'h-full min-h-0 grid-cols-1' : 'h-[calc(100dvh-150px)] min-h-[480px] grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)]'} ${th('border border-white/[0.06] bg-[#141414]/80', 'border border-[rgba(28,22,14,0.1)] bg-white')}`}>
      {!hideSidebar ? (
      <aside className={`min-h-0 flex-col ${th('border-r border-white/[0.06]', 'border-r border-[rgba(28,22,14,0.08)]')} ${selectedId ? 'hidden md:flex' : 'flex'}`}>
        <div className={`space-y-2 border-b p-3 ${th('border-white/[0.06]', 'border-[rgba(28,22,14,0.08)]')}`}>
          <div className="relative">
            <Search className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${th('text-white/30', 'text-[#a8a29e]')}`} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по имени гостя"
              className={`w-full rounded-lg border py-2 pl-9 pr-3 font-body text-sm focus:border-[#b8941f]/50 focus:outline-none ${th('border-white/[0.08] bg-white/[0.03] text-white placeholder:text-white/25', 'border-[rgba(28,22,14,0.14)] bg-[#faf8f4] text-[#1b1712] placeholder:text-[#a8a29e] focus:bg-white')}`}
            />
          </div>
          <button
            type="button"
            onClick={() => void loadThreads(false)}
            className={`inline-flex items-center gap-1.5 font-body text-xs transition-colors ${th('text-white/40 hover:text-[#d4af37]', 'text-[#78716c] hover:text-[#8a6808]')}`}
          >
            <RefreshCw className="h-3.5 w-3.5" /> Обновить
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loadingList ? (
            <div className={`flex items-center justify-center gap-2 p-6 font-body text-sm ${th('text-white/40', 'text-[#78716c]')}`}>
              <Loader2 className="h-4 w-4 animate-spin" /> Загружаем…
            </div>
          ) : threads.length === 0 ? (
            <p className={`p-6 text-center font-body text-sm ${th('text-white/35', 'text-[#a8a29e]')}`}>Обращений пока нет</p>
          ) : (
            threads.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void openThread(t.id)}
                className={`block w-full border-b px-4 py-3 text-left transition-colors ${th('border-white/[0.04]', 'border-[rgba(28,22,14,0.06)]')} ${
                  selectedId === t.id ? 'bg-[#d4af37]/10' : th('hover:bg-white/[0.03]', 'hover:bg-[#faf8f4]')
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`truncate font-body text-sm font-medium ${th('text-white', 'text-[#1b1712]')}`}>{t.displayName}</span>
                  {t.unreadCount > 0 ? (
                    <span className="flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-[#d4af37] px-1 text-[10px] font-bold text-black">
                      {t.unreadCount}
                    </span>
                  ) : null}
                </div>
                <p className={`mt-1 truncate font-body text-xs ${th('text-white/40', 'text-[#78716c]')}`}>
                  {t.lastMessage ? `${t.lastMessage.sender === 'operator' ? 'Вы: ' : ''}${t.lastMessage.text}` : 'Нет сообщений'}
                </p>
              </button>
            ))
          )}
          {nextCursor && !loadingList ? (
            <button
              type="button"
              onClick={() => void loadThreads(true, nextCursor)}
              className={`w-full px-4 py-3 text-center font-body text-xs ${th('text-[#d4af37] hover:bg-white/[0.03]', 'text-[#8a6808] hover:bg-[#faf8f4]')}`}
            >
              Показать ещё
            </button>
          ) : null}
        </div>
      </aside>
      ) : null}

      <section className={`min-h-0 flex-col ${selectedId || hideSidebar ? 'flex' : 'hidden md:flex'}`}>
        {!selectedId ? (
          <div className={`flex flex-1 flex-col items-center justify-center gap-3 ${th('text-white/30', 'text-[#a8a29e]')}`}>
            <MessageSquare className="h-10 w-10" strokeWidth={1.5} />
            <p className="font-body text-sm">Выберите диалог слева, чтобы ответить</p>
          </div>
        ) : (
          <>
            {hideSidebar ? (
              <div className={`flex items-center justify-between gap-3 border-b px-4 py-3 ${th('border-white/[0.06]', 'border-[rgba(28,22,14,0.08)]')}`}>
                <div className="min-w-0">
                  <div className={`truncate font-body text-sm font-semibold ${th('text-white', 'text-[#1b1712]')}`}>{threads.find((t) => t.id === selectedId)?.displayName ?? 'Гость сайта'}</div>
                  <div className={`font-body text-xs ${th('text-white/40', 'text-[#78716c]')}`}>Обращение из чата поддержки на сайте</div>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 font-body text-[10px] font-medium ${th('bg-white/[0.06] text-white/50', 'bg-[#f6f2eb] text-[#57534e]')}`}>Гость</span>
              </div>
            ) : null}
            <div ref={messagesScrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 md:p-5">
              {loadingThread ? (
                <div className={`flex items-center justify-center gap-2 py-8 font-body text-sm ${th('text-white/40', 'text-[#78716c]')}`}>
                  <Loader2 className="h-4 w-4 animate-spin" /> Загружаем переписку…
                </div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className={`flex ${m.sender === 'operator' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                      m.sender === 'operator'
                        ? th('bg-[#d4af37]/15 text-white', 'bg-[#d4af37]/20 text-[#1b1712]')
                        : th('bg-white/[0.05] text-white/90', 'bg-[#f6f2eb] text-[#1b1712]')
                    }`}>
                      <p className="whitespace-pre-wrap break-words font-body text-sm leading-relaxed">{m.text}</p>
                      <p className={`mt-1 text-right font-body text-[10px] ${th('text-white/30', 'text-[#78716c]')}`}>
                        {formatDateTimeRu(m.createdAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>
                ))
              )}
              <div ref={bottomRef} />
            </div>

            {error ? <p className="mx-4 mb-2 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 font-body text-xs text-red-300">{error}</p> : null}

            <form
              className={`flex items-end gap-2 border-t p-3 ${th('border-white/[0.06]', 'border-[rgba(28,22,14,0.08)]')}`}
              onSubmit={(e) => { e.preventDefault(); void send(); }}
            >
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder="Ответ посетителю…"
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
                className={`min-h-[44px] flex-1 resize-none rounded-xl border px-3.5 py-2.5 font-body text-sm focus:border-[#b8941f]/50 focus:outline-none ${th('border-white/[0.08] bg-white/[0.03] text-white placeholder:text-white/25', 'border-[rgba(28,22,14,0.14)] bg-[#faf8f4] text-[#1b1712] placeholder:text-[#a8a29e] focus:bg-white')}`}
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#d4af37] text-[#1b1712] transition-colors hover:bg-[#e0c25a] disabled:opacity-40"
                aria-label="Отправить ответ"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
