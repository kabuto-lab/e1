/**
 * Регрессионный тест против React hydration mismatch из-за таймзон и локали.
 *
 * Правило: в apps/web/app и apps/web/components запрещены прямые вызовы
 * `*.toLocaleString(...)`, `*.toLocaleDateString(...)`, `*.toLocaleTimeString(...)`
 * без явного `timeZone:` в опциях. Даты/время форматируем через `@/lib/format-date`
 * (`PLATFORM_TIME_ZONE = 'Europe/Moscow'`), суммы — через `formatMoneyRu` / `formatPrice`.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const { join, relative } = require('node:path');

const ROOT = join(__dirname, '..');
const WEB_DIRS = [join(ROOT, 'apps/web/app'), join(ROOT, 'apps/web/components')];

function collectFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\.(ts|tsx|mts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** Вырезает аргументы вызова от открывающей скобки до парной закрывающей (учитывая строки и шаблоны). */
function extractCallArgs(source, openParenIdx) {
  let depth = 0;
  let quote = null;
  for (let i = openParenIdx; i < source.length; i++) {
    const ch = source[i];
    const prev = source[i - 1];
    if (quote) {
      if (ch === quote && prev !== '\\') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return source.slice(openParenIdx + 1, i);
    }
  }
  return source.slice(openParenIdx + 1);
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

test('timezone-hydration: все вызовы Date#toLocale* в web-приложении задают явный timeZone', () => {
  const offenders = [];
  const callRe = /\.(toLocaleString|toLocaleDateString|toLocaleTimeString)\s*\(/g;

  for (const dir of WEB_DIRS) {
    for (const file of collectFiles(dir)) {
      const rel = relative(ROOT, file);
      if (rel.startsWith('apps/web/app/qa/')) continue; // дев-инструмент QA-раннера, не рендерится пользователям
      const raw = readFileSync(file, 'utf8');
      if (!/toLocale(String|DateString|TimeString)/.test(raw)) continue;
      const source = stripComments(raw);
      let match;
      while ((match = callRe.exec(source)) !== null) {
        const openParenIdx = match.index + match[0].lastIndexOf('(');
        const args = extractCallArgs(source, openParenIdx);
        if (!/\btimeZone\s*:/.test(args)) {
          const line = source.slice(0, match.index).split('\n').length;
          offenders.push(`${rel}:${line} → ${match[1]} без timeZone`);
        }
      }
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `Найдены форматирования дат/времени без явного timeZone (приведёт к SSR/CSR hydration mismatch):\n${offenders.join('\n')}`,
  );
});

test('timezone-hydration: суммы в дашборде форматируются с явной локалью ru-RU или через formatMoneyRu', () => {
  const offenders = [];
  const moneyRe = /(?:rateHourly|rateOvernight|priceFrom|price)\.toLocaleString\(\s*\)/g;
  for (const dir of WEB_DIRS) {
    for (const file of collectFiles(dir)) {
      const rel = relative(ROOT, file);
      if (rel.startsWith('apps/web/app/qa/')) continue;
      const source = stripComments(readFileSync(file, 'utf8'));
      let match;
      while ((match = moneyRe.exec(source)) !== null) {
        const line = source.slice(0, match.index).split('\n').length;
        offenders.push(`${rel}:${line} → ${match[0]}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `toLocaleString() без локали на сервере даёт en-US (16,000 вместо 16 000):\n${offenders.join('\n')}`);
});
