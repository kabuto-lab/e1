'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, RefreshCw, Search, Send } from 'lucide-react';
import { supportAttempt } from '@/lib/support-chat-api';
import { supportStaffApi, type StaffSupportThread } from '@/lib/support-staff-api';
import type { SupportMessage } from '@/lib/support-chat-api';
import { formatDateTimeRu } from '@/lib/format-date';

export function DashboardSupportInbox() {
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
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;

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
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: 'end' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось открыть диалог');
    } finally {
      setLoadingThread(false);
    }
  }, [markRead]);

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
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось отправить ответ');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="grid h-[calc(100dvh-150px)] min-h-[480px] grid-cols-1 overflow-hidden rounded-2xl border border-white/[0.06] bg-[#141414]/80 md:grid-cols-[300px_minmax(0,1fr)]">
      <aside className={`flex min-h-0 flex-col border-r border-white/[0.06] ${selectedId ? 'hidden md:flex' : 'flex'}`}>
        <div className="space-y-2 border-b border-white/[0.06] p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Поиск по имени гостя"
              className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] py-2 pl-9 pr-3 font-body text-sm text-white placeholder:text-white/25 focus:border-[#d4af37]/40 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadThreads(false)}
            className="inline-flex items-center gap-1.5 font-body text-xs text-white/40 transition-colors hover:text-[#d4af37]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Обновить
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {loadingList ? (
            <div className="flex items-center justify-center gap-2 p-6 font-body text-sm text-white/40">
              <Loader2 className="h-4 w-4 animate-spin" /> Загружаем…
            </div>
          ) : threads.length === 0 ? (
            <p className="p-6 text-center font-body text-sm text-white/35">Обращений пока нет</p>
          ) : (
            threads.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => void openThread(t.id)}
                className={`block w-full border-b border-white/[0.04] px-4 py-3 text-left transition-colors ${
                  selectedId === t.id ? 'bg-[#d4af37]/10' : 'hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-body text-sm font-medium text-white">{t.displayName}</span>
                  {t.unreadCount > 0 ? (
                    <span className="flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-[#d4af37] px-1 text-[10px] font-bold text-black">
                      {t.unreadCount}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 truncate font-body text-xs text-white/40">
                  {t.lastMessage ? `${t.lastMessage.sender === 'operator' ? 'Вы: ' : ''}${t.lastMessage.text}` : 'Нет сообщений'}
                </p>
              </button>
            ))
          )}
          {nextCursor && !loadingList ? (
            <button
              type="button"
              onClick={() => void loadThreads(true, nextCursor)}
              className="w-full px-4 py-3 text-center font-body text-xs text-[#d4af37] hover:bg-white/[0.03]"
            >
              Показать ещё
            </button>
          ) : null}
        </div>
      </aside>

      <section className={`min-h-0 flex-col ${selectedId ? 'flex' : 'hidden md:flex'}`}>
        {!selectedId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-white/30">
            <MessageSquare className="h-10 w-10" strokeWidth={1.5} />
            <p className="font-body text-sm">Выберите диалог слева, чтобы ответить</p>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 md:p-5">
              {loadingThread ? (
                <div className="flex items-center justify-center gap-2 py-8 font-body text-sm text-white/40">
                  <Loader2 className="h-4 w-4 animate-spin" /> Загружаем переписку…
                </div>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className={`flex ${m.sender === 'operator' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                      m.sender === 'operator' ? 'bg-[#d4af37]/15 text-white' : 'bg-white/[0.05] text-white/90'
                    }`}>
                      <p className="whitespace-pre-wrap break-words font-body text-sm leading-relaxed">{m.text}</p>
                      <p className="mt-1 text-right font-body text-[10px] text-white/30">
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
              className="flex items-end gap-2 border-t border-white/[0.06] p-3"
              onSubmit={(e) => { e.preventDefault(); void send(); }}
            >
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder="Ответ посетителю…"
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
                className="min-h-[44px] flex-1 resize-none rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 font-body text-sm text-white placeholder:text-white/25 focus:border-[#d4af37]/40 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#d4af37] text-black transition-colors hover:bg-[#c49a2b] disabled:opacity-40"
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
