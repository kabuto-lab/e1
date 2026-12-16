/**
 * Сопоставление Origin со списком разрешённых источников.
 * Wildcard вида `https://*.ngrok-free.app` работает только при allowWildcards=true
 * (dev-режим) и матчится строго по схеме, порту и суффиксу хоста.
 */
export function isOriginAllowed(
  origin: string | undefined,
  patterns: string[],
  allowWildcards: boolean,
): boolean {
  if (!origin) return false;
  const normalizedOrigin = origin.replace(/\/+$/, '');

  for (const raw of patterns) {
    const pattern = raw.trim().replace(/\/+$/, '');
    if (!pattern) continue;
    if (normalizedOrigin === pattern) return true;
    if (!allowWildcards || !pattern.includes('*')) continue;

    let patternUrl: URL;
    let originUrl: URL;
    try {
      patternUrl = new URL(pattern);
      originUrl = new URL(normalizedOrigin);
    } catch {
      continue;
    }

    if (originUrl.username || originUrl.password) continue;
    if (patternUrl.protocol !== originUrl.protocol || patternUrl.port !== originUrl.port) continue;

    const patternHost = patternUrl.hostname.toLowerCase();
    if (!patternHost.startsWith('*.')) continue;
    const suffix = patternHost.slice(1); // например, '.ngrok-free.app'
    const hostname = originUrl.hostname.toLowerCase();
    if (hostname.endsWith(suffix) && hostname.length > suffix.length) return true;
  }

  return false;
}
