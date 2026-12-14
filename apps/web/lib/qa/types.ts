/**
 * Типы дев-only QA-раннера (/qa).
 * Сценарии выполняются в браузере против живого стека: API через same-origin прокси /api,
 * UI — внутри same-origin iframe с предпросмотром сайта.
 */

export type QaGroupId = 'smoke' | 'guest' | 'model' | 'admin' | 'negative';

export type QaStepStatus = 'pending' | 'running' | 'passed' | 'failed' | 'skipped';

export interface QaGroup {
  id: QaGroupId;
  label: string;
  shortLabel: string;
}

export const QA_GROUPS: QaGroup[] = [
  { id: 'smoke', label: 'Быстрый смоук (S1–S8)', shortLabel: 'Смоук' },
  { id: 'guest', label: 'Путь гостя (G-01–G-10)', shortLabel: 'Гость' },
  { id: 'model', label: 'Путь модели (M-01–M-11)', shortLabel: 'Модель' },
  { id: 'admin', label: 'Админ и менеджер (A-01–A-09)', shortLabel: 'Админ' },
  { id: 'negative', label: 'Негативные сценарии (N-01–N-07)', shortLabel: 'Негатив' },
];

export interface QaLogEntry {
  at: number;
  level: 'info' | 'ok' | 'warn' | 'error';
  text: string;
}

export interface QaApiResponse<T = any> {
  status: number;
  data: T;
  headers: Headers;
}

export interface QaRequestOptions {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
  /** Не повторять запрос при HTTP 429 (для проверок самого rate-limit). */
  expect429?: boolean;
  onRetry?: (message: string) => void;
}

export interface QaAuthSession {
  accessToken: string;
  refreshToken: string;
  recoveryCode?: string;
  user: { id: string; login?: string; role: string };
}

/** Разделяемое состояние прогона: создаваемые фикстуры и их идентификаторы. */
export interface QaFixtureState {
  runId: string;
  admin?: QaAuthSession;
  moderator?: QaAuthSession;
  moderatorLogin?: string;
  moderatorPassword?: string;
  modelA?: QaAuthSession;
  modelB?: QaAuthSession;
  modelAProfileId?: string;
  modelASlug?: string;
  modelBProfileId?: string;
  premiumProgramId?: string;
  premiumProgramName?: string;
  crudProgramId?: string;
  guestThreadId?: string;
  modelThreadId?: string;
  portfolioMediaId?: string;
  rejectedMediaId?: string;
  videoMediaId?: string;
  mainPhotoMediaId?: string;
  placementSlotDate?: string;
  placementHourIso?: string;
}

export interface QaRunnerContext {
  state: QaFixtureState;
  iframe: HTMLIFrameElement | null;
  signal: AbortSignal;
  speed: number;
  log: (text: string, level?: QaLogEntry['level']) => void;
  request: <T = any>(method: string, path: string, opts?: QaRequestOptions) => Promise<QaApiResponse<T>>;
  supportRequest: <T = any>(method: string, path: string, body?: unknown) => Promise<QaApiResponse<T>>;
  expectStatus: <T = any>(res: QaApiResponse<T>, expected: number | number[], label?: string) => T;
  assert: (cond: unknown, message: string) => void;
  sleep: (ms: number) => Promise<void>;
  navigate: (path: string) => Promise<Document>;
  frameDoc: () => Document;
  frameWin: () => Window;
  highlight: (target: Element | string | null) => Promise<Element | null>;
  click: (target: Element | string) => Promise<void>;
  fill: (target: Element | string, value: string) => Promise<void>;
  setSession: (session: QaAuthSession | null) => void;
  setMobileViewport: (mobile: boolean) => void;
  setColorScheme: (scheme: 'light' | 'dark') => void;
  /** Отмечает переход к следующему подшагу (живой чек-лист в сайдбаре + запись в журнал). */
  action: (label?: string) => void;
}

export interface QaStep {
  id: string;
  group: QaGroupId;
  title: string;
  expected: string;
  /** Конкретные действия автотеста — показываются в карточке шага и в журнале при запуске. */
  actions?: string[];
  run: (ctx: QaRunnerContext) => Promise<void>;
}

export interface QaStepResult {
  id: string;
  status: QaStepStatus;
  durationMs: number;
  error?: string;
}

export interface QaRunSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  results: QaStepResult[];
  state: QaFixtureState;
  finishedAt: string;
}
