#!/usr/bin/env node
/**
 * Headless-прогон браузерного QA-раннера (/qa?autorun=1) в реальном Chromium.
 *
 * Не требует добавления зависимостей в проект: ищет playwright-core в node_modules,
 * глобальном npm или кэше npx; браузер — из стандартного кэша Playwright (или CHANNEL=chrome).
 *
 * Запуск (при поднятых Web :3001 и API :3100):
 *   node scripts/e2e-browser.mjs [WEB_BASE_URL]
 *   QA_GROUP=guest node scripts/e2e-browser.mjs   # только одна группа (smoke|guest|model|admin|negative)
 *   QA_STEPS=S8,A-10 node scripts/e2e-browser.mjs # только перечисленные шаги
 */
import { createRequire } from 'node:module';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB = (process.argv[2] || process.env.E2E_WEB_URL || 'http://localhost:3001').replace(/\/+$/, '');
const GROUP = process.env.QA_GROUP || '';
const STEPS = process.env.QA_STEPS || '';
const TIMEOUT_MS = Number(process.env.QA_TIMEOUT_MS || 300_000);

async function loadPlaywright() {
  const candidates = ['playwright-core', 'playwright'];
  try {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    candidates.push(join(globalRoot, 'playwright-core'));
  } catch { /* npm недоступен */ }
  const npxCache = join(homedir(), '.npm', '_npx');
  if (existsSync(npxCache)) {
    for (const dir of readdirSync(npxCache)) {
      candidates.push(join(npxCache, dir, 'node_modules', 'playwright-core'));
    }
  }
  for (const spec of candidates) {
    try {
      const mod = spec.startsWith('/')
        ? await import(pathToFileURL(join(spec, 'index.js')).href)
        : await import(spec);
      if (mod?.chromium) return mod;
      if (mod?.default?.chromium) return mod.default;
    } catch { /* пробуем следующий путь */ }
  }
  throw new Error('playwright-core не найден. Установите глобально (npm i -g playwright-core) или задайте PLAYWRIGHT_BROWSERS_PATH.');
}

async function main() {
  const { chromium } = await loadPlaywright();
  const url = `${WEB}/qa?autorun=1${GROUP ? `&group=${encodeURIComponent(GROUP)}` : ''}${STEPS ? `&steps=${encodeURIComponent(STEPS)}` : ''}`;
  console.log(`E2E Browser QA Runner → ${url}`);

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch {
    // Fallback на установленный Google Chrome, если ревизия chromium из кэша не совпала
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  }

  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    locale: 'ru-RU',
    permissions: ['clipboard-read', 'clipboard-write'],
    colorScheme: 'dark',
  });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(String(err.message ?? err)));

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const progress = setInterval(async () => {
      try {
        const cur = await page.evaluate(() => ({
          running: document.querySelector('[data-qa-runner] .animate-spin')?.parentElement?.parentElement?.textContent?.trim(),
          done: !!window.__QA_RESULT__,
          lastLogs: Array.from(document.querySelectorAll('[data-qa-runner] aside .font-mono > div')).slice(-3).map((d) => d.textContent),
        }));
        if (!cur.done) console.log('  …', cur.running ?? '', '|', cur.lastLogs.join(' // '));
      } catch { /* navigating */ }
    }, 15_000);
    try {
      await page.waitForFunction(() => window.__QA_DONE__ === true || !!window.__QA_RESULT__, null, { timeout: TIMEOUT_MS });
    } finally {
      clearInterval(progress);
    }
    const summary = await page.evaluate(() => window.__QA_RESULT__);

    const groups = [
      ['smoke', 'Смоук'],
      ['guest', 'Гость'],
      ['model', 'Модель'],
      ['admin', 'Админ'],
      ['negative', 'Негатив'],
    ];
    for (const [id, label] of groups) {
      const items = summary.results.filter((r) => r.id.startsWith(id === 'smoke' ? 'S' : id === 'guest' ? 'G' : id === 'model' ? 'M' : id === 'admin' ? 'A' : 'N'));
      if (!items.length) continue;
      const ok = items.filter((r) => r.status === 'passed').length;
      console.log(`\n${label}: ${ok}/${items.length}`);
      for (const r of items) {
        if (r.status === 'passed') console.log(`  ✓ ${r.id} (${r.durationMs} мс)`);
        else console.error(`  ✗ ${r.id} — ${r.error}`);
      }
    }

    console.log(`\nИтог браузерного прогона: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped (runId=${summary.state?.runId})`);
    if (consoleErrors.length) {
      console.log(`Ошибки страницы раннера (pageerror): ${consoleErrors.length}`);
      for (const e of consoleErrors.slice(0, 5)) console.error('  !', e);
    }

    const outDir = join(__dirname, '..', '.dsh-artifacts');
    mkdirSync(outDir, { recursive: true });
    const shot = join(outDir, 'qa-runner-result.png');
    await page.screenshot({ path: shot, fullPage: false });
    console.log(`Скриншот отчёта: ${shot}`);

    if (summary.failed > 0 || summary.skipped > 0) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('E2E browser fatal:', err);
  process.exit(1);
});
