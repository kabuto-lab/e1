import { UnauthorizedException } from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export const SUPPORT_OPERATOR_USERNAME = 'love_manager_msk';
export const SUPPORT_OPERATOR_URL = 'https://mymuseclub.com/support/operator';
export const SUPPORT_OPERATOR_TOKEN_SECONDS = 15 * 60;
const ISSUER = 'mymuse-support';
const AUDIENCE = 'mymuse-support-operator';
const PURPOSE = 'support-operator';
const DECIMAL_ID = /^[1-9][0-9]{0,19}$/;

export type OperatorIdentity = {
  sub: string; revision: string; exp: number; iat: number; displayName: string; username: string;
};

function denied(): never { throw new UnauthorizedException('Доступ оператора истёк. Откройте «Диалоги MyMuse» в Telegram заново.'); }
function equal(left: Buffer, right: Buffer) { return left.length === right.length && timingSafeEqual(left, right); }
function key(token: string) { return createHmac('sha256', token).update('MyMuse/support-operator/bearer/v1').digest(); }

/** Validate signed Telegram data only; initDataUnsafe and client roles are never accepted. */
export function verifySupportInitData(initData: unknown, botToken: string, now = Date.now()) {
  if (typeof initData !== 'string' || !initData || initData.length > 16 * 1024) denied();
  const fields = new Map<string, string>();
  try {
    for (const part of initData.split('&')) {
      const separator = part.indexOf('=');
      if (separator <= 0) denied();
      const name = decodeURIComponent(part.slice(0, separator).replace(/\+/g, ' '));
      const value = decodeURIComponent(part.slice(separator + 1).replace(/\+/g, ' '));
      if (!name || fields.has(name)) denied();
      fields.set(name, value);
    }
  } catch { denied(); }
  const hash = fields.get('hash') ?? '';
  if (!/^[a-f0-9]{64}$/i.test(hash)) denied();
  fields.delete('hash');
  const data = [...fields.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, value]) => `${name}=${value}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  if (!equal(Buffer.from(hash, 'hex'), createHmac('sha256', secret).update(data).digest())) denied();
  const date = fields.get('auth_date') ?? '';
  if (!/^[1-9][0-9]{0,10}$/.test(date)) denied();
  const seconds = Number(date);
  const current = Math.floor(now / 1000);
  if (!Number.isSafeInteger(seconds) || seconds > current || current - seconds > 2 * 60 * 60) denied();
  let user: any;
  try { user = JSON.parse(fields.get('user') ?? ''); } catch { denied(); }
  if (!user || typeof user !== 'object' || Array.isArray(user) || !Number.isSafeInteger(user.id) || user.id <= 0
      || !DECIMAL_ID.test(String(user.id)) || typeof user.username !== 'string'
      || user.username.toLowerCase() !== SUPPORT_OPERATOR_USERNAME || typeof user.first_name !== 'string'
      || user.first_name.length > 128 || /[\u0000-\u001f\u007f]/.test(user.first_name)) denied();
  const last = typeof user.last_name === 'string' && user.last_name.length <= 128 && !/[\u0000-\u001f\u007f]/.test(user.last_name) ? user.last_name : '';
  const displayName = ([user.first_name.trim(), last.trim()].filter(Boolean).join(' ') || '@' + SUPPORT_OPERATOR_USERNAME)
    .slice(0, 120).replace(/[\uD800-\uDBFF]$/, '');
  return { id: String(user.id), username: SUPPORT_OPERATOR_USERNAME, displayName };
}

export function issueSupportOperatorToken(identity: Omit<OperatorIdentity, 'iat' | 'exp'>, botToken: string, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const exp = iat + SUPPORT_OPERATOR_TOKEN_SECONDS;
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ ...identity, iat, exp, iss: ISSUER, aud: AUDIENCE, purpose: PURPOSE, jti: randomUUID() })).toString('base64url');
  const unsigned = `${header}.${payload}`;
  return { accessToken: `${unsigned}.${createHmac('sha256', key(botToken)).update(unsigned).digest('base64url')}`, expiresAt: new Date(exp * 1000).toISOString() };
}

export function verifySupportOperatorToken(value: unknown, botToken: string, now = Date.now()): OperatorIdentity {
  if (typeof value !== 'string' || value.length > 4096 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) denied();
  const [headerPart, payloadPart, signature] = value.slice(7).split('.');
  if (!equal(Buffer.from(signature, 'base64url'), createHmac('sha256', key(botToken)).update(`${headerPart}.${payloadPart}`).digest())) denied();
  let header: any; let payload: any;
  try { header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8')); payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')); } catch { denied(); }
  const seconds = Math.floor(now / 1000);
  if (header?.alg !== 'HS256' || header?.typ !== 'JWT' || payload?.iss !== ISSUER || payload?.aud !== AUDIENCE || payload?.purpose !== PURPOSE
      || !DECIMAL_ID.test(payload.sub ?? '') || !/^[0-9]{1,16}$/.test(payload.revision ?? '')
      || payload.username !== SUPPORT_OPERATOR_USERNAME || typeof payload.displayName !== 'string'
      || !Number.isSafeInteger(payload.iat) || !Number.isSafeInteger(payload.exp) || payload.iat > seconds || payload.exp <= seconds
      || payload.exp - payload.iat !== SUPPORT_OPERATOR_TOKEN_SECONDS) denied();
  return payload;
}
