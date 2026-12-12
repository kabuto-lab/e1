import { createHash, timingSafeEqual } from 'crypto';

/**
 * Подпись запросов и уведомлений T-Bank EACQ:
 * берутся все скалярные поля верхнего уровня (кроме Token, вложенных объектов и массивов),
 * добавляется Password, ключи сортируются по алфавиту, значения склеиваются без разделителей → SHA-256 hex.
 */
export function createTbankToken(payload: Record<string, unknown>, password: string): string {
  const flat: Record<string, unknown> = { Password: password };
  for (const [key, value] of Object.entries(payload)) {
    if (key === 'Token' || key === 'Password' || value === null || value === undefined) continue;
    if (typeof value === 'object') continue;
    flat[key] = value;
  }
  const concatenated = Object.keys(flat)
    .sort()
    .map((key) => String(flat[key]))
    .join('');
  return createHash('sha256').update(concatenated, 'utf8').digest('hex');
}

export function verifyTbankToken(payload: Record<string, unknown>, password: string): boolean {
  const received = typeof payload.Token === 'string' ? payload.Token.toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(received)) return false;
  const expected = createTbankToken(payload, password);
  return timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(expected, 'hex'));
}
