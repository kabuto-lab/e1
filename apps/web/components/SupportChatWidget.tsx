'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ArrowDown, ArrowLeft, ArrowUpRight, ChevronRight, LoaderCircle, MessageCircle, RotateCw, Send, UserRound, X } from 'lucide-react';
import { ymGoal } from '@/lib/metrika';
import { createSupportChatClient, isPublicSupportRoute, serializeSupportSession, SUPPORT_CHAT_TELEGRAM, SupportChatError, supportAttempt,
  type SupportConversation, type SupportMessage, type SupportSendAttempt } from '@/lib/support-chat-api';
import styles from './support-chat.module.css';

const api = createSupportChatClient();
// Let one bounded bootstrap finish even if the panel closes, so its HttpOnly
// cookie cannot race another bootstrap on an immediate reopen or StrictMode pass.
const openSession = serializeSupportSession(() => api.session());
type Phase = 'loading' | 'ready' | 'fallback' | 'error';
const dateLabel = (value: string) => new Date(value).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const errorText = (error: unknown) => error instanceof SupportChatError ? error.message : 'Не удалось подключить чат. Попробуйте ещё раз или напишите в Telegram.';

export default function SupportChatWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<'picker' | 'chat'>('picker');
  const [visitorName, setVisitorName] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [naming, setNaming] = useState(false);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState('');
  const [phase, setPhase] = useState<Phase>('loading');
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [hasNew, setHasNew] = useState(false);
  const [reconnect, setReconnect] = useState(0);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const lifecycle = useRef<AbortController | null>(null);
  const pending = useRef<SupportSendAttempt | null>(null);
  const busy = useRef(false);
  const loadingMessages = useRef(false);
  const nearBottom = useRef(true);
  const goalMessages = useRef(new Set<string>());
  const messagesRef = useRef<SupportMessage[]>([]);
  const visible = isPublicSupportRoute(pathname);

  const acknowledge = useCallback((message: SupportMessage) => {
    const attempt = pending.current;
    if (!attempt || message.sender !== 'visitor' || message.clientMessageId !== attempt.clientMessageId) return;
    if (!goalMessages.current.has(attempt.clientMessageId)) {
      goalMessages.current.add(attempt.clientMessageId);
      ymGoal('support_message_sent', { channel: 'website' });
    }
    pending.current = null;
    setUncertain(false);
    setError('');
    setDraft(current => current.trim() === attempt.text ? '' : current);
  }, []);

  const applyConversation = useCallback((value: SupportConversation) => {
    setVisitorName(value.visitorName ?? null);
    const acknowledged = value.messages.find(message => message.clientMessageId === pending.current?.clientMessageId && message.sender === 'visitor');
    if (acknowledged) acknowledge(acknowledged);
    if (!nearBottom.current && value.messages.some(message => !messagesRef.current.some(old => old.id === message.id))) setHasNew(true);
    messagesRef.current = value.messages;
    setMessages(value.messages);
    if (!value.available) setPhase('fallback');
  }, [acknowledge]);

  const close = useCallback(() => {
    generation.current += 1;
    lifecycle.current?.abort();
    loadingMessages.current = false;
    busy.current = false;
    setSending(false);
    setChecking(false);
    setNameSaving(false);
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus());
  }, []);

  useEffect(() => {
    if (!open || !visible || channel !== 'chat') return;
    const version = ++generation.current;
    const controller = new AbortController();
    lifecycle.current = controller;
    setPhase('loading'); setError(''); nearBottom.current = true;
    requestAnimationFrame(() => closeButton.current?.focus());
    void (async () => {
      try {
        const status = await api.status(controller.signal);
        if (version !== generation.current) return;
        if (!status.available) { setPhase('fallback'); return; }
        const value = await openSession();
        if (version !== generation.current) return;
        applyConversation(value);
        setName(value.visitorName ?? '');
        setNaming(!value.visitorName && !value.messages.length);
        setUncertain(Boolean(pending.current));
        if (pending.current) setError('Предыдущая отправка пока не подтверждена. Проверьте чат или повторите то же сообщение.');
        setPhase(value.available ? 'ready' : 'fallback');
      } catch (failure) {
        if (controller.signal.aborted || version !== generation.current) return;
        setError(errorText(failure)); setPhase('error');
      }
    })();
    return () => { controller.abort(); if (generation.current === version) generation.current += 1; };
  }, [open, visible, channel, reconnect, applyConversation]);

  useEffect(() => {
    if (open && channel === 'picker') requestAnimationFrame(() => closeButton.current?.focus());
  }, [open, channel]);

  const refresh = useCallback(async () => {
    if (loadingMessages.current || lifecycle.current?.signal.aborted) return false;
    loadingMessages.current = true;
    const version = generation.current;
    try {
      const value = await api.messages(lifecycle.current?.signal);
      if (version !== generation.current) return false;
      applyConversation(value);
      if (!pending.current) setError('');
      return true;
    } catch (failure) {
      if (version === generation.current && !lifecycle.current?.signal.aborted) {
        setError(errorText(failure));
        if (failure instanceof SupportChatError && failure.status === 401) setPhase('error');
      }
      return false;
    } finally { if (version === generation.current) loadingMessages.current = false; }
  }, [applyConversation]);

  useEffect(() => {
    if (!open || channel !== 'chat' || phase !== 'ready' || !visible) return;
    const poll = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = setInterval(poll, 7000);
    document.addEventListener('visibilitychange', poll);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', poll); };
  }, [open, channel, phase, visible, refresh]);

  useEffect(() => {
    if (open && nearBottom.current) requestAnimationFrame(() => {
      const element = transcript.current;
      if (element) element.scrollTop = element.scrollHeight;
      setHasNew(false);
    });
  }, [messages, open]);

  useEffect(() => {
    if (!visible && open) close();
  }, [visible, open, close]);

  const send = async () => {
    if (busy.current || phase !== 'ready' || !draft.trim()) return;
    const version = generation.current;
    let attempt: SupportSendAttempt;
    try { attempt = supportAttempt(draft, pending.current, () => crypto.randomUUID()); }
    catch (failure) { setError(errorText(failure)); return; }
    const retry = Boolean(pending.current);
    pending.current = attempt;
    busy.current = true; setSending(true); setError(''); setUncertain(false);
    nearBottom.current = true;
    try {
      if (retry) {
        if (!await refresh()) { setUncertain(true); setError('Не удалось проверить историю. Повторите проверку перед отправкой.'); return; }
        if (!pending.current || version !== generation.current) return;
      }
      const value = await api.send(attempt, lifecycle.current?.signal);
      if (version !== generation.current) return;
      messagesRef.current = [...messagesRef.current.filter(message => message.id !== value.message.id), value.message];
      setMessages(messagesRef.current);
      acknowledge(value.message);
      if (!value.available) setPhase('fallback');
    } catch (failure) {
      if (version !== generation.current || lifecycle.current?.signal.aborted) return;
      const confirmed = await refresh();
      if (version !== generation.current || !pending.current) return;
      const rejected = failure instanceof SupportChatError && [400, 401, 403, 429].includes(failure.status);
      if (rejected) {
        pending.current = null; setUncertain(false);
        if (failure.status === 401) setPhase('error');
      } else setUncertain(true);
      setError(!rejected && confirmed ? 'Отправка пока не подтверждена. Проверьте чат или повторите отправку этого сообщения.' : errorText(failure));
    } finally {
      if (version === generation.current) { busy.current = false; setSending(false); }
    }
  };

  const checkPending = async () => { const version = generation.current; setChecking(true); await refresh(); if (version === generation.current) setChecking(false); };
  const saveName = async () => {
    if (nameSaving) return;
    const version = generation.current; setNameSaving(true); setNameError('');
    try { const value = await api.setName(name, lifecycle.current?.signal); if (version !== generation.current) return; applyConversation(value); setNaming(false); requestAnimationFrame(() => input.current?.focus()); }
    catch (failure) { if (version === generation.current && !lifecycle.current?.signal.aborted) setNameError(errorText(failure)); }
    finally { if (version === generation.current) setNameSaving(false); }
  };
  const telegram = () => ymGoal('support_telegram_click', { location: 'support_widget' });
  if (!visible) return null;

  return (
    <div className={`${styles.widget} ym-hide-content`}>
      {open && (
        <section ref={panel} id="mymuse-support-chat" className={styles.panel} role="dialog" aria-modal="false" aria-labelledby="mymuse-support-title"
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); close(); } }}>
          <header className={styles.header}>
            {channel === 'chat' ? <button type="button" className={styles.backButton} aria-label="Выбрать способ связи" onClick={() => { generation.current += 1; lifecycle.current?.abort(); busy.current = false; loadingMessages.current = false; setSending(false); setChecking(false); setNameSaving(false); setChannel('picker'); }}><ArrowLeft size={20} aria-hidden="true" /></button> : null}
            <div className={styles.heading}>{channel === 'picker' ? <MessageCircle size={22} strokeWidth={1.7} aria-hidden="true" /> : null}<div><h2 id="mymuse-support-title">Поддержка My Muse</h2><p>{channel === 'picker' ? 'Выберите удобный способ связи' : 'Ответ появится в этом чате'}</p></div></div>
            <button ref={closeButton} type="button" className={styles.iconButton} onClick={close} aria-label="Закрыть чат"><X size={21} aria-hidden="true" /></button>
          </header>

          {channel === 'picker' ? <div className={styles.contactPicker}>
            <h3>Как вам удобнее?</h3><p>Напишите в Telegram или останьтесь на сайте. Поможем с вопросами о My Muse.</p>
            <a className={styles.contactOption} href={SUPPORT_CHAT_TELEGRAM} target="_blank" rel="noopener noreferrer" onClick={telegram}><span className={styles.contactIcon}><Send size={21} strokeWidth={1.6} aria-hidden="true" /></span><span><strong>В Telegram</strong><small>@love_manager_msk</small></span><ArrowUpRight size={19} aria-hidden="true" /></a>
            <button type="button" className={styles.contactOption} onClick={() => { setChannel('chat'); setPhase('loading'); }}><span className={styles.contactIcon}><MessageCircle size={22} strokeWidth={1.6} aria-hidden="true" /></span><span><strong>Чат на сайте</strong><small>Без регистрации и установки</small></span><ChevronRight size={20} aria-hidden="true" /></button>
            <p className={styles.pickerHint}>Если оператор занят, оставьте сообщение в чате. Ответ можно будет прочитать здесь.</p>
          </div> : null}
          {channel === 'chat' && phase === 'loading' ? <div className={styles.intro} role="status"><div className={styles.loadingSkeleton} aria-hidden="true" /><p>Подключаем чат…</p></div> : null}
          {channel === 'chat' && (phase === 'fallback' || phase === 'error') ? <div className={styles.intro}>
            <h3>{phase === 'fallback' ? 'Мы на связи в Telegram' : 'Не удалось подключить чат'}</h3>
            <p>{phase === 'fallback' ? 'Сейчас можно написать оператору напрямую. Наша поддержка — @love_manager_msk.' : error}</p>
            <a className={styles.telegramPrimary} href={SUPPORT_CHAT_TELEGRAM} target="_blank" rel="noopener noreferrer" onClick={telegram}>Написать в Telegram<ArrowUpRight size={18} aria-hidden="true" /></a>
            <button className={styles.textButton} type="button" onClick={() => setReconnect(value => value + 1)}><RotateCw size={15} aria-hidden="true" />Попробовать чат ещё раз</button>
          </div> : null}

          {channel === 'chat' && phase === 'ready' && naming ? <form className={styles.nameForm} onSubmit={event => { event.preventDefault(); void saveName(); }}>
            <UserRound size={27} strokeWidth={1.5} aria-hidden="true" /><h3>Как к вам обращаться?</h3><p>Имя поможет оператору в разговоре. Регистрация не нужна.</p><label htmlFor="mymuse-support-name">Ваше имя</label><input className="ym-disable-keys" id="mymuse-support-name" type="text" maxLength={80} autoComplete="given-name" value={name} onChange={event => setName(event.target.value)} placeholder="Например, Анна" disabled={nameSaving} aria-describedby={nameError ? 'mymuse-name-error' : undefined} />
            {nameError ? <p id="mymuse-name-error" className={styles.nameError} role="status">{nameError}</p> : null}<button type="submit" className={styles.telegramPrimary} disabled={!name.trim() || nameSaving}>{nameSaving ? 'Сохраняем…' : 'Продолжить в чате'}</button><button type="button" className={styles.textButton} disabled={nameSaving} onClick={() => { setNaming(false); setNameError(''); requestAnimationFrame(() => input.current?.focus()); }}>{visitorName ? 'Вернуться в чат' : 'Продолжить без имени'}</button>
          </form> : null}
          {channel === 'chat' && phase === 'ready' && !naming ? <>
            <div className={styles.transcript} ref={transcript} role="log" aria-label="Переписка с поддержкой" aria-live="polite" aria-relevant="additions text"
              onScroll={() => { const element = transcript.current; if (element) { nearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 72; if (nearBottom.current) setHasNew(false); } }}>
              {!messages.length ? <div className={styles.empty}><h3>{visitorName ? `${visitorName}, чем помочь?` : 'Чем помочь?'}</h3><p>Оставьте вопрос о работе My Muse. Сообщение сохранится, а оператор ответит здесь, когда сможет.</p></div> : messages.map(message => <div key={message.id} className={`${styles.message} ${message.sender === 'visitor' ? styles.visitor : styles.operator}`}>
                <p className={styles.sender}>{message.sender === 'visitor' ? 'Вы' : 'Оператор'}</p><p className={styles.messageText}>{message.text}</p>
                <time dateTime={message.createdAt}>{dateLabel(message.createdAt)}</time>
                {message.sender === 'visitor' && ['pending', 'failed', 'unknown'].includes(message.deliveryStatus) ? <p className={styles.deliveryNote}>Сообщение сохранено в чате. Оператор ответит, когда сможет.</p> : null}
              </div>)}
            </div>
            {hasNew ? <button className={styles.newMessage} type="button" onClick={() => { const element = transcript.current; if (element) element.scrollTop = element.scrollHeight; nearBottom.current = true; setHasNew(false); }}><ArrowDown size={16} aria-hidden="true" />К новым сообщениям</button> : null}
            {error ? <div className={styles.error} role="status"><p>{error}</p>{uncertain ? <div className={styles.retryActions}><button type="button" className={styles.textButton} disabled={checking || sending} onClick={() => void checkPending()}>{checking ? 'Проверяем…' : 'Проверить отправку'}</button><button type="button" className={styles.textButton} disabled={checking || sending} onClick={() => void send()}>Отправить ещё раз</button></div> : null}</div> : null}
            <form className={styles.composer} onSubmit={event => { event.preventDefault(); void send(); }}>
              <label className={styles.srOnly} htmlFor="mymuse-support-message">Сообщение оператору</label>
              <textarea className="ym-disable-keys" ref={input} id="mymuse-support-message" value={draft} onChange={event => setDraft(event.target.value)} maxLength={2000} rows={2}
                readOnly={sending || uncertain} placeholder="Напишите сообщение…" aria-describedby="mymuse-support-hint"
                onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
              <button type="submit" className={styles.sendButton} disabled={!draft.trim() || sending || checking} aria-label={sending ? 'Отправляем сообщение' : uncertain ? 'Повторить отправку сообщения' : 'Отправить сообщение'}>
                {sending ? <LoaderCircle className={styles.spin} size={19} aria-hidden="true" /> : <Send size={19} aria-hidden="true" />}
              </button>
            </form>
            <div className={styles.footer}><p id="mymuse-support-hint">История доступна в этом браузере.</p><button type="button" onClick={() => { setName(visitorName ?? ''); setNameError(''); setNaming(true); }}>{visitorName ? 'Изменить имя' : 'Указать имя'}</button></div>
          </> : null}
        </section>
      )}
      <button ref={launcher} type="button" className={styles.launcher} aria-expanded={open} aria-controls="mymuse-support-chat" aria-label={open ? 'Закрыть чат с оператором' : 'Открыть чат с оператором'}
        onClick={() => { if (open) close(); else { ymGoal('support_widget_open', { location: 'floating_widget' }); setOpen(true); } }}>
        {open ? <X size={22} aria-hidden="true" /> : <MessageCircle size={22} strokeWidth={1.8} aria-hidden="true" />}<span>Чат с оператором</span>
      </button>
    </div>
  );
}
