'use client';

import Script from 'next/script';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUpRight, Check, ChevronDown, LoaderCircle, MessageCircle, RefreshCw, Search, Send, X } from 'lucide-react';
import { supportAttempt, type SupportSendAttempt } from '@/lib/support-chat-api';
import { createSupportOperatorClient, mergeOperatorMessages, mergeOperatorThreads, OperatorError, reconcileOperatorAttempt,
  type OperatorSession, type SupportThread, type TranscriptPage } from '@/lib/support-operator-api';
import styles from './support-operator.module.css';
import { formatDateRu, formatTimeRu } from '@/lib/format-date';

interface TelegramWebApp {
  initData: string;
  ready?: () => void;
  expand?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  BackButton?: { show: () => void; hide: () => void; onClick: (handler: () => void) => void; offClick: (handler: () => void) => void };
}
const telegramApp = (): TelegramWebApp | undefined => (window as Window & { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
const api = createSupportOperatorClient();
type AuthPhase = 'loading' | 'ready' | 'outside' | 'denied' | 'expired' | 'error';
type CachedThread = TranscriptPage & { loaded: boolean };
const time = (value: string) => formatTimeRu(value, { hour: '2-digit', minute: '2-digit' });
const activityTime = (value: string) => formatDateRu(value, { day: '2-digit', month: '2-digit', year: 'numeric' }) === formatDateRu(new Date(), { day: '2-digit', month: '2-digit', year: 'numeric' }) ? time(value) : formatDateRu(value, { day: 'numeric', month: 'short' });
const day = (value: string) => formatDateRu(value, { day: 'numeric', month: 'long', year: 'numeric' });
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toLocaleUpperCase('ru-RU');
const failureText = (error: unknown) => error instanceof Error ? error.message : 'Не удалось загрузить диалоги. Попробуйте ещё раз.';

export default function SupportOperatorInbox() {
  const [authPhase, setAuthPhase] = useState<AuthPhase>('loading');
  const [session, setSession] = useState<OperatorSession | null>(null);
  const [authError, setAuthError] = useState('');
  const [sdkLoaded, setSdkLoaded] = useState(false);
  const [authRetry, setAuthRetry] = useState(0);
  const [active, setActive] = useState(true);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [listMore, setListMore] = useState(false);
  const [listError, setListError] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [current, setCurrent] = useState<CachedThread | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState('');
  const [olderLoading, setOlderLoading] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendState, setSendState] = useState<'idle' | 'sending' | 'uncertain' | 'checking'>('idle');
  const [sendError, setSendError] = useState('');
  const [hasNew, setHasNew] = useState(false);
  const shell = useRef<HTMLElement>(null);
  const listController = useRef<AbortController | null>(null);
  const threadController = useRef<AbortController | null>(null);
  const sending = useRef(new Set<string>());
  const authBusy = useRef(false);
  const selectedRef = useRef<string | null>(null);
  const searchRef = useRef('');
  const sessionRef = useRef<OperatorSession | null>(null);
  const caches = useRef(new Map<string, CachedThread>());
  const draftsRef = useRef<Record<string, string>>({});
  const pending = useRef(new Map<string, SupportSendAttempt>());
  const readIds = useRef(new Map<string, Set<string>>());
  const transcript = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const nearBottom = useRef(true);
  const olderAnchor = useRef<{ height: number; top: number } | null>(null);
  selectedRef.current = selected;
  searchRef.current = search;
  sessionRef.current = session;
  draftsRef.current = drafts;

  const handleFailure = useCallback((error: unknown) => {
    if (error instanceof OperatorError && [401, 403].includes(error.status)) {
      sessionRef.current = null; setSession(null); setAuthPhase(error.status === 401 ? 'expired' : 'denied'); setAuthError(error.message);
      listController.current?.abort(); threadController.current?.abort();
      return true;
    }
    return false;
  }, []);

  const threadFailure = useCallback((id: string, error: unknown) => {
    if (selectedRef.current !== id || handleFailure(error)) return;
    if (error instanceof OperatorError && error.status === 404) { caches.current.delete(id); setCurrent(null); }
    setThreadError(failureText(error));
  }, [handleFailure]);

  useEffect(() => {
    if (sdkLoaded || telegramApp()) return;
    const timer = setTimeout(() => { setAuthPhase('error'); setAuthError('Telegram не загрузился. Проверьте интернет и откройте приложение заново.'); }, 12_000);
    return () => clearTimeout(timer);
  }, [sdkLoaded]);

  useEffect(() => {
    const changed = () => setActive(document.visibilityState === 'visible');
    changed(); document.addEventListener('visibilitychange', changed);
    const resize = () => shell.current?.style.setProperty('--operator-height', `${window.visualViewport?.height ?? window.innerHeight}px`);
    resize(); window.visualViewport?.addEventListener('resize', resize); window.addEventListener('resize', resize);
    return () => { document.removeEventListener('visibilitychange', changed); window.visualViewport?.removeEventListener('resize', resize); window.removeEventListener('resize', resize); };
  }, [authPhase]);

  useEffect(() => {
    if (!sdkLoaded && !telegramApp()) return;
    const controller = new AbortController();
    const webapp = telegramApp();
    if (!webapp?.initData) { setAuthPhase('outside'); return; }
    if (authBusy.current) return;
    authBusy.current = true; setAuthPhase('loading'); setAuthError('');
    webapp.ready?.(); webapp.expand?.(); webapp.setHeaderColor?.('#151515'); webapp.setBackgroundColor?.('#101010');
    void api.auth(webapp.initData, controller.signal).then(value => {
      if (!controller.signal.aborted) { setSession(value); setAuthPhase('ready'); }
    }).catch(error => {
      if (!controller.signal.aborted && !handleFailure(error)) { setAuthError(failureText(error)); setAuthPhase('error'); }
    }).finally(() => { authBusy.current = false; });
    return () => { controller.abort(); authBusy.current = false; };
  }, [sdkLoaded, authRetry, handleFailure]);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(() => { sessionRef.current = null; setSession(null); setAuthPhase('expired'); }, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [session]);

  useEffect(() => { const timer = setTimeout(() => setSearch(query.trim()), 300); return () => clearTimeout(timer); }, [query]);

  const loadList = useCallback(async (reset = false, cursor?: string) => {
    const credential = sessionRef.current; if (!credential || document.visibilityState !== 'visible') return;
    listController.current?.abort(); const controller = new AbortController(); listController.current = controller;
    const q = searchRef.current;
    if (reset) setListLoading(true); else if (cursor) setListMore(true);
    try {
      const page = await api.threads(credential.accessToken, { q, cursor, signal: controller.signal });
      if (controller.signal.aborted || q !== searchRef.current) return;
      setThreads(values => reset ? page.items : mergeOperatorThreads(values, page.items));
      if (reset || cursor) setNextCursor(page.nextCursor);
      setListError('');
    } catch (error) { if (!controller.signal.aborted && !handleFailure(error)) setListError(failureText(error)); }
    finally { if (!controller.signal.aborted) { setListLoading(false); setListMore(false); } }
  }, [handleFailure]);

  useEffect(() => {
    if (!session || !active) return;
    setThreads([]); setNextCursor(null); void loadList(true);
    return () => listController.current?.abort();
  }, [session, search, active, loadList]);

  const applyPage = useCallback((id: string, page: TranscriptPage, older = false) => {
    const old = caches.current.get(id);
    const value: CachedThread = { ...page, messages: mergeOperatorMessages(old?.messages ?? [], page.messages), loaded: true,
      nextBefore: older || !old ? page.nextBefore : old.nextBefore };
    caches.current.set(id, value);
    const attempt = pending.current.get(id);
    if (reconcileOperatorAttempt(value.messages, attempt ?? null)) {
      pending.current.delete(id);
      setDrafts(previous => previous[id]?.trim() === attempt?.text ? { ...previous, [id]: '' } : previous);
      if (selectedRef.current === id) { setSendState('idle'); setSendError(''); }
    }
    if (selectedRef.current === id) {
      if (!nearBottom.current && page.messages.some(m => !old?.messages.some(item => item.id === m.id))) setHasNew(true);
      setCurrent(value);
    }
    setThreads(values => values.map(t => t.id === id ? page.thread : t));
    return value;
  }, []);

  const refreshThread = useCallback(async (id: string, signal?: AbortSignal, before?: string) => {
    const credential = sessionRef.current; if (!credential) return null;
    const page = await api.messages(credential.accessToken, id, { signal, before });
    if (signal?.aborted || selectedRef.current !== id) return null;
    return applyPage(id, page, Boolean(before));
  }, [applyPage]);

  const selectThread = useCallback((id: string | null) => {
    threadController.current?.abort(); selectedRef.current = id; setSelected(id); setCurrent(id ? caches.current.get(id) ?? null : null);
    setThreadError(''); setSendError(''); setHasNew(false); nearBottom.current = true; olderAnchor.current = null;
    setSendState(id && sending.current.has(id) ? 'sending' : id && pending.current.has(id) ? 'uncertain' : 'idle');
    if (id && pending.current.has(id)) setSendError('Предыдущая отправка пока не подтверждена. Проверьте историю перед повтором.');
  }, []);

  useEffect(() => {
    const button = telegramApp()?.BackButton;
    const goBack = () => selectThread(null);
    if (selected && authPhase === 'ready') { button?.show(); button?.onClick(goBack); }
    else button?.hide();
    return () => { button?.offClick(goBack); button?.hide(); };
  }, [selected, authPhase, selectThread]);

  useEffect(() => {
    if (!selected || !session || !active) return;
    const id = selected; const controller = new AbortController(); threadController.current = controller;
    setThreadLoading(!caches.current.has(id)); setThreadError('');
    void refreshThread(id, controller.signal).catch(error => { if (!controller.signal.aborted) threadFailure(id, error); })
      .finally(() => { if (!controller.signal.aborted) setThreadLoading(false); });
    requestAnimationFrame(() => backButton.current?.focus({ preventScroll: true }));
    return () => controller.abort();
  }, [selected, session, active, refreshThread, threadFailure]);

  useEffect(() => {
    if (!session || !active) return;
    let polling = false;
    const poll = async () => {
      if (polling || document.visibilityState !== 'visible') return;
      polling = true;
      const id = selectedRef.current; const signal = threadController.current?.signal;
      try {
        if (!listMore) await loadList();
        if (id && !signal?.aborted && !sending.current.has(id) && !olderLoading) await refreshThread(id, signal);
      } catch (error) { if (id && !signal?.aborted) threadFailure(id, error); }
      finally { polling = false; }
    };
    const timer = setInterval(() => void poll(), 8000);
    return () => clearInterval(timer);
  }, [session, active, listMore, olderLoading, loadList, refreshThread, threadFailure]);

  useEffect(() => {
    const element = transcript.current;
    if (!element || !current) return;
    if (olderAnchor.current) { element.scrollTop = olderAnchor.current.top + element.scrollHeight - olderAnchor.current.height; olderAnchor.current = null; }
    else if (nearBottom.current) { element.scrollTop = element.scrollHeight; setHasNew(false); }
  }, [current, threadLoading]);

  useEffect(() => {
    if (!selected || !session || !current || !active || document.visibilityState !== 'visible' || !transcript.current) return;
    const id = selected; const controller = new AbortController(); const observed = new Set<string>(); let timer: ReturnType<typeof setTimeout> | null = null;
    const confirmed = readIds.current.get(id) ?? new Set<string>(); readIds.current.set(id, confirmed);
    const mark = async () => {
      timer = null;
      if (selectedRef.current !== id || document.visibilityState !== 'visible' || controller.signal.aborted) return;
      const ids = [...observed].filter(value => !confirmed.has(value)).slice(0, 100);
      if (!ids.length) return;
      try {
        const count = await api.read(session.accessToken, id, ids, controller.signal);
        if (controller.signal.aborted || selectedRef.current !== id) return;
        for (const value of ids) confirmed.add(value);
        setThreads(values => values.map(t => t.id === id ? { ...t, unreadCount: count } : t));
      } catch (error) { if (!controller.signal.aborted) handleFailure(error); }
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const value = (entry.target as HTMLElement).dataset.visitorMessage;
        if (value) { if (entry.isIntersecting && entry.intersectionRect.height >= Math.min(24, entry.boundingClientRect.height)) observed.add(value); else observed.delete(value); }
      }
      if (!timer) timer = setTimeout(() => void mark(), 350);
    }, { root: transcript.current, threshold: [0, .1, .5, 1] });
    transcript.current.querySelectorAll('[data-visitor-message]').forEach(element => observer.observe(element));
    return () => { observer.disconnect(); controller.abort(); if (timer) clearTimeout(timer); };
  }, [selected, session, current, active, threadLoading, handleFailure]);

  const loadOlder = async () => {
    if (!selected || !current?.nextBefore || olderLoading) return;
    const id = selected; const element = transcript.current; const signal = threadController.current?.signal;
    setOlderLoading(true);
    if (element) olderAnchor.current = { height: element.scrollHeight, top: element.scrollTop };
    try { await refreshThread(id, signal, current.nextBefore); }
    catch (error) { olderAnchor.current = null; if (!signal?.aborted) threadFailure(id, error); }
    finally { setOlderLoading(false); }
  };

  const reconcile = async (id: string) => {
    const credential = sessionRef.current; const signal = threadController.current?.signal;
    if (!credential) return false;
    let value = await api.messages(credential.accessToken, id, { signal });
    if (signal?.aborted || selectedRef.current !== id) return false;
    applyPage(id, value);
    const seen = new Set<string>();
    // A lost response may have fallen outside the latest page. Walk history before any retry.
    while (value?.nextBefore && pending.current.has(id)) {
      if (selectedRef.current !== id || seen.has(value.nextBefore)) throw new OperatorError('Не удалось полностью проверить историю. Попробуйте ещё раз.');
      seen.add(value.nextBefore);
      value = await api.messages(credential.accessToken, id, { signal, before: value.nextBefore });
      if (signal?.aborted || selectedRef.current !== id) return false;
      applyPage(id, value, true);
    }
    return true;
  };

  const send = async (retry = false) => {
    const id = selectedRef.current; const credential = sessionRef.current;
    if (!id || !credential || sending.current.has(id)) return;
    let attempt: SupportSendAttempt;
    try { attempt = supportAttempt(draftsRef.current[id] ?? '', pending.current.get(id) ?? null, () => crypto.randomUUID()); }
    catch (error) { setSendError(failureText(error)); return; }
    sending.current.add(id); setSendState(retry ? 'checking' : 'sending'); setSendError('');
    try {
      if (retry && pending.current.has(id)) {
        if (!await reconcile(id)) throw new OperatorError('Не удалось проверить историю. Повторите проверку перед отправкой.');
        if (!pending.current.has(id)) return;
        if (selectedRef.current !== id) return;
      }
      pending.current.set(id, attempt); setSendState('sending'); nearBottom.current = true;
      const message = await api.send(credential.accessToken, id, attempt, threadController.current?.signal);
      const cached = caches.current.get(id);
      if (cached) applyPage(id, { ...cached, messages: [message], thread: { ...cached.thread, lastMessage: message, updatedAt: message.createdAt } });
      void loadList();
      requestAnimationFrame(() => { if (selectedRef.current === id) composer.current?.focus(); });
    } catch (error) {
      if (handleFailure(error)) return;
      const rejected = error instanceof OperatorError && [400, 404, 429].includes(error.status);
      if (error instanceof OperatorError && error.status === 404) threadFailure(id, error);
      if (rejected) pending.current.delete(id);
      else if (selectedRef.current === id && !threadController.current?.signal.aborted) {
        try { await reconcile(id); } catch { /* The same UUID stays pending until an explicit, reconciled retry. */ }
      }
      if (selectedRef.current === id && pending.current.has(id)) setSendError('Отправка пока не подтверждена. Проверьте историю или повторите то же сообщение.');
      else if (selectedRef.current === id && rejected) setSendError(failureText(error));
    } finally {
      sending.current.delete(id);
      if (selectedRef.current === id) setSendState(pending.current.has(id) ? 'uncertain' : 'idle');
    }
  };

  const checkSend = async () => {
    if (!selected) return;
    const id = selected; setSendState('checking');
    try { await reconcile(id); if (selectedRef.current === id && pending.current.has(id)) setSendError('Сообщение в истории не найдено. Можно повторить отправку с тем же номером.'); }
    catch (error) { if (selectedRef.current === id && !handleFailure(error)) setSendError(failureText(error)); }
    finally { if (selectedRef.current === id) setSendState(pending.current.has(id) ? 'uncertain' : 'idle'); }
  };
  const currentSummary = current?.thread ?? threads.find(t => t.id === selected);
  const draft = selected ? drafts[selected] ?? '' : '';
  const pendingSend = selected ? pending.current.has(selected) : false;

  return <main className={`${styles.shell} ym-hide-content`} ref={shell}>
    <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" onReady={() => setSdkLoaded(true)} onError={() => { setAuthPhase('error'); setAuthError('Не удалось загрузить Telegram. Проверьте интернет и откройте приложение заново.'); }} />
    {authPhase !== 'ready' ? <div className={styles.authSurface}>
      <div className={styles.authMark}><MessageCircle size={28} strokeWidth={1.6} aria-hidden="true" /></div>
      <h1>Диалоги MyMuse</h1>
      {authPhase === 'loading' ? <><div className={styles.authSkeleton} aria-hidden="true" /><p role="status">Проверяем доступ оператора…</p></> : <>
        <h2>{authPhase === 'outside' ? 'Откройте диалоги в Telegram' : authPhase === 'denied' ? 'Доступ только для оператора' : authPhase === 'expired' ? 'Сессия закончилась' : 'Не удалось подключиться'}</h2>
        <p>{authPhase === 'outside' ? 'Отвечать на обращения посетителей можно в разделе «Поддержка» панели управления на сайте.' : authError || 'Сессия оператора завершена. Откройте раздел «Поддержка» в панели управления. Черновики сохранятся, пока открыта эта страница.'}</p>
        <a className={styles.primaryButton} href="/dashboard/support">Перейти в поддержку<ArrowUpRight size={17} aria-hidden="true" /></a>
        {authPhase !== 'outside' ? <button className={styles.textButton} type="button" onClick={() => { if (!telegramApp()) window.location.reload(); else setAuthRetry(value => value + 1); }}><RefreshCw size={16} aria-hidden="true" />{authPhase === 'error' ? 'Повторить подключение' : 'Проверить доступ снова'}</button> : null}
      </>}
    </div> : <div className={`${styles.workspace} ${selected ? styles.threadSelected : ''}`}>
      <aside className={styles.sidebar} aria-label="Диалоги гостей">
        <header className={styles.sidebarHeader}><div><h1>Диалоги MyMuse</h1><p>{session?.operator.displayName || 'Оператор'}</p></div><button className={styles.iconButton} type="button" aria-label="Обновить список диалогов" disabled={listLoading || listMore} onClick={() => void loadList()}><RefreshCw size={19} aria-hidden="true" /></button></header>
        <div className={styles.search}><Search size={18} aria-hidden="true" /><label className={styles.srOnly} htmlFor="support-operator-search">Найти гостя по имени</label><input className="ym-disable-keys" id="support-operator-search" value={query} maxLength={80} onChange={event => setQuery(event.target.value)} placeholder="Поиск по имени" autoComplete="off" />{query ? <button type="button" className={styles.clearSearch} aria-label="Очистить поиск" onClick={() => setQuery('')}><X size={16} aria-hidden="true" /></button> : null}</div>
        {listError ? <div className={styles.listError} role="status"><p>{listError}</p><button className={styles.textButton} type="button" onClick={() => void loadList(!threads.length)}>Повторить</button></div> : null}
        <nav className={styles.threadList} aria-label="Выбрать диалог" aria-busy={listLoading}>
          {listLoading ? <div className={styles.listSkeleton} role="status"><span className={styles.srOnly}>Загружаем диалоги…</span>{[0, 1, 2, 3, 4].map(value => <div key={value}><i /><span /></div>)}</div> : !threads.length ? <div className={styles.listEmpty}><MessageCircle size={26} strokeWidth={1.5} aria-hidden="true" /><h2>{search ? 'Гость не найден' : 'Пока нет диалогов'}</h2><p>{search ? 'Попробуйте другое имя или очистите поиск.' : 'Здесь появятся обращения из чата на сайте.'}</p>{search ? <button className={styles.textButton} type="button" onClick={() => setQuery('')}>Очистить поиск</button> : null}</div> : threads.map(item => <button key={item.id} type="button" className={`${styles.threadRow} ${selected === item.id ? styles.selected : ''}`} onClick={() => selectThread(item.id)} aria-current={selected === item.id ? 'true' : undefined}>
            <span className={styles.avatar} aria-hidden="true">{initials(item.displayName)}</span><span className={styles.threadCopy}><span className={styles.threadTop}><strong>{item.displayName}</strong><time dateTime={item.updatedAt}>{activityTime(item.updatedAt)}</time></span><span className={styles.threadBottom}><span>{item.lastMessage?.sender === 'operator' ? 'Вы: ' : ''}{item.lastMessage?.text || 'Новый диалог'}</span>{item.unreadCount ? <span className={styles.unread} aria-label={`Непрочитанных: ${item.unreadCount}`}>{item.unreadCount > 99 ? '99+' : item.unreadCount}</span> : null}</span></span>
          </button>)}
          {!listLoading && nextCursor ? <button className={styles.loadMore} type="button" disabled={listMore} onClick={() => void loadList(false, nextCursor)}>{listMore ? 'Загружаем…' : 'Загрузить ещё'}<ChevronDown size={16} aria-hidden="true" /></button> : null}
        </nav>
        <footer className={styles.sidebarFooter}>Обращения из чата на сайте</footer>
      </aside>
      <section className={styles.conversation} aria-label={currentSummary ? `Диалог с ${currentSummary.displayName}` : 'Выбранный диалог'}>
        {!selected ? <div className={styles.noSelection}><MessageCircle size={36} strokeWidth={1.25} aria-hidden="true" /><h2>Выберите диалог</h2><p>Обращения гостей и ваши ответы будут здесь.</p></div> : <>
          <header className={styles.conversationHeader}><button ref={backButton} className={`${styles.iconButton} ${styles.mobileBack}`} type="button" onClick={() => selectThread(null)} aria-label="Назад к диалогам"><ArrowLeft size={22} aria-hidden="true" /></button><span className={`${styles.avatar} ${styles.headerAvatar}`} aria-hidden="true">{initials(currentSummary?.displayName || 'Гость')}</span><div className={styles.conversationTitle}><h2>{currentSummary?.displayName || 'Диалог'}</h2><p>Чат на сайте MyMuse</p></div></header>
          {threadLoading ? <div className={styles.messageSkeleton} role="status"><span className={styles.srOnly}>Загружаем переписку…</span><i /><i /><i /></div> : <div className={styles.transcript} ref={transcript} role="log" aria-label="Переписка" aria-live="polite" aria-relevant="additions text" onScroll={() => { const element = transcript.current; if (element) { nearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 70; if (nearBottom.current) setHasNew(false); } }}>
            {current?.nextBefore ? <button className={styles.olderButton} type="button" disabled={olderLoading} onClick={() => void loadOlder()}>{olderLoading ? 'Загружаем…' : 'Предыдущие сообщения'}</button> : null}
            {!current?.messages.length && !threadError ? <div className={styles.threadEmpty}><h3>Здесь пока нет сообщений</h3><p>Гость открыл чат. Когда он напишет, сообщение появится здесь.</p></div> : current?.messages.map((message, index) => <div key={message.id}>
              {index === 0 || day(message.createdAt) !== day(current.messages[index - 1].createdAt) ? <p className={styles.day}>{day(message.createdAt)}</p> : null}
              <article data-visitor-message={message.sender === 'visitor' ? message.id : undefined} className={`${styles.message} ${message.sender === 'operator' ? styles.outgoing : styles.incoming}`}><p>{message.text}</p><div className={styles.messageMeta}><time dateTime={message.createdAt}>{time(message.createdAt)}</time>{message.sender === 'operator' ? <Check size={13} aria-label="Сохранено в чате" /> : null}</div></article>
            </div>)}
          </div>}
          {hasNew ? <button className={styles.newMessage} type="button" onClick={() => { if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight; nearBottom.current = true; setHasNew(false); }}><ArrowDown size={16} aria-hidden="true" />Новые сообщения</button> : null}
          {threadError ? <div className={styles.error} role="status"><p>{threadError}</p><div className={styles.retryActions}><button className={styles.textButton} type="button" onClick={() => { if (selected) { const id = selected; setThreadError(''); void refreshThread(id, threadController.current?.signal).catch(error => threadFailure(id, error)); } }}>Повторить загрузку</button><button className={styles.textButton} type="button" onClick={() => selectThread(null)}>К списку диалогов</button></div></div> : null}
          {sendError ? <div className={styles.error} role="status"><p>{sendError}</p>{pendingSend ? <div className={styles.retryActions}><button className={styles.textButton} type="button" disabled={sendState === 'checking' || sendState === 'sending'} onClick={() => void checkSend()}>Проверить отправку</button><button className={styles.textButton} type="button" disabled={sendState === 'checking' || sendState === 'sending'} onClick={() => void send(true)}>Повторить отправку</button></div> : null}</div> : null}
          <form className={styles.composer} onSubmit={event => { event.preventDefault(); void send(pendingSend); }}><label className={styles.srOnly} htmlFor="support-operator-message">Ответ гостю</label><textarea className="ym-disable-keys" ref={composer} id="support-operator-message" value={draft} rows={2} maxLength={2000} placeholder="Напишите ответ…" readOnly={sendState !== 'idle'} disabled={!current || Boolean(threadError && !current)} onChange={event => { if (selected) setDrafts(values => ({ ...values, [selected]: event.target.value })); }} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(pendingSend); } }} /><button className={styles.sendButton} type="submit" disabled={!draft.trim() || !current || ['sending', 'checking'].includes(sendState)} aria-label={sendState === 'sending' ? 'Отправляем ответ' : 'Отправить ответ'}>{['sending', 'checking'].includes(sendState) ? <LoaderCircle size={20} className={styles.spin} aria-hidden="true" /> : <Send size={20} aria-hidden="true" />}</button><p className={styles.composerHint}>Ответ появится у гостя в чате на сайте.<span>Enter — отправить · Shift + Enter — новая строка</span></p></form>
        </>}
      </section>
    </div>}
  </main>;
}
