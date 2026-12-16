import { createHmac, timingSafeEqual } from 'crypto';

/** Срок действия ссылки с токеном просмотра анкеты (`/models/<slug>?t=...`). */
export const VIEW_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 час

function sign(payloadB64: string, secret: string): string {
  return createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

/**
 * Выдаёт stateless-токен доступа к контактам анкеты: подписанные profileId и время истечения (через 1 час).
 * Передаётся в query-параметре `?t=`, не требует ни кук, ни хранения на сервере.
 */
export function signViewToken(profileId: string, secret: string, nowMs = Date.now()): string {
  const payloadB64 = Buffer.from(JSON.stringify({ p: profileId, e: nowMs + VIEW_TOKEN_TTL_MS }), 'utf8').toString('base64url');
  return `${payloadB64}.${sign(payloadB64, secret)}`;
}

/** Проверяет подпись, привязку к конкретной анкете и срок действия токена из `?t=`. */
export function verifyViewToken(token: string | undefined, profileId: string, secret: string, nowMs = Date.now()): boolean {
  if (!token || !secret || token.length > 512) return false;
  try {
    const dot = token.lastIndexOf('.');
    if (dot <= 0) return false;
    const payloadB64 = token.slice(0, dot);
    const signature = token.slice(dot + 1);
    const expected = sign(payloadB64, secret);
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as { p?: unknown; e?: unknown };
    return parsed.p === profileId && typeof parsed.e === 'number' && parsed.e > nowMs;
  } catch {
    return false;
  }
}
