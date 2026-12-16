'use client';

/**
 * Дев-only E2E QA-раннер (/qa).
 * Позволяет прогнать весь TEST_PLAN_MY_MUSE.md (S1–S8, G-01–G-10, M-01–M-11, A-01–A-09, N-01–N-07)
 * целиком или по одному шагу («Следующий шаг») с живым предпросмотром сайта во фрейме.
 * В production возвращает 404 (если явно не задан NEXT_PUBLIC_QA_RUNNER_ENABLED=true).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { notFound } from 'next/navigation';
import {
  CheckCircle2, ChevronDown, ChevronRight, Circle, Loader2, Monitor, Pause, Play,
  RotateCcw, SkipForward, Smartphone, XCircle, AlertTriangle, Terminal,
  PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';
import { QA_STEPS } from '@/lib/qa/scenarios';
import { qaRequest, qaSupportRequest, applySessionToWindow, highlightElement, QaAssertionError } from '@/lib/qa/api';
import { QA_GROUPS, type QaFixtureState, type QaGroupId, type QaLogEntry, type QaRunSummary, type QaRunnerContext, type QaStep, type QaStepResult } from '@/lib/qa/types';

const SPEEDS = [
  { value: 2, label: '0.5×' },
  { value: 1, label: '1×' },
  { value: 0.5, label: '2×' },
  { value: 0, label: 'Без пауз' },
];

function freshState(): QaFixtureState {
  return { runId: Math.random().toString(36).slice(2, 8) };
}

export default function QaRunnerPage() {
  if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_QA_RUNNER_ENABLED !== 'true') {
    notFound();
  }
  return <QaRunnerClient />;
}

function QaRunnerClient() {
  const [results, setResults] = useState<Record<string, QaStepResult>>({});
  const [logs, setLogs] = useState<QaLogEntry[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<QaGroupId | 'all'>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [running, setRunning] = useState<'all' | 'step' | null>(null);
  const [speed, setSpeed] = useState(1);
  const [mobile, setMobile] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [frameWidth, setFrameWidth] = useState(0);
  const [previewKey, setPreviewKey] = useState(0);
  const [autorunDone, setAutorunDone] = useState(false);
  const [subSteps, setSubSteps] = useState<{ stepId: string; total: number; current: number; failedIndex: number | null } | null>(null);
  const [onlySteps, setOnlySteps] = useState<string[] | null>(null);

  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('steps');
    if (raw) setOnlySteps(raw.split(',').map((s) => s.trim()).filter(Boolean));
  }, []);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  // SSR-совместимый начальный runId; случайный генерируется в useEffect на клиенте.
  const stateRef = useRef<QaFixtureState>({ runId: 'ssr' });
  const [runLabel, setRunLabel] = useState('…');
  const speedRef = useRef(speed);
  const runningRef = useRef<'all' | 'step' | null>(null);
  const resultsRef = useRef(results);
  const abortRef = useRef<AbortController | null>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);

  speedRef.current = speed;
  resultsRef.current = results;

  useEffect(() => {
    if (stateRef.current.runId === 'ssr') {
      stateRef.current = freshState();
    }
    setRunLabel(stateRef.current.runId);
  }, []);

  // Следим за реальной шириной фрейма: каталог переключается на мобильную панель фильтров при <1024px.
  useEffect(() => {
    const el = iframeRef.current;
    if (!el) return;
    const update = () => setFrameWidth(Math.round(el.getBoundingClientRect().width));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sidebarOpen, mobile, previewKey]);

  const visibleSteps = useMemo(
    () => (onlySteps
      ? QA_STEPS.filter((s) => onlySteps.includes(s.id))
      : selectedGroup === 'all' ? QA_STEPS : QA_STEPS.filter((s) => s.group === selectedGroup)),
    [selectedGroup, onlySteps],
  );

  const counts = useMemo(() => {
    const all = Object.values(results);
    return {
      total: visibleSteps.length,
      passed: visibleSteps.filter((s) => results[s.id]?.status === 'passed').length,
      failed: visibleSteps.filter((s) => results[s.id]?.status === 'failed').length,
      done: all.length,
    };
  }, [results, visibleSteps]);

  const log = useCallback((text: string, level: QaLogEntry['level'] = 'info') => {
    setLogs((prev) => [...prev.slice(-400), { at: Date.now(), level, text }]);
  }, []);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ block: 'end' });
  }, [logs]);

  // Держим активный шаг в зоне видимости списка слева при автопрогоне.
  useEffect(() => {
    if (!currentId) return;
    document.querySelector(`[data-qa-step="${currentId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentId]);

  const setMobileViewport = useCallback((next: boolean) => {
    setMobile(next);
  }, []);

  const setColorScheme = useCallback((scheme: 'light' | 'dark') => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    let style = doc.getElementById('qa-scheme-override') as HTMLStyleElement | null;
    if (!style) {
      style = doc.createElement('style');
      style.id = 'qa-scheme-override';
      doc.head.appendChild(style);
    }
    if (scheme === 'light') {
      let lightVars = '';
      try {
        for (const sheet of Array.from(doc.styleSheets)) {
          for (const rule of Array.from(sheet.cssRules ?? [])) {
            if (rule instanceof CSSMediaRule && rule.conditionText.includes('prefers-color-scheme: light')) {
              lightVars = Array.from(rule.cssRules).map((r) => r.cssText.replace(':root', ':root[data-qa-scheme="light"]')).join('\n');
            }
          }
        }
      } catch { /* cross-origin sheets skipped */ }
      style.textContent = lightVars;
      doc.documentElement.setAttribute('data-qa-scheme', 'light');
      doc.documentElement.style.colorScheme = 'light';
    } else {
      style.textContent = '';
      doc.documentElement.removeAttribute('data-qa-scheme');
      doc.documentElement.style.colorScheme = 'dark';
    }
  }, []);

  const navigate = useCallback(async (path: string): Promise<Document> => {
    const iframe = iframeRef.current;
    if (!iframe) throw new QaAssertionError('iframe предпросмотра не смонтирован');
    const win = iframe.contentWindow!;
    const target = new URL(path, win.location.origin);
    if (win.location.pathname + win.location.search === target.pathname + target.search) {
      win.location.reload();
    } else {
      win.location.assign(target.pathname + target.search);
    }
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new QaAssertionError(`Таймаут загрузки ${path}`)), 20_000);
      const onLoad = () => {
        window.clearTimeout(timer);
        iframe.removeEventListener('load', onLoad);
        // Небольшая пауза на гидратацию React внутри фрейма
        window.setTimeout(resolve, 350);
      };
      iframe.addEventListener('load', onLoad);
    });
    const doc = iframe.contentDocument!;
    if (doc.documentElement.getAttribute('data-qa-scheme') === 'light') setColorScheme('light');
    return doc;
  }, [setColorScheme]);

  const buildContext = useCallback((signal: AbortSignal): QaRunnerContext => {
    const checkAbort = () => {
      if (signal.aborted) throw new DOMException('Остановлено пользователем', 'AbortError');
    };
    const resolveEl = (target: Element | string | null): Element | null => {
      const doc = iframeRef.current?.contentDocument;
      if (!doc) return null;
      return typeof target === 'string' ? doc.querySelector(target) : target;
    };
    const pause = async (baseMs: number) => {
      checkAbort();
      const ms = baseMs * speedRef.current;
      if (ms > 0) await new Promise((r) => window.setTimeout(r, ms));
      checkAbort();
    };
    const highlight = async (target: Element | string | null) => {
      const el = resolveEl(target);
      const doc = iframeRef.current?.contentDocument;
      if (doc) highlightElement(doc, el);
      await pause(260);
      return el;
    };
    return {
      state: stateRef.current,
      iframe: iframeRef.current,
      signal,
      speed: speedRef.current,
      log,
      request: (method, path, opts) => qaRequest(method, path, {
        onRetry: (msg) => log(msg, 'warn'),
        ...opts,
      }),
      supportRequest: qaSupportRequest,
      expectStatus: (res, expected, label) => {
        const list = Array.isArray(expected) ? expected : [expected];
        if (!list.includes(res.status)) {
          throw new QaAssertionError(`${label ?? 'HTTP-статус'}: ожидали ${list.join('/')}, получили ${res.status} — ${JSON.stringify(res.data)?.slice(0, 300)}`);
        }
        return res.data;
      },
      assert: (cond, message) => {
        if (!cond) throw new QaAssertionError(message);
      },
      sleep: (ms) => pause(ms),
      navigate: async (path) => {
        checkAbort();
        const doc = await navigate(path);
        await pause(220);
        return doc;
      },
      frameDoc: () => {
        const doc = iframeRef.current?.contentDocument;
        if (!doc) throw new QaAssertionError('Нет документа iframe');
        return doc;
      },
      frameWin: () => {
        const win = iframeRef.current?.contentWindow;
        if (!win) throw new QaAssertionError('Нет окна iframe');
        return win;
      },
      highlight,
      click: async (target) => {
        const el = await highlight(target);
        if (!el || !('click' in el) || typeof (el as HTMLElement).click !== 'function') {
          throw new QaAssertionError(`Элемент для клика не найден: ${target}`);
        }
        (el as HTMLElement).click();
        await pause(180);
      },
      fill: async (target, value) => {
        const el = await highlight(target);
        const tag = el?.tagName;
        if (!el || (tag !== 'INPUT' && tag !== 'TEXTAREA')) {
          throw new QaAssertionError(`Поле ввода не найдено: ${typeof target === 'string' ? target : tag}`);
        }
        const view = el.ownerDocument.defaultView as any;
        const proto = tag === 'INPUT' ? view.HTMLInputElement.prototype : view.HTMLTextAreaElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await pause(160);
      },
      setSession: (session) => {
        const win = iframeRef.current?.contentWindow;
        if (win) applySessionToWindow(win, session);
      },
      setMobileViewport,
      setColorScheme,
      action: () => { checkAbort(); },
    };
  }, [log, navigate, setColorScheme, setMobileViewport]);

  const executeStep = useCallback(async (step: QaStep): Promise<QaStepResult> => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setCurrentId(step.id);
    const total = step.actions?.length ?? 0;
    let actionCursor = -1;
    setSubSteps(total > 0 ? { stepId: step.id, total, current: -1, failedIndex: null } : null);
    const commit = (r: QaStepResult) => {
      const next = { ...resultsRef.current, [step.id]: r };
      resultsRef.current = next;
      setResults(next);
    };
    commit({ id: step.id, status: 'running', durationMs: 0 });
    log(`▶ ${step.id} — ${step.title}`);
    const start = performance.now();
    const ctx = buildContext(controller.signal);
    ctx.action = (label?: string) => {
      if (controller.signal.aborted) throw new DOMException('Остановлено пользователем', 'AbortError');
      if (total === 0) return;
      actionCursor = Math.min(actionCursor + 1, total - 1);
      const text = label ?? step.actions?.[actionCursor] ?? '';
      setSubSteps({ stepId: step.id, total, current: actionCursor, failedIndex: null });
      log(`  [${actionCursor + 1}/${total}] ${text}`);
    };
    try {
      await step.run(ctx);
      const durationMs = Math.round(performance.now() - start);
      const result: QaStepResult = { id: step.id, status: 'passed', durationMs };
      if (total > 0) setSubSteps({ stepId: step.id, total, current: total, failedIndex: null });
      commit(result);
      log(`✓ ${step.id} пройден за ${durationMs} мс`, 'ok');
      return result;
    } catch (err: any) {
      const durationMs = Math.round(performance.now() - start);
      const isAbort = err?.name === 'AbortError';
      const loc = iframeRef.current?.contentWindow?.location;
      const where = loc ? ` [фрейм: ${loc.pathname}${loc.search}]` : '';
      const rawMsg = err?.message || (err?.stack ? String(err.stack).split('\n')[0] : JSON.stringify(err) || String(err));
      const error = isAbort ? 'Остановлено пользователем' : `${rawMsg}${where}`;
      const result: QaStepResult = { id: step.id, status: isAbort ? 'skipped' : 'failed', durationMs, error };
      if (total > 0) setSubSteps({ stepId: step.id, total, current: actionCursor, failedIndex: isAbort ? null : Math.max(0, actionCursor) });
      commit(result);
      log(`${isAbort ? '⏸' : '✗'} ${step.id}: ${error}`, isAbort ? 'warn' : 'error');
      return result;
    }
  }, [buildContext, log]);

  const nextPendingStep = useCallback((fromList: QaStep[]): QaStep | null => {
    return fromList.find((s) => resultsRef.current[s.id]?.status !== 'passed') ?? null;
  }, []);

  const runNext = useCallback(async () => {
    if (runningRef.current) return;
    const step = nextPendingStep(visibleSteps);
    if (!step) {
      log('Все шаги текущего фильтра уже пройдены — нажмите «Сбросить» для повторного прогона.', 'warn');
      return;
    }
    runningRef.current = 'step';
    setRunning('step');
    await executeStep(step);
    runningRef.current = null;
    setRunning(null);
  }, [executeStep, log, nextPendingStep, visibleSteps]);

  const runAll = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = 'all';
    setRunning('all');
    let failed = 0;
    const queue = [...visibleSteps];
    for (const step of queue) {
      if (runningRef.current !== 'all') break;
      if (resultsRef.current[step.id]?.status === 'passed') continue;
      const res = await executeStep(step);
      if (res.status === 'failed') {
        failed += 1;
        // Продолжаем прогон: независимые проверки всё равно дадут полную картину
      }
      if (res.status === 'skipped') break;
    }
    runningRef.current = null;
    setRunning(null);
    if (failed === 0) log('🏁 Полный прогон завершён: все шаги зелёные', 'ok');
    else log(`🏁 Прогон завершён с ошибками: ${failed} шаг(ов) упало`, 'error');
    return failed;
  }, [executeStep, log, visibleSteps]);

  const pauseRun = useCallback(() => {
    runningRef.current = null;
    abortRef.current?.abort();
    setRunning(null);
    log('⏸ Остановка после текущего шага', 'warn');
  }, [log]);

  const resetRun = useCallback(() => {
    pauseRun();
    stateRef.current = freshState();
    setRunLabel(stateRef.current.runId);
    resultsRef.current = {};
    setResults({});
    setLogs([]);
    setCurrentId(null);
    setSubSteps(null);
    setAutorunDone(false);
    const win = iframeRef.current?.contentWindow;
    if (win) applySessionToWindow(win, null);
    setPreviewKey((k) => k + 1);
    log(`Новый прогон QA-${stateRef.current.runId}`);
  }, [log, pauseRun]);

  // Автозапуск для headless-прогона: /qa?autorun=1[&group=guest][&steps=S8,A-10]
  // Важно: без guard-флага — в StrictMode cleanup первого прохода отменяет таймер,
  // а повторный setup должен поставить его заново.
  const runAllRef = useRef(runAll);
  runAllRef.current = runAll;
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autorun') !== '1') return;
    const group = params.get('group') as QaGroupId | null;
    if (group && QA_GROUPS.some((g) => g.id === group)) setSelectedGroup(group);
    const steps = params.get('steps');
    if (steps) setOnlySteps(steps.split(',').map((s) => s.trim()).filter(Boolean));
    const timer = window.setTimeout(async () => {
      // Прогрев same-origin прокси /api в dev-режиме Next.js перед первым шагом.
      await fetch('/api/health', { cache: 'no-store' }).catch(() => {});
      const failed = (await runAllRef.current()) ?? 0;
      const all = Object.values(resultsRef.current);
      const summary: QaRunSummary = {
        total: all.length,
        passed: all.filter((r) => r.status === 'passed').length,
        failed,
        skipped: all.filter((r) => r.status === 'skipped').length,
        results: all,
        state: stateRef.current,
        finishedAt: new Date().toISOString(),
      };
      (window as any).__QA_RESULT__ = summary;
      (window as any).__QA_DONE__ = true;
      setAutorunDone(true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const currentStep = QA_STEPS.find((s) => s.id === currentId) ?? null;

  return (
    <div data-qa-runner className="flex h-screen overflow-hidden bg-[#0a0a0a] text-white" style={{ fontFamily: 'var(--font-inter), Inter, sans-serif' }}>
      {/* Левая панель: все контролы, шаги и журнал */}
      <aside className={sidebarOpen ? 'flex w-[340px] shrink-0 flex-col border-r border-white/10 bg-[#111]' : 'hidden'}>
        <div className="border-b border-white/10 bg-[#141210] px-3 py-3">
          <div className="mb-2.5 flex items-start justify-between gap-2">
            <div>
              <h1 className="font-display text-xs font-semibold tracking-wide text-[#d4af37]">MY MUSE · QA RUNNER</h1>
              <p className="mt-0.5 text-[11px] text-white/45">Прогон {runLabel} · {counts.passed}/{counts.total} шагов
                {counts.failed > 0 ? <span className="ml-1.5 text-red-400">· {counts.failed} ошибок</span> : null}
                {autorunDone ? <span className="ml-1.5 text-emerald-400">· завершён</span> : null}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={resetRun} title="Сбросить прогон" className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-1 text-[11px] text-white/60 hover:bg-white/5">
                <RotateCcw size={12} /> Сбросить
              </button>
              <button type="button" onClick={() => setSidebarOpen(false)} title="Свернуть панель (сайт на всю ширину)" className="inline-flex items-center justify-center rounded border border-white/15 p-1 text-white/60 hover:bg-white/5">
                <PanelLeftClose size={14} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={runNext}
              disabled={!!running}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#d4af37] px-3 py-2 text-xs font-semibold text-black transition hover:bg-[#e5c455] disabled:opacity-40"
            >
              <SkipForward size={14} /> Следующий шаг
            </button>
            {running ? (
              <button type="button" onClick={pauseRun} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                <Pause size={14} /> Пауза
              </button>
            ) : (
              <button type="button" onClick={runAll} className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#d4af37]/40 bg-[#d4af37]/10 px-3 py-2 text-xs text-[#f5e6a3] hover:bg-[#d4af37]/20">
                <Play size={14} /> Запустить всё
              </button>
            )}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-white/55">
            <label className="flex items-center gap-1.5">
              Скорость
              <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="rounded border border-white/15 bg-[#1e1c1a] px-1.5 py-0.5 text-white">
                {SPEEDS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
            <div className="flex overflow-hidden rounded border border-white/15">
              <button type="button" onClick={() => setMobile(false)} className={`flex items-center gap-1 px-2 py-0.5 ${!mobile ? 'bg-white/15 text-white' : 'text-white/50'}`}><Monitor size={12} /> ПК</button>
              <button type="button" onClick={() => setMobile(true)} className={`flex items-center gap-1 px-2 py-0.5 ${mobile ? 'bg-white/15 text-white' : 'text-white/50'}`}><Smartphone size={12} /> 390px</button>
            </div>
          </div>
          <p className="mt-1.5 text-[10px] text-white/35">
            Ширина фрейма: {frameWidth}px
            {!mobile && frameWidth > 0 && frameWidth < 1024 ? (
              <span className="text-amber-300/80"> · &lt;1024px — мобильная панель фильтров; сверни сайдбар для десктопной</span>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-white/10 p-2">
          <button type="button" onClick={() => setSelectedGroup('all')} className={`rounded px-2 py-1 text-[11px] ${selectedGroup === 'all' ? 'bg-[#d4af37] text-black font-semibold' : 'text-white/60 hover:bg-white/5'}`}>Все ({QA_STEPS.length})</button>
          {QA_GROUPS.map((g) => {
            const groupSteps = QA_STEPS.filter((s) => s.group === g.id);
            const ok = groupSteps.filter((s) => results[s.id]?.status === 'passed').length;
            return (
              <button key={g.id} type="button" onClick={() => setSelectedGroup(g.id)} className={`rounded px-2 py-1 text-[11px] ${selectedGroup === g.id ? 'bg-[#d4af37] text-black font-semibold' : 'text-white/60 hover:bg-white/5'}`}>
                {g.shortLabel} {ok}/{groupSteps.length}
              </button>
            );
          })}
        </div>

        <div className="border-b border-white/10 bg-[#161412] px-3 py-2">
          {currentStep ? (
            <div className="text-[11px] leading-snug">
              <span className="font-mono text-[#d4af37]">{currentStep.id}</span>
              <span className="ml-1.5 font-medium text-white/90">{currentStep.title}</span>
              <p className="mt-0.5 text-white/45"><span className="text-white/30">Ожидается:</span> {currentStep.expected}</p>
              {currentStep.actions?.length ? (
                <ol className="mt-2 space-y-1">
                  {currentStep.actions.map((action, i) => {
                    const live = subSteps?.stepId === currentStep.id ? subSteps : null;
                    const done = !!live && (live.current >= live.total || i < live.current);
                    const failed = !!live && live.failedIndex === i;
                    const active = !!live && live.failedIndex === null && live.current === i && results[currentStep.id]?.status === 'running';
                    return (
                      <li
                        key={i}
                        className={`flex items-start gap-1.5 rounded px-1 py-0.5 ${
                          active ? 'bg-[#d4af37]/10 text-[#f5e6a3]' : failed ? 'bg-red-500/10 text-red-300' : done ? 'text-emerald-300/85' : 'text-white/50'
                        }`}
                      >
                        <span className="mt-px shrink-0">
                          {failed ? <XCircle size={12} className="text-red-400" />
                            : done ? <CheckCircle2 size={12} className="text-emerald-400" />
                            : active ? <Loader2 size={12} className="animate-spin text-[#d4af37]" />
                            : <Circle size={12} className="text-white/25" />}
                        </span>
                        <span>{action}</span>
                      </li>
                    );
                  })}
                </ol>
              ) : null}
              {results[currentStep.id]?.error ? (
                <p className="mt-1 flex items-start gap-1 text-red-400"><AlertTriangle size={12} className="mt-0.5 shrink-0" /> <span className="break-words">{results[currentStep.id].error}</span></p>
              ) : null}
            </div>
          ) : (
            <p className="text-[11px] leading-snug text-white/40">Выберите шаг в списке или нажмите «Следующий шаг» / «Запустить всё».</p>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {QA_GROUPS.filter((g) => selectedGroup === 'all' || selectedGroup === g.id).map((group) => {
            const steps = QA_STEPS.filter((s) => s.group === group.id);
            const isCollapsed = !!collapsed[group.id];
            return (
              <div key={group.id} className="mb-3">
                <button type="button" onClick={() => setCollapsed((c) => ({ ...c, [group.id]: !c[group.id] }))} className="mb-1 flex w-full items-center gap-1 px-1 text-left text-[11px] font-semibold uppercase tracking-wider text-white/45 hover:text-white/80">
                  {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />} {group.label}
                </button>
                {!isCollapsed && steps.map((step) => {
                  const r = results[step.id];
                  const active = currentId === step.id;
                  return (
                    <button
                      key={step.id}
                      type="button"
                      data-qa-step={step.id}
                      onClick={() => setCurrentId(step.id)}
                      className={`mb-0.5 flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${active ? 'bg-[#d4af37]/15 ring-1 ring-[#d4af37]/40' : 'hover:bg-white/[0.04]'}`}
                    >
                      <span className="mt-0.5 shrink-0">
                        {r?.status === 'passed' ? <CheckCircle2 size={14} className="text-emerald-400" />
                          : r?.status === 'failed' ? <XCircle size={14} className="text-red-400" />
                          : r?.status === 'running' ? <Loader2 size={14} className="animate-spin text-[#d4af37]" />
                          : <Circle size={14} className="text-white/25" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block">
                          <span className="mr-1 font-mono text-[10px] text-[#d4af37]/80">{step.id}</span>
                          <span className={r?.status === 'failed' ? 'text-red-300' : 'text-white/85'}>{step.title}</span>
                        </span>
                        {r?.status === 'failed' ? <span className="mt-0.5 block line-clamp-2 text-[10px] text-red-400/90">{r.error}</span> : null}
                      </span>
                      {r?.status === 'passed' ? <span className="shrink-0 text-[10px] tabular-nums text-white/35">{r.durationMs}мс</span> : null}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="h-44 shrink-0 border-t border-white/10 bg-[#0a0a0a]">
          <div className="flex items-center gap-1.5 border-b border-white/5 px-3 py-1.5 text-[10px] uppercase tracking-wider text-white/40">
            <Terminal size={12} /> Журнал выполнения
          </div>
          <div className="h-[calc(100%-26px)] overflow-y-auto px-3 py-2 font-mono text-[10px] leading-relaxed">
            {logs.map((entry, i) => (
              <div key={`${entry.at}-${i}`} className={entry.level === 'ok' ? 'text-emerald-400' : entry.level === 'error' ? 'text-red-400' : entry.level === 'warn' ? 'text-amber-300' : 'text-white/65'}>
                <span className="mr-1.5 text-white/25">{new Date(entry.at).toLocaleTimeString('ru-RU')}</span>{entry.text}
              </div>
            ))}
            <div ref={logsEndRef} />
          </div>
        </div>
      </aside>

      {/* Сайт занимает всю правую часть экрана без шапки и отступов */}
      <main className="relative flex min-w-0 flex-1 items-stretch justify-center bg-[#0d0c0b]">
        {!sidebarOpen ? (
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            title="Показать панель QA-контролов"
            className="absolute left-3 top-3 z-50 inline-flex items-center gap-1.5 rounded-lg border border-[#d4af37]/50 bg-[#141210]/90 px-2.5 py-1.5 text-[11px] font-medium text-[#f5e6a3] shadow-lg backdrop-blur transition hover:bg-[#141210]"
          >
            <PanelLeftOpen size={14} /> QA ({counts.passed}/{counts.total})
          </button>
        ) : null}
        <iframe
          key={previewKey}
          ref={iframeRef}
          src="/"
          title="QA Preview"
          className={mobile ? 'h-full border-x border-white/15 bg-white shadow-2xl' : 'h-full w-full border-0 bg-white'}
          style={mobile ? { width: 390 } : undefined}
        />
      </main>
    </div>
  );
}
