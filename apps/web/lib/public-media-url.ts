const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function getMinioBucket(): string {
  return (process.env.NEXT_PUBLIC_MINIO_BUCKET || 'escort-media').replace(/^\/+|\/+$/g, '');
}

function isLoopbackUrl(u: URL): boolean {
  if (LOOPBACK_HOSTS.has(u.hostname.toLowerCase())) return true;
  try {
    const publicBase = process.env.NEXT_PUBLIC_MINIO_PUBLIC_URL?.trim();
    if (!publicBase) return false;
    const configured = new URL(publicBase);
    return configured.host === u.host && LOOPBACK_HOSTS.has(configured.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * В БД часто лежат cdnUrl вида http://localhost:9000/... или http://127.0.0.1:19004/... (как задал API при загрузке).
 * Браузер пользователя не может ходить на localhost сервера → блокировки и битые картинки (особенно через ngrok).
 * Если задан публичный NEXT_PUBLIC_MINIO_PUBLIC_URL — подменяем хост на него; если хост остаётся loopback,
 * ведём на same-origin прокси /media/* (rewrite в next.config.js). Публичные CDN/доменные URL не меняются.
 */
export function publicMediaUrl(url: string | null | undefined): string {
  if (url == null) return '';
  let s = String(url).trim();
  if (!s) return '';
  const base = process.env.NEXT_PUBLIC_MINIO_PUBLIC_URL?.trim().replace(/\/$/, '');
  if (base) {
    s = s.replace(/^https?:\/\/(localhost|127\.0\.0\.1):9000(?=\/|$)/i, base);
  }
  if (s.startsWith('/media/') || s.startsWith('data:') || s.startsWith('blob:')) return s;
  try {
    const u = new URL(s);
    const prefix = `/${getMinioBucket()}/`;
    if (!u.pathname.startsWith(prefix) || !isLoopbackUrl(u)) return s;
    return `/media/${u.pathname.slice(prefix.length)}${u.search}`;
  } catch {
    return s;
  }
}
