import { authFetch, type ReviewRecord } from './api-client';
import { apiUrl } from './api-url';
import type { ReviewCatalog } from './agency-reviews';

export interface AgencyReviewInput {
  authorName: string;
  rating: number;
  comment?: string;
  characteristics?: string[];
  reviewDate: string;
}

async function responseJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message;
    throw new Error(typeof message === 'string' ? message : `Ошибка запроса: ${response.status}`);
  }
  // Пустое тело — успех без данных: 204, а также 200 от Nest, когда хендлер ничего не возвращает
  // (например, DELETE /reviews/:id). response.json() на пустом теле бросает «Unexpected end of JSON input».
  const text = await response.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

/** Compose the existing protected auth/refresh transport without changing its contract. */
export const agencyReviewsApi = {
  async getPublicModelReviews(modelId: string, limit = 20): Promise<ReviewCatalog> {
    return responseJson(await fetch(apiUrl(`/reviews/public/model/${encodeURIComponent(modelId)}?limit=${limit}`)));
  },
  async getStaffModelReviews(modelId: string, limit = 50): Promise<ReviewCatalog | null> {
    const response = await authFetch(apiUrl(`/reviews/staff/model/${encodeURIComponent(modelId)}?limit=${limit}`), { cache: 'no-store' });
    if (response.status === 401 || response.status === 403) return null;
    return responseJson(response);
  },
  async createStaffReview(data: AgencyReviewInput & { modelId: string }): Promise<ReviewRecord> {
    return responseJson(await authFetch(apiUrl('/reviews/staff'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    }));
  },
  async updateStaffReview(id: string, data: Partial<AgencyReviewInput>): Promise<ReviewRecord> {
    return responseJson(await authFetch(apiUrl(`/reviews/staff/${encodeURIComponent(id)}`), {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    }));
  },
  async deleteReview(id: string): Promise<void> {
    await responseJson(await authFetch(apiUrl(`/reviews/${encodeURIComponent(id)}`), { method: 'DELETE' }));
  },
};
