/**
 * Клиент браузера/SSR для вызовов Nest API.
 *
 * Базовый URL задаёт api-url.ts: в dev в браузере обычно /api/... (прокси Next → 127.0.0.1:3000).
 * Защищённые вызовы идут через authFetch: заголовок Authorization из localStorage accessToken;
 * при 401 — refresh по /auth/refresh, иначе очистка сессии и редирект на /login.
 *
 * Методы сгруппированы по доменам (профили, медиа, каталог). Тела запросов — JSON; загрузка файлов —
 * отдельный PUT на uploadUrl (MinIO), затем confirm на API.
 */

import { ChatMessage, MessagesConversation, TeamInboxItem } from '@/types/chat';
import { AdminOverview, CreateProfilePayload, ManagerStats, ModelContactChannel, ModelProfile, ModelProgram, ModelProgramSection, ModelStats, Profile } from '@/types/model';
export type { AdminOverview };
import { apiUrl } from './api-url';
import { publicMediaUrl } from './public-media-url';

// Types
export interface ApiError {
  statusCode: number;
  message: string | string[];
  error: string;
}

export interface ModelProgramEditorState {
  catalog: ModelProgram[];
  own: ModelProgram[];
  selectedProgramIds: string[];
}

export interface PublicModelReview {
  id: string;
  authorName: string;
  text: string;
  /** 1–5; null у отзывов, оставленных до введения рейтинга. */
  rating: number | null;
  createdAt: string;
}

export interface ModerationReviewItem {
  id: string;
  modelId: string;
  authorName: string;
  text: string;
  rating?: number | null;
  status?: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  modelDisplayName: string | null;
  modelSlug: string | null;
}

export interface ArticleCard {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  imageUrl: string | null;
  publishedAt: string | null;
}

export interface ArticleDetail extends ArticleCard {
  content: string;
  /** Блочное содержимое (абзацы/подзаголовки/цитаты/фото); null/отсутствует — рендер из content. */
  blocks?: unknown;
}

export interface AdminArticle extends ArticleDetail {
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaveArticlePayload {
  slug: string;
  title: string;
  subtitle?: string;
  content: string;
  blocks?: unknown[];
  imageUrl?: string;
  /** Дата, под которой статья показывается на сайте (YYYY-MM-DD или ISO). Пусто — авто при публикации. */
  publishedAt?: string;
  isPublished?: boolean;
}

export interface SyncModelProgramsInput {
  selectedIds?: string[];
  upserts?: Array<{
    clientKey: string;
    id?: string;
    sourceProgramId?: string;
    kind: 'program' | 'addon';
    name: string;
    description?: string | null;
    durationMinutes?: number | null;
    price?: string | null;
    priceFrom?: boolean;
    priceLabel?: string | null;
    selected: boolean;
  }>;
  deleteIds?: string[];
}

export interface PresignedUrlData {
  fileName: string;
  mimeType:
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'image/avif'
  | 'image/heic'
  | 'image/heif'
  | 'video/mp4'
  | 'video/webm';
  fileSize: number;
  modelId?: string;
}

export interface PresignedUrlResponse {
  uploadUrl: string;
  storageKey: string;
  cdnUrl: string;
  mediaId: string;
}


export interface MassageMaster {
  id: string;
  displayName: string;
  slug: string;
  description: string | null;
  priceFrom: string | null;
  mainPhotoUrl: string | null;
  photoUrls: string[] | null;
  availabilityStatus: 'available' | 'busy' | 'unavailable';
  isPopular: boolean;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MassageServiceProgram {
  id: string;
  masterId: string;
  name: string;
  description: string | null;
  price: string;
  durationMinutes: number | null;
  sortOrder: number;
  createdAt: string;
}

export interface MassageBooking {
  id: string;
  masterId: string;
  name: string;
  contact: string;
  desiredDate: string | null;
  comment: string | null;
  status: 'new' | 'contacted' | 'done' | 'cancelled';
  createdAt: string;
}

export interface MassageAccessRequest {
  id: string;
  name: string;
  contact: string;
  comment: string | null;
  status: 'new' | 'contacted' | 'done' | 'cancelled';
  createdAt: string;
}

export interface MassageSettingsAdmin {
  id: string;
  enabled: boolean;
  catalogMode: 'open' | 'closed';
  siteName: string;
  updatedAt: string;
  landingMode: 'main' | 'massage';
}

export type BlacklistReason =
  | 'fake_photos'
  | 'client_complaints'
  | 'fraud'
  | 'no_show'
  | 'video_fake'
  | 'non_payment'
  | 'rudeness'
  | 'pressure';

export interface BlacklistEntry {
  id: string;
  entityType: 'model' | 'client' | 'manager';
  entityId: string;
  reason: BlacklistReason;
  description: string | null;
  status: 'blocked' | 'under_review' | 'restored';
  blockedBy: string;
  reviewedBy: string | null;
  restoredBy: string | null;
  blockedAt: string;
  reviewedAt: string | null;
  restoredAt: string | null;
  isPublic: boolean | null;
}

export interface BlacklistHistoryEntry extends BlacklistEntry {
  entityLogin: string | null;
  entityEmail: string | null;
  blockedByLogin: string | null;
  restoredByLogin: string | null;
}

/** Активное Telegram-обращение команды (см. TelegramRelayService.getTeamInboxThreads). */
export interface TelegramRelayThreadItem {
  threadId: string;
  model: { id: string; displayName: string; slug: string | null; availabilityStatus: 'offline' | 'online' | 'in_shift' | 'busy' } | null;
  clientTelegramUsername: string | null;
  claimedBy: { userId: string; fullName: string | null; login: string | null } | null;
  claimedAt: string | null;
  lastMessage: { content: string; createdAt: string } | null;
}

export interface EmployeeRow {
  id: string;
  userId: string;
  login: string | null;
  fullName: string | null;
  initialPassword: string | null;
  canManagePayouts: boolean;
  canEditModels: boolean;
  createdAt: string;
}

/** Доп. рабочий Telegram-аккаунт менеджера/сотрудника (см. model_profiles.operatorTelegramAccountId). */
export interface ExtraTelegramAccount {
  id: string;
  userId: string;
  telegramId: string;
  telegramUsername: string | null;
  label: string | null;
  createdAt: string;
}

/** Normalize `File.type` for presign + MinIO PUT (empty on drag-drop, `image/jpg`, etc.). */
export function resolveUploadMimeType(file: File): string {
  let t = file.type?.trim() || '';
  if (t === 'image/jpg') return 'image/jpeg';
  if (t) return t;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
    heic: 'image/heic',
    heif: 'image/heif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
  };
  return byExt[ext] || 'image/jpeg';
}

// Helper functions
async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let errorData: any = {};
    let rawText = '';

    try {
      rawText = await response.text();
      if (rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
        errorData = JSON.parse(rawText);
      }
    } catch {
      // non-JSON error response
    }

    let message =
      (Array.isArray(errorData?.message) ? errorData.message[0] : errorData?.message) ||
      (rawText && !rawText.trim().startsWith('<')
        ? rawText.trim().slice(0, 240)
        : `HTTP ${response.status}: ${response.statusText}`);

    const errs = errorData?.errors;
    if (Array.isArray(errs) && errs.length > 0) {
      const detail = errs
        .map((e: { field?: string; errors?: string[] }) =>
          [e.field, ...(e.errors || [])].filter(Boolean).join(': '),
        )
        .join('; ');
      if (detail) message = `${message} (${detail})`;
    }

    // Next.js /api proxy often returns generic 500 when upstream Nest API is down.
    // Avoid matching "connect" inside "connection" (Postgres/Nest DB errors) — that caused false hints.
    const looksLikeProxyOrTcpFailure =
      /ECONNREFUSED|ENOTFOUND|ECONNRESET|socket hang up|fetch failed|AggregateError|Bad Gateway|Error occurred prerendering|upstream connect error/i.test(
        rawText,
      );
    if (response.status === 500 && response.url.includes('/api/') && looksLikeProxyOrTcpFailure) {
      message = `${message}. API upstream is unreachable (expected at http://127.0.0.1:3000).`;
    }

    throw new Error(`${response.url} -> ${response.status} ${response.statusText}. ${message}`);
  }

  const text = await response.text();
  if (!text || text.trim() === '') return null as T;
  return JSON.parse(text);
}

function getAuthHeader(): Record<string, string> {
  if (typeof window === 'undefined') return {};

  let token = localStorage.getItem('accessToken');

  if (token) {
    token = token.replace(/^"|"$/g, '');
    token = token.replace(/^Bearer\s+/i, '');
  }

  return token && token.length > 0 ? { Authorization: `Bearer ${token}` } : {};
}

let isRefreshing = false;
const refreshWaiters: Array<(ok: boolean) => void> = [];

export async function refreshOnce(): Promise<boolean> {
  if (isRefreshing) {
    return new Promise<boolean>((resolve) => refreshWaiters.push(resolve));
  }
  isRefreshing = true;
  try {
    const ok = await refreshAccessToken();
    refreshWaiters.forEach((cb) => cb(ok));
    return ok;
  } finally {
    isRefreshing = false;
    refreshWaiters.length = 0;
  }
}

async function refreshAccessToken(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  let rt = localStorage.getItem('refreshToken');
  if (!rt) {
    console.warn('[auth] No refresh token in localStorage');
    return false;
  }
  rt = rt.replace(/^"|"$/g, '');
  if (!rt || rt === 'undefined' || rt === 'null') {
    console.warn('[auth] Refresh token is invalid:', rt);
    return false;
  }
  try {
    const res = await fetch(apiUrl('/auth/refresh'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.warn('[auth] Refresh failed:', res.status, body);
      return false;
    }
    const data = await res.json();
    if (!data.accessToken) {
      console.warn('[auth] Refresh response missing accessToken');
      return false;
    }
    localStorage.setItem('accessToken', data.accessToken);
    if (data.refreshToken) localStorage.setItem('refreshToken', data.refreshToken);
    console.log('[auth] Token refreshed successfully');
    return true;
  } catch (err) {
    console.warn('[auth] Refresh error:', err);
    return false;
  }
}

export async function authFetch(url: string, init?: RequestInit): Promise<Response> {
  const go = () => fetch(url, { ...init, headers: { ...init?.headers, ...getAuthHeader() } });

  let res = await go();

  if (res.status === 401) {
    const ok = await refreshOnce();
    if (ok) {
      res = await go();
    } else {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('user');
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
        return new Promise<Response>(() => { });
      }
    }
  }

  return res;
}

// API Client
export const api = {
  // ============================================
  // PROFILES
  // ============================================

  async createProfile(data: CreateProfilePayload): Promise<Profile> {
    if (!data.displayName || data.displayName.trim().length === 0) {
      throw new Error('displayName is required and cannot be empty');
    }

    const response = await authFetch(apiUrl('/models'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });

    return handleResponse<Profile>(response);
  },

  async getMyProfile(): Promise<Profile | null> {
    const response = await authFetch(apiUrl('/profiles/me'));
    const data = await handleResponse<{ profile: Profile | null }>(response);
    return data.profile;
  },

  async getProfile(id: string): Promise<Profile> {
    const response = await fetch(apiUrl(`/profiles/${id}`));
    return handleResponse<Profile>(response);
  },

  async getCatalog(params?: { limit?: number; offset?: number; includeUnpublished?: boolean }): Promise<Profile[]> {
    const searchParams = new URLSearchParams();
    if (params?.limit) searchParams.set('limit', params.limit.toString());
    if (params?.offset) searchParams.set('offset', params.offset.toString());
    if (params?.includeUnpublished) searchParams.set('includeUnpublished', 'true');

    const response = await authFetch(apiUrl(`/profiles?${searchParams.toString()}`));
    return handleResponse<Profile[]>(response);
  },

  async getModels(params?: {
    limit?: number;
    offset?: number;
    availabilityStatus?: string;
    verificationStatus?: string;
    eliteStatus?: boolean;
    orderBy?: string;
    order?: string;
  }): Promise<Profile[]> {
    const searchParams = new URLSearchParams();
    if (params?.limit) searchParams.set('limit', params.limit.toString());
    if (params?.offset) searchParams.set('offset', params.offset.toString());
    if (params?.availabilityStatus) searchParams.set('availabilityStatus', params.availabilityStatus);
    if (params?.verificationStatus) searchParams.set('verificationStatus', params.verificationStatus);
    if (params?.eliteStatus !== undefined) searchParams.set('eliteStatus', String(params.eliteStatus));
    if (params?.orderBy) searchParams.set('orderBy', params.orderBy);
    if (params?.order) searchParams.set('order', params.order);

    const response = await fetch(apiUrl(`/models?${searchParams.toString()}`));
    return handleResponse<Profile[]>(response);
  },

  /** Продвигаемые анкеты для блока на главной (буст «Главная + частные»). */
  async getPromotedModels(city?: string, limit = 24): Promise<Profile[]> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (city) params.set('city', city);
    const response = await fetch(apiUrl(`/models/promoted?${params.toString()}`));
    return handleResponse<Profile[]>(response);
  },

  async getMyModels(limit?: number): Promise<Profile[]> {
    const qs = limit ? `?limit=${limit}` : '';
    const response = await authFetch(apiUrl(`/models/my${qs}`));
    return handleResponse<Profile[]>(response);
  },

  /** Постраничный список моделей текущего пользователя (для пагинации в ЛК Админа). */
  async getMyModelsPage(params: {
    limit: number;
    offset: number;
    search?: string;
    isPublished?: boolean;
    availabilityStatus?: ModelProfile['availabilityStatus'];
    verificationStatus?: 'pending' | 'verified' | 'rejected';
  }): Promise<{ items: Profile[]; total: number }> {
    const searchParams = new URLSearchParams();
    searchParams.set('limit', params.limit.toString());
    searchParams.set('offset', params.offset.toString());
    if (params.search?.trim()) searchParams.set('search', params.search.trim());
    if (params.isPublished != null) searchParams.set('isPublished', String(params.isPublished));
    if (params.availabilityStatus) searchParams.set('availabilityStatus', params.availabilityStatus);
    if (params.verificationStatus) searchParams.set('verificationStatus', params.verificationStatus);

    const response = await authFetch(apiUrl(`/models/my?${searchParams.toString()}`));
    const items = await handleResponse<Profile[]>(response);
    const totalHeader = response.headers.get('X-Total-Count');
    const total = totalHeader ? parseInt(totalHeader, 10) : items.length;
    return { items, total: Number.isFinite(total) ? total : items.length };
  },

  /** Профиль модели по ID для владельца или staff (включая черновики и программы). */
  async getModelById<T = any>(id: string): Promise<T> {
    const response = await authFetch(apiUrl(`/models/id/${encodeURIComponent(id)}`));
    return handleResponse<T>(response);
  },

  /** Все менеджеры — для группировки моделей на «Пользователи → Доли» (admin/moderator). */
  async listManagers(): Promise<Array<{ id: string; login: string | null; email: string | null }>> {
    const response = await authFetch(apiUrl('/users/managers'));
    return handleResponse(response);
  },

  /** Удалить анкету модели (Admin — любую, Manager — только свою). */
  async deleteModel(id: string): Promise<void> {
    const response = await authFetch(apiUrl(`/models/${id}`), { method: 'DELETE' });
    return handleResponse(response);
  },

  /** Общий справочник, из которого модель выбирает программы и дополнительные услуги. */
  async getModelProgramCatalog(): Promise<ModelProgram[]> {
    const response = await fetch(apiUrl('/models/program-catalog'));
    return handleResponse(response);
  },

  /** Админ: весь справочник программ/допуслуг, включая неактивные. */
  async listAdminModelPrograms(): Promise<ModelProgram[]> {
    const response = await authFetch(apiUrl('/admin/model-programs'));
    return handleResponse(response);
  },

  /** Админ: создать позицию справочника. */
  async createAdminModelProgram(data: {
    slug: string;
    kind: ModelProgram['kind'];
    category: ModelProgram['category'];
    name: string;
    russianName?: string;
    description?: string;
    price?: number;
    priceFrom?: boolean;
    priceLabel?: string;
    durationMinutes?: number;
    mastersCount?: number;
    sections?: ModelProgramSection[];
    sortOrder?: number;
    isActive?: boolean;
  }): Promise<ModelProgram> {
    const response = await authFetch(apiUrl('/admin/model-programs'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  /** Админ: обновить позицию справочника. */
  async updateAdminModelProgram(id: string, data: Partial<{
    slug: string;
    kind: ModelProgram['kind'];
    category: ModelProgram['category'];
    name: string;
    russianName: string | null;
    description: string | null;
    price: number | null;
    priceFrom: boolean;
    priceLabel: string | null;
    durationMinutes: number | null;
    mastersCount: number | null;
    sections: ModelProgramSection[] | null;
    sortOrder: number;
    isActive: boolean;
  }>): Promise<ModelProgram> {
    const response = await authFetch(apiUrl(`/admin/model-programs/${id}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  /** Админ: удалить позицию справочника. */
  async deleteAdminModelProgram(id: string): Promise<void> {
    const response = await authFetch(apiUrl(`/admin/model-programs/${id}`), { method: 'DELETE' });
    return handleResponse(response);
  },

  /** Шаблоны справочника, собственные программы/настройки модели и выбранные позиции анкеты. */
  async getMyModelPrograms(): Promise<ModelProgramEditorState> {
    const response = await authFetch(apiUrl('/models/me/programs'));
    return handleResponse<ModelProgramEditorState>(response);
  },

  /** Атомарно сохранить собственные программы/настройки модели и выбранные позиции анкеты. */
  async syncModelPrograms(id: string, data: SyncModelProgramsInput): Promise<ModelProgramEditorState> {
    const response = await authFetch(apiUrl(`/models/${id}/programs`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<ModelProgramEditorState>(response);
  },

  /** Анкета текущей модели (role=model). 404 → null (анкета не привязана). */
  async getMyModelProfile(): Promise<ModelProfile | null> {
    const response = await authFetch(apiUrl('/models/me'));
    if (response.status === 404) return null;
    return handleResponse<ModelProfile>(response);
  },

  async updateMyModelProfile(id: string, data: Partial<Pick<ModelProfile,
    'displayName' | 'biography' | 'rateHourly' | 'rateOvernight' |
    'languages' | 'psychotypeTags' | 'physicalAttributes' | 'isPublished' |
    'contactTelegram' | 'contactPhone' | 'contactWhatsapp' | 'contactMax' | 'contactEmail'
  >> & { programIds?: string[] }): Promise<ModelProfile> {
    const response = await authFetch(apiUrl(`/models/${id}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<ModelProfile>(response);
  },

  async updateMyAvailability(id: string, status: ModelProfile['availabilityStatus'], nextAvailableAt?: string | null): Promise<ModelProfile> {
    const response = await authFetch(apiUrl(`/models/${id}/availability`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, nextAvailableAt: nextAvailableAt ?? undefined }),
    });
    return handleResponse<ModelProfile>(response);
  },

  /** Назначить/снять оператора анкеты (null — вернуть broadcast всей команде для Telegram). */
  async updateModelOperator(id: string, operatorUserId: string | null, operatorTelegramAccountId?: string | null): Promise<ModelProfile> {
    const response = await authFetch(apiUrl(`/models/${id}/operator`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatorUserId, operatorTelegramAccountId: operatorTelegramAccountId ?? null }),
    });
    return handleResponse<ModelProfile>(response);
  },

  async getEmployees(): Promise<EmployeeRow[]> {
    const response = await authFetch(apiUrl('/manager/employees'));
    return handleResponse<EmployeeRow[]>(response);
  },

  async createEmployee(data: { login: string; password: string; fullName?: string }): Promise<EmployeeRow> {
    const response = await authFetch(apiUrl('/manager/employees'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<EmployeeRow>(response);
  },

  async deleteEmployee(userId: string): Promise<void> {
    const response = await authFetch(apiUrl(`/manager/employees/${userId}`), { method: 'DELETE' });
    await handleResponse(response);
  },

  /** Настроить доп. права сотрудника (выплаты/редактирование анкет). */
  async updateEmployeePermissions(
    userId: string,
    patch: Partial<{ canManagePayouts: boolean; canEditModels: boolean }>,
  ): Promise<EmployeeRow> {
    const response = await authFetch(apiUrl(`/manager/employees/${userId}/permissions`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return handleResponse<EmployeeRow>(response);
  },

  async updateProfile(id: string, data: Partial<CreateProfilePayload>): Promise<Profile> {
    const response = await authFetch(apiUrl(`/profiles/${id}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<Profile>(response);
  },

  async publishProfile(id: string, isPublished: boolean): Promise<Profile> {
    const response = await authFetch(apiUrl(`/profiles/${id}/publish`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isPublished }),
    });
    return handleResponse<Profile>(response);
  },

  /** Админ/модератор: закрепить в «Топ анкеты» / «Новые» или включить бессрочный показ. */
  async setModelFeatured(id: string, patch: { top?: boolean; fresh?: boolean; permanent?: boolean }): Promise<Profile> {
    const response = await authFetch(apiUrl(`/models/${id}/featured`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return handleResponse<Profile>(response);
  },

  // ============================================
  // MEDIA
  // ============================================

  async generatePresignedUrl(data: PresignedUrlData): Promise<PresignedUrlResponse> {
    const response = await authFetch(apiUrl('/profiles/media/presigned'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<PresignedUrlResponse>(response);
  },

  async confirmUpload(
    mediaId: string,
    data: {
      cdnUrl?: string;
      modelId?: string;
      metadata?: any;
      sortOrder?: number;
      isPublicVisible?: boolean;
      albumCategory?: string;
    },
  ): Promise<any> {
    const response = await authFetch(apiUrl(`/profiles/media/${mediaId}/confirm`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  async assignMediaToModel(
    mediaId: string,
    data: { modelId: string; sortOrder: number },
  ): Promise<unknown> {
    const response = await authFetch(apiUrl(`/profiles/media/${mediaId}/assign-to-model`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  async uploadToMinIO(uploadUrl: string, file: File, contentType?: string): Promise<void> {
    const ct =
      (contentType?.trim() || file.type?.trim() || 'application/octet-stream');
    const response = await fetch(publicMediaUrl(uploadUrl), {
      method: 'PUT',
      body: file,
      headers: {
        'Content-Type': ct,
      },
    });

    if (!response.ok) {
      throw new Error('Upload failed');
    }
  },

  /** Есть ли у анкеты доступный relay-канал в Telegram (публично, без авторизации — для disable кнопки). */
  async getModelTelegramAvailability(modelId: string): Promise<{ available: boolean }> {
    const response = await fetch(apiUrl(`/models/${modelId}/telegram-availability`));
    return handleResponse(response);
  },

  /** Одноразовый deep-link на бота для анонимной relay-переписки по анкете. Требует авторизации. */
  async getModelTelegramContactToken(modelId: string): Promise<{ deepLink: string | null }> {
    const response = await authFetch(apiUrl(`/models/${modelId}/telegram-contact-token`), { method: 'POST' });
    return handleResponse(response);
  },

  async setMainPhoto(mediaId: string, modelId: string): Promise<Profile> {
    const response = await authFetch(
      apiUrl(`/profiles/media/${mediaId}/set-main?modelId=${modelId}`),
      { method: 'PUT' },
    );
    return handleResponse<Profile>(response);
  },

  /** Список медиа модели (владелец или staff, JWT). */
  async getProfileMedia(modelId: string): Promise<any[]> {
    const response = await authFetch(apiUrl(`/profiles/models/${modelId}/media`));
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      const msg = (err as ApiError)?.message || `HTTP ${response.status}`;
      throw new Error(Array.isArray(msg) ? msg[0] : String(msg));
    }
    const data = await response.json();
    if (!Array.isArray(data)) return [];
    return data.map((row: any) => {
      const cdn =
        row.cdnUrl ||
        row.cdn_url ||
        row.presignedUrl ||
        row.presigned_url ||
        '';
      return {
        ...row,
        cdnUrl: publicMediaUrl(cdn),
        sortOrder: row.sortOrder ?? row.sort_order ?? 0,
      };
    });
  },

  async getMyMedia(): Promise<any[]> {
    const response = await authFetch(apiUrl('/profiles/media/my'));
    return handleResponse(response);
  },

  async deleteMedia(mediaId: string): Promise<void> {
    const response = await authFetch(apiUrl(`/profiles/media/${mediaId}`), {
      method: 'DELETE',
    });
    if (!response.ok) {
      let message = 'Delete failed';
      try {
        const text = await response.text();
        if (text.trim().startsWith('{')) {
          const error = JSON.parse(text);
          message = error.message || message;
        }
      } catch {
        // non-JSON error
      }
      throw new Error(message);
    }
  },

  async updateMediaVisibility(
    mediaId: string,
    updates: { isPublicVisible?: boolean; albumCategory?: 'portfolio' | 'vip' | 'elite' | 'verified'; sortOrder?: number }
  ): Promise<void> {
    const response = await authFetch(apiUrl(`/media/${mediaId}/visibility`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    return handleResponse(response);
  },

  async bulkUpdateMediaVisibility(
    mediaIds: string[],
    updates: { isPublicVisible?: boolean; albumCategory?: string }
  ): Promise<void> {
    const response = await authFetch(apiUrl('/media/bulk-visibility'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaIds, ...updates }),
    });
    return handleResponse(response);
  },

  async getModerationQueue(): Promise<{
    profiles: unknown[];
    media: unknown[];
    reviews: ModerationReviewItem[];
  }> {
    const response = await authFetch(apiUrl('/models/moderation/queue'));
    return handleResponse(response);
  },

  async moderateReview(reviewId: string, status: 'approved' | 'rejected' | 'pending', reason?: string): Promise<unknown> {
    const response = await authFetch(apiUrl(`/models/moderation/reviews/${reviewId}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status,
        ...(reason?.trim() ? { reason: reason.trim() } : {}),
      }),
    });
    return handleResponse(response);
  },

  async getModerationReviews(params?: {
    status?: 'approved' | 'pending' | 'rejected';
    modelId?: string;
  }): Promise<ModerationReviewItem[]> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.modelId) qs.set('modelId', params.modelId);
    const suffix = qs.size > 0 ? `?${qs.toString()}` : '';
    const response = await authFetch(apiUrl(`/models/moderation/reviews${suffix}`));
    return handleResponse(response);
  },

  async createStaffReview(data: {
    modelId: string;
    authorName?: string;
    text: string;
    publish?: boolean;
  }): Promise<ModerationReviewItem> {
    const response = await authFetch(apiUrl('/models/moderation/reviews'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  async deleteReview(reviewId: string): Promise<{ ok: boolean }> {
    const response = await authFetch(apiUrl(`/models/moderation/reviews/${reviewId}`), {
      method: 'DELETE',
    });
    return handleResponse(response);
  },

  async getManagerApplications(): Promise<unknown[]> {
    const response = await authFetch(apiUrl('/admin/managers/applications'));
    return handleResponse(response);
  },

  async approveManager(userId: string): Promise<unknown> {
    const response = await authFetch(apiUrl(`/admin/managers/${userId}/approve`), { method: 'POST' });
    return handleResponse(response);
  },

  async rejectManager(userId: string, reason?: string): Promise<unknown> {
    const response = await authFetch(apiUrl(`/admin/managers/${userId}/reject`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    return handleResponse(response);
  },

  async moderateProfileVerification(
    profileId: string,
    verificationStatus: 'verified' | 'rejected',
    reason?: string,
    hideContacts?: boolean,
  ): Promise<unknown> {
    const response = await authFetch(apiUrl(`/models/moderation/profiles/${profileId}/verification`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        verificationStatus,
        ...(reason ? { reason } : {}),
        ...(typeof hideContacts === 'boolean' ? { hideContacts } : {}),
      }),
    });
    return handleResponse(response);
  },

  async approveProfileMedia(mediaId: string): Promise<unknown> {
    const response = await authFetch(apiUrl(`/profiles/media/${mediaId}/approve`), {
      method: 'PUT',
    });
    return handleResponse(response);
  },

  async rejectProfileMedia(mediaId: string, moderationReason: string): Promise<unknown> {
    const response = await authFetch(apiUrl(`/profiles/media/${mediaId}/reject`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        moderationStatus: 'rejected' as const,
        moderationReason: moderationReason || 'Content violates guidelines',
      }),
    });
    return handleResponse(response);
  },

  // ============================================
  // MODEL STATS — просмотры/избранное/обращения анкеты
  // ============================================

  /** Статистика анкеты текущей модели/менеджера */
  async getModelStats(): Promise<ModelStats> {
    const response = await authFetch(apiUrl('/models/me/stats'));
    return handleResponse<ModelStats>(response);
  },

  /** Агрегированная статистика по всем моделям, привязанным к текущему менеджеру */
  async getManagerStats(): Promise<ManagerStats> {
    const response = await authFetch(apiUrl('/models/me/manager-stats'));
    return handleResponse<ManagerStats>(response);
  },

  /** Главная админки: финансы, балансы, банк часов, активный показ и очереди (только admin). */
  async getAdminOverview(): Promise<AdminOverview> {
    const response = await authFetch(apiUrl('/admin/overview'));
    return handleResponse<AdminOverview>(response);
  },

  /** Зафиксировать просмотр анкеты — публичный, best-effort (не должен ронять просмотр анкеты). */
  async recordModelView(modelId: string): Promise<void> {
    await fetch(apiUrl(`/models/${modelId}/view`), { method: 'POST' }).catch(() => { });
  },

  /** Одобренные модератором отзывы на анкету (публично). */
  async getModelReviews(modelId: string): Promise<PublicModelReview[]> {
    const r = await fetch(apiUrl(`/reviews/model/${encodeURIComponent(modelId)}`));
    return handleResponse(r);
  },

  /** Средняя оценка и число одобренных отзывов (публично). */
  async getModelReviewStats(modelId: string): Promise<{ avg: number; count: number }> {
    const r = await fetch(apiUrl(`/reviews/model/${encodeURIComponent(modelId)}/stats`));
    return handleResponse(r);
  },

  /** Отправить отзыв на модерацию (публично, без авторизации). */
  async submitModelReview(data: {
    modelId: string;
    authorName?: string;
    rating: number;
    text: string;
  }): Promise<{ ok: boolean; id: string; status: 'pending' }> {
    const r = await fetch(apiUrl('/reviews'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  /** Зафиксировать событие воронки обращения — публичный, best-effort. */
  async recordModelContactEvent(modelId: string, channel: ModelContactChannel): Promise<void> {
    await fetch(apiUrl(`/models/${modelId}/contact-event`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel }),
    }).catch(() => { });
  },

  // ============================================
  // ARTICLES — раздел «Статьи» (публично + admin)
  // ============================================

  /** Опубликованные статьи (карточки) — публично. */
  async getArticles(): Promise<ArticleCard[]> {
    const r = await fetch(apiUrl('/articles'));
    return handleResponse(r);
  },

  /** Опубликованная статья по slug — публично. */
  async getArticleBySlug(slug: string): Promise<ArticleDetail> {
    const r = await fetch(apiUrl(`/articles/slug/${encodeURIComponent(slug)}`));
    return handleResponse(r);
  },

  /** Все статьи, включая черновики (admin/moderator). */
  async getAdminArticles(): Promise<AdminArticle[]> {
    const response = await authFetch(apiUrl('/articles/admin'));
    return handleResponse(response);
  },

  async createArticle(payload: SaveArticlePayload): Promise<AdminArticle> {
    const response = await authFetch(apiUrl('/articles'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleResponse(response);
  },

  async updateArticle(id: string, payload: SaveArticlePayload): Promise<AdminArticle> {
    const response = await authFetch(apiUrl(`/articles/${id}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return handleResponse(response);
  },

  async deleteArticle(id: string): Promise<{ ok: boolean }> {
    const response = await authFetch(apiUrl(`/articles/${id}`), { method: 'DELETE' });
    return handleResponse(response);
  },

  /** Presigned PUT для загрузки обложки статьи в MinIO (staff). */
  async presignArticleImage(data: {
    fileName: string;
    mimeType: string;
    fileSize: number;
  }): Promise<{ uploadUrl: string; storageKey: string; cdnUrl: string; expiresAt: string }> {
    const response = await authFetch(apiUrl('/articles/image-presign'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  async getServerFavorites(): Promise<{ id: string; modelId: string; slug: string; displayName: string; mainPhotoUrl: string | null; createdAt: string }[]> {
    const response = await authFetch(apiUrl('/clients/me/favorites'));
    return handleResponse(response);
  },

  async addServerFavorite(modelId: string): Promise<{ modelId: string }> {
    const response = await authFetch(apiUrl(`/clients/me/favorites/${modelId}`), { method: 'POST' });
    return handleResponse(response);
  },

  async removeServerFavorite(modelId: string): Promise<void> {
    await authFetch(apiUrl(`/clients/me/favorites/${modelId}`), { method: 'DELETE' });
  },

  async getPlatformSettings(): Promise<Record<string, unknown>> {
    const response = await authFetch(apiUrl('/settings'));
    return handleResponse<Record<string, unknown>>(response);
  },

  async savePlatformSettings(data: Record<string, unknown>): Promise<Record<string, unknown>> {
    const response = await authFetch(apiUrl('/settings'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse<Record<string, unknown>>(response);
  },

  async presignPlatformLogo(data: {
    fileName: string;
    mimeType: string;
    fileSize: number;
  }): Promise<{ uploadUrl: string; storageKey: string; cdnUrl: string; expiresAt: string }> {
    const response = await authFetch(apiUrl('/settings/logo-presign'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  // ============================================
  // TELEGRAM — web-first линковка (§Q2)
  // ============================================

  /**
   * Создать одноразовый link-token для привязки Telegram.
   * После получения — фронт открывает deepLink (если не null) и начинает поллить
   * getTelegramStatus(), пока linked=true.
   */
  async createTelegramLinkToken(): Promise<{
    token: string;
    expiresAt: string;
    deepLink: string | null;
  }> {
    const response = await authFetch(apiUrl('/auth/telegram/link-token'), {
      method: 'POST',
    });
    return handleResponse(response);
  },

  /** Статус привязки TG для текущего пользователя (для polling). */
  async getTelegramStatus(): Promise<{
    linked: boolean;
    telegramId: string | null;
    telegramUsername: string | null;
    telegramLinkedAt: string | null;
  }> {
    const response = await authFetch(apiUrl('/users/me/telegram-status'));
    return handleResponse(response);
  },

  /**
   * Отвязать Telegram от текущего пользователя.
   * 400 для TG-only аккаунтов (нет email/password — нельзя оставить без доступа).
   */
  async unlinkTelegram(): Promise<{
    linked: false;
    telegramId: null;
    telegramUsername: null;
    telegramLinkedAt: null;
  }> {
    const response = await authFetch(apiUrl('/users/me/telegram'), {
      method: 'DELETE',
    });
    return handleResponse(response);
  },

  // ── Доп. рабочие Telegram-аккаунты (manager/employee) ──

  /** Создать link-token для ДОПОЛНИТЕЛЬНОГО рабочего Telegram — тот же приём polling, что и основной. */
  async createExtraTelegramLinkToken(): Promise<{ token: string; expiresAt: string; deepLink: string | null }> {
    const response = await authFetch(apiUrl('/auth/telegram/link-extra-token'), { method: 'POST' });
    return handleResponse(response);
  },

  async getExtraTelegramAccounts(): Promise<ExtraTelegramAccount[]> {
    const response = await authFetch(apiUrl('/auth/telegram/extra-accounts'));
    return handleResponse(response);
  },

  async renameExtraTelegramAccount(id: string, label: string | null): Promise<ExtraTelegramAccount> {
    const response = await authFetch(apiUrl(`/auth/telegram/extra-accounts/${id}`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label }),
    });
    return handleResponse(response);
  },

  async deleteExtraTelegramAccount(id: string): Promise<void> {
    const response = await authFetch(apiUrl(`/auth/telegram/extra-accounts/${id}`), { method: 'DELETE' });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error((err as ApiError)?.message ? String((err as ApiError).message) : `HTTP ${response.status}`);
    }
  },

  /**
   * Удалить свой аккаунт (self-service, только role=client). confirmation — логин или email,
   * введённый пользователем для подтверждения. Если есть история бронирований — аккаунт не
   * удаляется физически, а анонимизируется (response.anonymized === true).
   */
  async deleteOwnAccount(confirmation: string): Promise<{ success: true; anonymized: boolean }> {
    const response = await authFetch(apiUrl('/users/me'), {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation }),
    });

    return handleResponse(response);
  },

  /** Список пользователей (Admin only). Включает TG-поля. Опциональный фильтр по роли. */
  async listUsers(role?: string, limit?: number): Promise<Array<{
    id: string;
    email: string;
    role: string;
    status: string;
    lastLogin?: string;
    createdAt: string;
    telegramId?: string | null;
    telegramUsername?: string | null;
    telegramLinkedAt?: string | null;
    login?: string | null;
    recoveryCode?: string | null;
    initialPassword?: string | null;
  }>> {
    const params = new URLSearchParams();
    if (role) params.set('role', role);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    const response = await authFetch(apiUrl(`/users${qs ? `?${qs}` : ''}`));
    return handleResponse(response);
  },

  /** Создать пользователя напрямую (Admin only) — используется для роли moderator. */
  async createUser(data: { login: string; password: string; role?: 'client' | 'model' | 'moderator' | 'articles_moderator' }): Promise<{ id: string; login: string | null; role: string; status: string }> {
    const response = await authFetch(apiUrl('/users'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  /**
   * Удалить пользователя (Admin only). Разрешено только для role=moderator|manager|model|client.
   * Если есть финансовая история — аккаунт анонимизируется вместо физического удаления
   * (response.anonymized === true).
   */
  async deleteUser(id: string): Promise<{ success: true; anonymized: boolean }> {
    const response = await authFetch(apiUrl(`/users/${id}`), { method: 'DELETE' });
    return handleResponse(response);
  },

  /** Сменить роль (Admin only). Только между client/moderator/admin. */
  async updateUserRole(id: string, role: 'client' | 'moderator' | 'articles_moderator' | 'admin'): Promise<unknown> {
    const response = await authFetch(apiUrl(`/users/${id}/role`), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    return handleResponse(response);
  },

  /** Поиск client/model/manager для блокировки (Admin/Moderator only) — без recoveryCode/initialPassword. */
  async searchBlockableUsers(query?: string): Promise<Array<{ id: string; login: string | null; email: string | null; role: string; status: string }>> {
    const response = await authFetch(apiUrl(`/users/blockable${query ? `?query=${encodeURIComponent(query)}` : ''}`));
    return handleResponse(response);
  },

  /** Заблокировать аккаунт (client/model/manager) — Admin/Moderator only. Блокирует вход, модель скрывается из каталога. */
  async blacklistAdd(data: {
    entityType: 'model' | 'client' | 'manager';
    entityId: string;
    reason: BlacklistReason;
    description?: string;
  }): Promise<BlacklistEntry> {
    const response = await authFetch(apiUrl('/blacklist'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  /** Разблокировать по entityId — снимает последнюю активную блокировку (Admin/Moderator only). */
  async blacklistRestore(entityType: 'model' | 'client' | 'manager', entityId: string): Promise<BlacklistEntry> {
    const response = await authFetch(apiUrl('/blacklist/restore-by-entity'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entityType, entityId }),
    });
    return handleResponse(response);
  },

  /** Полная история блокировок для страницы «Чёрный список» (Admin/Moderator only). */
  async blacklistHistory(): Promise<BlacklistHistoryEntry[]> {
    const response = await authFetch(apiUrl('/blacklist/history'));
    return handleResponse(response);
  },

  async getMe(): Promise<{
    sub: string;
    email: string;
    role: string;
    status: string;
    subscriptionTier: 'none' | 'basic' | 'standard' | 'premium';
    fullName?: string | null;
    login?: string | null;
    phone?: string | null;
    telegram: {
      linked: boolean;
      telegramId: string | null;
      telegramUsername: string | null;
      telegramLinkedAt: string | null;
    };
  }> {
    const response = await authFetch(apiUrl('/auth/me'));
    return handleResponse(response);
  },

  async getMyClientProfile(): Promise<{
    id: string;
    userId: string;
    vipTier: 'standard' | 'silver' | 'gold' | 'platinum';
    trustScore: string;
    psychotype: string | null;
    preferences: {
      languages?: string[];
      ageRange?: [number, number];
      physicalTypes?: string[];
      temperament?: string;
    } | null;
    totalBookings: number;
    successfulMeetings: number;
    cancellationRate: string;
    blacklistStatus: 'clear' | 'warning' | 'banned';
    contactTelegram: string | null;
    contactWhatsapp: string | null;
    createdAt: string;
  } | null> {
    const response = await authFetch(apiUrl('/clients/me'));
    if (response.status === 404) return null;
    return handleResponse(response);
  },

  async updateMyClientContacts(data: { contactTelegram?: string; contactWhatsapp?: string }): Promise<{ contactTelegram: string | null; contactWhatsapp: string | null }> {
    const r = await authFetch(apiUrl('/clients/me'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async updateMyProfile(data: { fullName?: string; phone?: string; email?: string }): Promise<{ ok: boolean }> {
    const r = await authFetch(apiUrl('/auth/profile'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async updateMyManagerProfile(data: { phone?: string; telegramContact?: string; contactWhatsapp?: string; companyName?: string }): Promise<{ id: string; phone: string | null; telegramContact: string | null; contactWhatsapp: string | null; companyName: string | null }> {
    const r = await authFetch(apiUrl('/managers/me'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  // ── Messages ──────────────────────────────────────────────────────────────

  async getMessagesUsers(): Promise<{ id: string; fullName: string | null; login: string | null; email: string | null; telegramUsername: string | null; role: string; avatarUrl: string | null; modelDisplayName: string | null }[]> {
    const r = await authFetch(apiUrl('/messages/users'));
    return handleResponse(r);
  },

  /** Быстрые контакты для раздела «Сообщения»: админ поддержки + менеджер (для модели). */
  async getSupportContacts(): Promise<{ adminUserId: string | null; managerUserId: string | null }> {
    const r = await authFetch(apiUrl('/messages/support-contacts'));
    return handleResponse(r);
  },

  async getConversations(): Promise<MessagesConversation[]> {
    const r = await authFetch(apiUrl('/messages/conversations'));
    return handleResponse(r);
  },

  async startConversation(targetUserId: string, modelId?: string): Promise<{ conversationId: string }> {
    const r = await authFetch(apiUrl('/messages/conversations'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(modelId ? { targetUserId, modelId } : { targetUserId }),
    });
    return handleResponse(r);
  },

  async getMessages(conversationId: string, limit = 50): Promise<ChatMessage[]> {
    const r = await authFetch(apiUrl(`/messages/conversations/${conversationId}?limit=${limit}`));
    return handleResponse(r);
  },

  /** REST-отправка сообщения — используется как fallback, если WebSocket ещё не подключился или отвалился. */
  async sendChatMessage(conversationId: string, data: { content?: string; attachmentUrl?: string }): Promise<ChatMessage> {
    const r = await authFetch(apiUrl(`/messages/conversations/${conversationId}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  /** Можно ли показывать кнопку «фото» в этом диалоге (реальная проверка — на бэкенде, см. ChatPanel). */
  async getCanSendPhoto(conversationId: string): Promise<{ allowed: boolean }> {
    const r = await authFetch(apiUrl(`/messages/conversations/${conversationId}/can-send-photo`));
    return handleResponse(r);
  },

  /** Presigned URL для фото в чат — только staff команды анкеты (пилот, см. ChatPanel). */
  async getChatPhotoUploadUrl(
    conversationId: string,
    data: { fileName: string; mimeType: string; fileSize: number },
  ): Promise<{ uploadUrl: string; cdnUrl: string }> {
    const r = await authFetch(apiUrl(`/messages/conversations/${conversationId}/photo-upload-url`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async deleteConversation(conversationId: string): Promise<void> {
    const r = await authFetch(apiUrl(`/messages/conversations/${conversationId}`), { method: 'DELETE' });
    return handleResponse(r);
  },

  /** Общий инбокс менеджера/сотрудника — диалоги по анкетам их команды. */
  async getTeamInbox(): Promise<TeamInboxItem[]> {
    const r = await authFetch(apiUrl('/messages/team-inbox'));
    return handleResponse(r);
  },

  /** Взять диалог в работу — 409, если уже занят другим сотрудником команды. */
  async claimConversation(conversationId: string): Promise<void> {
    const r = await authFetch(apiUrl(`/messages/conversations/${conversationId}/claim`), { method: 'POST' });
    return handleResponse(r);
  },

  /** Отпустить диалог. */
  async releaseConversation(conversationId: string): Promise<void> {
    const r = await authFetch(apiUrl(`/messages/conversations/${conversationId}/release`), { method: 'POST' });
    return handleResponse(r);
  },

  /** Активные Telegram-обращения команды менеджера (§«Написать в Telegram»). */
  async getTelegramTeamInbox(): Promise<TelegramRelayThreadItem[]> {
    const r = await authFetch(apiUrl('/telegram-relay/team-inbox'));
    return handleResponse(r);
  },

  /** Взять Telegram-обращение в работу из веб-панели — 400, если уже взято другим сотрудником. */
  async claimTelegramThread(threadId: string): Promise<void> {
    const r = await authFetch(apiUrl(`/telegram-relay/threads/${threadId}/claim`), { method: 'POST' });
    return handleResponse(r);
  },

  /** Удалить Telegram-обращение из веб-панели (менеджер/сотрудник команды). */
  async deleteTelegramThread(threadId: string): Promise<void> {
    const r = await authFetch(apiUrl(`/telegram-relay/threads/${threadId}`), { method: 'DELETE' });
    return handleResponse(r);
  },

  // --- Массажный режим (отдельная сущность, второй набор контента на тех же URL) ---

  async getMassageMasters(): Promise<MassageMaster[]> {
    const r = await fetch(apiUrl('/massage/masters'), { cache: 'no-store' });
    return handleResponse(r);
  },

  async getMassageMasterBySlug(slug: string): Promise<MassageMaster> {
    const r = await fetch(apiUrl(`/massage/masters/${encodeURIComponent(slug)}`), { cache: 'no-store' });
    return handleResponse(r);
  },

  async getMassagePrograms(masterId: string): Promise<MassageServiceProgram[]> {
    const r = await fetch(apiUrl(`/massage/programs?masterId=${encodeURIComponent(masterId)}`), { cache: 'no-store' });
    return handleResponse(r);
  },

  async createMassageBooking(data: {
    masterId: string;
    name: string;
    contact: string;
    desiredDate?: string;
    comment?: string;
  }): Promise<{ id: string }> {
    const r = await fetch(apiUrl('/massage/bookings'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async createMassageAccessRequest(data: {
    name: string;
    contact: string;
    comment?: string;
  }): Promise<{ id: string }> {
    const r = await fetch(apiUrl('/massage/access-requests'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  // --- Массажный режим: admin (staff-only) ---

  async presignMasterPhoto(data: {
    fileName: string;
    mimeType: string;
    fileSize: number;
  }): Promise<{ uploadUrl: string; storageKey: string; cdnUrl: string; expiresAt: string }> {
    const r = await authFetch(apiUrl('/massage/masters/photo-presign'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async getAllMassageMasters(): Promise<MassageMaster[]> {
    const r = await authFetch(apiUrl('/massage/masters/all'));
    return handleResponse(r);
  },

  async getMassageMasterById(id: string): Promise<MassageMaster> {
    const r = await authFetch(apiUrl(`/massage/masters/id/${id}`));
    return handleResponse(r);
  },

  async createMassageMaster(data: {
    displayName: string;
    slug?: string;
    description?: string;
    priceFrom?: number;
    mainPhotoUrl?: string;
    photoUrls?: string[];
    isPopular?: boolean;
    isPublished?: boolean;
  }): Promise<MassageMaster> {
    const r = await authFetch(apiUrl('/massage/masters'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async updateMassageMaster(id: string, data: Partial<{
    displayName: string;
    slug: string;
    description: string;
    priceFrom: number;
    mainPhotoUrl: string;
    photoUrls: string[];
    availabilityStatus: 'available' | 'busy' | 'unavailable';
    isPopular: boolean;
    isPublished: boolean;
  }>): Promise<MassageMaster> {
    const r = await authFetch(apiUrl(`/massage/masters/${id}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async deleteMassageMaster(id: string): Promise<void> {
    const r = await authFetch(apiUrl(`/massage/masters/${id}`), { method: 'DELETE' });
    return handleResponse(r);
  },

  async createMassageProgram(data: {
    masterId: string;
    name: string;
    description?: string;
    price: number;
    durationMinutes?: number;
    sortOrder?: number;
  }): Promise<MassageServiceProgram> {
    const r = await authFetch(apiUrl('/massage/programs'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async updateMassageProgram(id: string, data: Partial<{
    name: string;
    description: string;
    price: number;
    durationMinutes: number;
    sortOrder: number;
  }>): Promise<MassageServiceProgram> {
    const r = await authFetch(apiUrl(`/massage/programs/${id}`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async deleteMassageProgram(id: string): Promise<void> {
    const r = await authFetch(apiUrl(`/massage/programs/${id}`), { method: 'DELETE' });
    return handleResponse(r);
  },

  async getMassageBookingsAdmin(): Promise<(MassageBooking)[]> {
    const r = await authFetch(apiUrl('/massage/bookings'));
    return handleResponse(r);
  },

  async getMassageAccessRequestsAdmin(): Promise<MassageAccessRequest[]> {
    const r = await authFetch(apiUrl('/massage/access-requests'));
    return handleResponse(r);
  },

  async getMassageSettingsAdmin(): Promise<MassageSettingsAdmin> {
    const r = await authFetch(apiUrl('/massage/settings'));
    return handleResponse(r);
  },

  async saveMassageSettingsAdmin(data: Partial<{
    enabled: boolean;
    catalogMode: 'open' | 'closed';
    siteName: string;
    landingMode: 'main' | 'massage';
  }>): Promise<MassageSettingsAdmin> {
    const r = await authFetch(apiUrl('/massage/settings'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return handleResponse(r);
  },

  async logoutAllDevices(): Promise<{ message: string }> {
    const r = await authFetch(apiUrl('/auth/logout-all'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })

    return handleResponse(r);
  },

  /** Перевыпустить код восстановления (нужен текущий пароль) — старый код после этого не действует. */
  async regenerateRecoveryCode(password: string): Promise<{ recoveryCode: string }> {
    const r = await authFetch(apiUrl('/auth/recovery-code/regenerate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    return handleResponse(r);
  },

  async getMyWallet(): Promise<ModelWallet> {
    const r = await authFetch(apiUrl('/model/wallet'));
    return handleResponse<ModelWallet>(r);
  },

  async createWalletTopup(amountKopecks: number): Promise<{
    topupId: string;
    paymentUrl?: string;
    simulationAvailable: boolean;
  }> {
    const r = await authFetch(apiUrl('/model/wallet/topup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountKopecks }),
    });
    return handleResponse(r);
  },

  async simulateWalletTopup(topupId: string): Promise<ModelWallet> {
    const r = await authFetch(apiUrl('/model/wallet/dev/simulate-topup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topupId }),
    });
    return handleResponse<ModelWallet>(r);
  },

  async getMyPlacement(): Promise<PlacementOverview> {
    const r = await authFetch(apiUrl('/model/placement'));
    return handleResponse<PlacementOverview>(r);
  },

  async checkoutPlacementPackage(days: 3 | 7 | 30, dates: string[]): Promise<PlacementPackageCheckoutResult> {
    const r = await authFetch(apiUrl('/model/placement/packages/checkout'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ days, dates }),
    });
    return handleResponse<PlacementPackageCheckoutResult>(r);
  },

  async simulatePlacementPackageOrder(orderId: string): Promise<PlacementOverview> {
    const r = await authFetch(apiUrl(`/model/placement/packages/${encodeURIComponent(orderId)}/simulate`), {
      method: 'POST',
    });
    return handleResponse<PlacementOverview>(r);
  },

  async reschedulePlacementSlot(slotId: string, date: string): Promise<PlacementOverview> {
    const r = await authFetch(apiUrl(`/model/placement/slots/${encodeURIComponent(slotId)}/reschedule`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date }),
    });
    return handleResponse<PlacementOverview>(r);
  },

  async quotePlacement(selection: PlacementSelection): Promise<PlacementQuote> {
    const r = await authFetch(apiUrl('/model/placement/quote'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
    });
    return handleResponse<PlacementQuote>(r);
  },

  async purchasePlacement(selection: PlacementSelection): Promise<PlacementOverview> {
    const r = await authFetch(apiUrl('/model/placement/purchase'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
    });
    return handleResponse<PlacementOverview>(r);
  },

  async purchaseHourPackage(): Promise<PlacementOverview> {
    const r = await authFetch(apiUrl('/model/placement/hour-package'), {
      method: 'POST',
    });
    return handleResponse<PlacementOverview>(r);
  },

  async getMyBoosts(): Promise<BoostOverview> {
    const r = await authFetch(apiUrl('/model/boosts'));
    return handleResponse<BoostOverview>(r);
  },

  async purchaseBoost(selection: BoostPurchaseSelection): Promise<BoostPurchaseResult> {
    const r = await authFetch(apiUrl('/model/boosts/purchase'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
    });
    return handleResponse<BoostPurchaseResult>(r);
  },
};

export interface WalletTopupPreset {
  amountKopecks: number;
  bonusKopecks: number;
}

export interface WalletTransactionItem {
  id: string;
  type: 'topup' | 'bonus' | 'placement_charge' | 'hour_package_purchase' | 'hour_allocation' | 'boost_charge' | 'adjustment';
  amountKopecks: number;
  balanceAfterKopecks: number;
  hourDelta: number;
  description: string;
  createdAt: string;
}

export interface WalletTopupItem {
  id: string;
  orderId: string;
  amountKopecks: number;
  bonusKopecks: number;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded' | 'refund_pending';
  paymentUrl: string | null;
  createdAt: string;
}

export interface ModelWallet {
  balanceKopecks: number;
  hourBalance: number;
  bonusGrid: WalletTopupPreset[];
  simulationEnabled: boolean;
  refundReviewPending: boolean;
  recentTopups: WalletTopupItem[];
  transactions: WalletTransactionItem[];
}

export type PlacementKind = 'day' | 'hour';

export interface PlacementSelection {
  kind: PlacementKind;
  dates?: string[];
  hours?: string[];
}

export interface PlacementSlotItem {
  id: string;
  kind: PlacementKind;
  startsAt: string;
  endsAt: string;
  priceKopecks: number;
}

export interface PlacementQuote {
  kind: PlacementKind;
  isPremium: boolean;
  unitPriceKopecks: number;
  requestedCount: number;
  newSlotsCount: number;
  alreadyPaidCount: number;
  creditKopecks: number;
  totalKopecks: number;
  /** Сколько часов банка спишется за выбранные часы (Премиум ×2 = 2 ч банка за 1 ч показа). */
  totalHours: number;
  balanceKopecks: number;
  hourBalance: number;
  enoughBalance: boolean;
  enoughHours: boolean;
}

export interface PlacementPackageOption {
  days: 3 | 7 | 30;
  priceKopecks: number;
}

export interface PlacementPackageOrder {
  id: string;
  amountKopecks: number;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded' | 'refund_pending';
  paymentUrl: string | null;
  packageDays: number;
  dates: string[];
  conflictDates: string[];
  createdAt: string;
}

export interface PlacementPackageCheckoutResult {
  orderId: string;
  amountKopecks: number;
  paymentUrl?: string;
  simulationAvailable: boolean;
}

export interface PlacementOverview extends PlacementQuote {
  profileId: string;
  verificationStatus: string;
  isPublished: boolean;
  dayPriceKopecks: number;
  hourPackageHours: number;
  hourPackagePriceKopecks: number;
  maxDaysPerPurchase: number;
  maxHoursPerPurchase: number;
  packages: PlacementPackageOption[];
  recentPackageOrders: PlacementPackageOrder[];
  isActiveNow: boolean;
  permanentPlacement?: boolean;
  activeSlotEndsAt: string | null;
  paidThroughAt: string | null;
  upcomingSlots: PlacementSlotItem[];
}

export type BoostTier = 'catalog' | 'home';
export type BoostDurationHours = 3 | 6 | 12;

export interface BoostItem {
  id: string;
  tier: BoostTier;
  durationHours: BoostDurationHours;
  startsAt: string;
  endsAt: string;
  priceKopecks: number;
  createdAt: string;
}

export interface BoostOverview {
  profileId: string;
  balanceKopecks: number;
  placementActive: boolean;
  placementEndsAt: string | null;
  permanentPlacement?: boolean;
  priceGrid: Record<BoostTier, Record<BoostDurationHours, number>>;
  activeBoosts: BoostItem[];
  historyBoosts: BoostItem[];
}

export interface BoostPurchaseSelection {
  tier: BoostTier;
  hours: BoostDurationHours;
}

export interface BoostPurchaseResult {
  boost: BoostItem;
  clampedToPlacement: boolean;
  overview: BoostOverview;
}

export default api;
