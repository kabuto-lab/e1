import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  formatDateRu,
  formatDateTimeRu,
  formatTimeRu,
  formatMoneyRu,
  mskDateInputValue,
} from './format-date.ts';

const ISO = '2026-12-14T14:30:00.000Z'; // 17:30 МСК, 19:30 Екатеринбург

test('format-date: форматирует в московском часовом поясе независимо от локали сервера', () => {
  assert.equal(formatDateTimeRu(ISO), '14.12.2026, 17:30');
  assert.equal(formatDateRu(ISO), '14 декабря 2026 г.');
  assert.equal(formatDateRu(ISO, { day: 'numeric', month: 'short', year: 'numeric' }), '14 дек. 2026 г.');
  assert.equal(formatTimeRu(ISO), '17:30');
  assert.equal(mskDateInputValue(ISO), '2026-12-14');
  assert.equal(formatMoneyRu(16000), '16\u00a0000');
  assert.equal(formatMoneyRu('5000.00'), '5\u00a0000');
});

test('format-date: граница суток — 23:30 UTC и 04:30 следующего дня в Екатеринбурге дают один день МСК', () => {
  const lateUtc = '2026-12-14T23:30:00.000Z'; // 15 декабря 02:30 МСК, 15 декабря 04:30 YEKT
  assert.equal(formatDateRu(lateUtc), '15 декабря 2026 г.');
  assert.equal(mskDateInputValue(lateUtc), '2026-12-15');
});

test('format-date: пустые и битые даты не ломают рендер', () => {
  assert.equal(formatDateRu(null), '');
  assert.equal(formatDateTimeRu('not-a-date', undefined), '');
  assert.equal(formatDateTimeRu('not-a-date', undefined), '');
  assert.equal(formatTimeRu(undefined), '');
});

test('SSR-гидрация: вывод идентичен в TZ=UTC и TZ=Asia/Yekaterinburg (и без явного timeZone расходится)', () => {
  const script = `
    import('./apps/web/lib/format-date.ts').then((m) => {
      const iso = '${ISO}';
      const late = '2026-12-14T23:30:00.000Z';
      const safe = JSON.stringify([
        m.formatDateTimeRu(iso),
        m.formatDateRu(iso),
        m.formatTimeRu(iso),
        m.formatDateRu(late),
        m.mskDateInputValue(late),
        m.formatMoneyRu(16000),
      ]);
      const raw = JSON.stringify([
        new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        new Date(late).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }),
      ]);
      process.stdout.write(JSON.stringify({ safe, raw }));
    });
  `;
  const run = (tz: string) =>
    JSON.parse(
      execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', script], {
        cwd: new URL('../../../', import.meta.url).pathname,
        env: { ...process.env, TZ: tz },
        encoding: 'utf8',
      }),
    ) as { safe: string; raw: string };

  const utc = run('UTC');
  const yekt = run('Asia/Yekaterinburg');
  assert.equal(utc.safe, yekt.safe, 'Безопасные форматтеры обязаны давать одинаковый HTML в любой таймзоне');
  assert.notEqual(utc.raw, yekt.raw, 'Контроль: сырые toLocale* без timeZone действительно различаются между таймзонами');
});
