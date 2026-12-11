import { authFetch } from '@/lib/api-client';
import { apiUrl } from '@/lib/api-url';
import type { SupportMessage, SupportSendAttempt } from '@/lib/support-chat-api';

export interface StaffSupportThread {
  id: string;
  visitorName: string | null;
  displayName: string;
  lastMessage: SupportMessage | null;
  updatedAt: string;
  unreadCount: number;
}

export interface StaffThreadPage {
  items: StaffSupportThread[];
  nextCursor: string | null;
}

export interface StaffTranscriptPage {
  thread: StaffSupportThread;
  messages: SupportMessage[];
  nextBefore: string | null;
}

async function parse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = (data as { message?: string | string[] }).message;
    throw new Error(Array.isArray(message) ? message[0] : message || `HTTP ${response.status}`);
  }
  return data as T;
}

export const supportStaffApi = {
  async threads(limit = 30, cursor?: string | null, q?: string): Promise<StaffThreadPage> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    if (q?.trim()) params.set('q', q.trim());
    return parse<StaffThreadPage>(await authFetch(apiUrl(`/support-chat/staff/threads?${params.toString()}`)));
  },

  async history(threadId: string, before?: string | null, limit = 50): Promise<StaffTranscriptPage> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) params.set('before', before);
    return parse<StaffTranscriptPage>(await authFetch(apiUrl(`/support-chat/staff/threads/${encodeURIComponent(threadId)}/messages?${params.toString()}`)));
  },

  async send(threadId: string, attempt: SupportSendAttempt): Promise<{ message: SupportMessage }> {
    return parse<{ message: SupportMessage }>(await authFetch(apiUrl(`/support-chat/staff/threads/${encodeURIComponent(threadId)}/messages`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(attempt),
    }));
  },

  async markRead(threadId: string, messageIds: string[]): Promise<{ unreadCount: number }> {
    return parse<{ unreadCount: number }>(await authFetch(apiUrl(`/support-chat/staff/threads/${encodeURIComponent(threadId)}/read`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageIds }),
    }));
  },

  async unreadCount(): Promise<{ count: number }> {
    return parse<{ count: number }>(await authFetch(apiUrl('/support-chat/staff/unread-count')));
  },
};
