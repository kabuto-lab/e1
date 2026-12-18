/** @type {import('next').NextConfig} */
const path = require('path');
const isWin = process.platform === 'win32';
// Set NEXT_STANDALONE=1 in Docker build to enable minimal standalone output
const isDocker = process.env.NEXT_STANDALONE === '1';

// Разрешить next/image грузить картинки с публичного домена MinIO (иначе — "hostname not
// configured" и битые картинки в проде на любом домене, не попавшем в статический список ниже).
let minioPublicPattern = null;
try {
  const minioPublicUrl = process.env.NEXT_PUBLIC_MINIO_PUBLIC_URL?.trim();
  if (minioPublicUrl) {
    const u = new URL(minioPublicUrl);
    minioPublicPattern = {
      protocol: u.protocol.replace(':', ''),
      hostname: u.hostname,
      ...(u.port ? { port: u.port } : {}),
      pathname: '/**',
    };
  }
} catch {
  // Некорректный URL в env — просто не добавляем паттерн, остальной конфиг не ломаем.
}

/**
 * Dev-прокси /api/* → Nest. Явный API_PROXY_UPSTREAM имеет приоритет; иначе берём PORT
 * из корневого .env монорепо (Next читает только apps/web/.env*), чтобы локальный
 * `npm run dev:apps` не проксировал запросы на чужой сервис на :3000.
 */
function resolveDevApiUpstream() {
  if (process.env.API_PROXY_UPSTREAM?.trim()) {
    return process.env.API_PROXY_UPSTREAM.trim().replace(/\/$/, '');
  }
  try {
    const fs = require('fs');
    const rootEnv = fs.readFileSync(path.join(__dirname, '../../.env'), 'utf8');
    const match = rootEnv.match(/^(?:API_PORT|PORT)\s*=\s*["']?(\d+)["']?\s*(?:#.*)?$/m);
    if (match) return `http://127.0.0.1:${match[1]}`;
  } catch {
    // Корневого .env нет — используем стандартный порт Nest по умолчанию.
  }
  return 'http://127.0.0.1:3000';
}

/**
 * Same-origin прокси `/media/*` → MinIO бакет. В БД cdn_url хранится как
 * http://127.0.0.1:19004/<bucket>/... — через ngrok/с телефона 127.0.0.1 указывает
 * на устройство клиента, а HTTPS-страница блокирует http-картинки. Фронт переписывает
 * такие ссылки на `/media/...`, а Next проксирует их на локальный MinIO.
 */
function resolveMediaProxy() {
  const bucket = (process.env.MINIO_BUCKET || 'escort-media').replace(/^\/+|\/+$/g, '');
  if (process.env.MINIO_PROXY_UPSTREAM?.trim()) {
    return `${process.env.MINIO_PROXY_UPSTREAM.trim().replace(/\/$/, '')}/${bucket}`;
  }
  try {
    const fs = require('fs');
    const rootEnv = fs.readFileSync(path.join(__dirname, '../../.env'), 'utf8');
    const envBucket = rootEnv.match(/^MINIO_BUCKET\s*=\s*["']?([^"'\r\n]+)["']?\s*(?:#.*)?$/m)?.[1]?.trim();
    const endpoint =
      rootEnv.match(/^MINIO_ENDPOINT\s*=\s*["']?([^"'\r\n]+)["']?\s*(?:#.*)?$/m)?.[1]?.trim() ||
      '127.0.0.1:19004';
    const base = /^https?:\/\//i.test(endpoint) ? endpoint : `http://${endpoint}`;
    return `${base.replace(/\/$/, '')}/${(envBucket || bucket).replace(/^\/+|\/+$/g, '')}`;
  } catch {
    return `http://127.0.0.1:19004/${bucket}`;
  }
}

const nextConfig = {
  reactStrictMode: true,
  // Линт запускается отдельно (npm run lint); сборку/деплой он не блокирует, как и до появления eslint.config.mjs.
  eslint: { ignoreDuringBuilds: true },
  // Workaround for Next.js monorepo devtools/runtime manifest instability on Windows.
  // Disables dev indicator/devtools launcher that triggers segment-explorer module lookups.
  devIndicators: false,
  // Dev-only: доступ к dev-серверу через ngrok-туннель (иначе Next 15 блокирует /_next/* и HMR).
  ...(process.env.NODE_ENV !== 'production'
    ? { allowedDevOrigins: ['*.ngrok-free.app', '*.ngrok.app'] }
    : {}),
  /** Чтобы <img crossOrigin> / WebGL могли читать ответы прокси картинок в Chromium. */
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self)' },
        ],
      },
      {
        source: '/pic-proxy/:path*',
        headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
      },
      {
        source: '/img-proxy/:path*',
        headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
      },
      {
        source: '/media/:path*',
        headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
      },
      /* Юридические документы — читать в браузере, а не скачивать: без download в ссылке
         браузер может всё равно скачать PDF (настройка браузера/прокси), поэтому явно inline. */
      {
        source: '/legal/:path*',
        headers: [
          { key: 'Content-Type', value: 'application/pdf' },
          { key: 'Content-Disposition', value: 'inline' },
        ],
      },
    ];
  },
  // Windows: native build workers (SWC / webpack child) sometimes crash with 0xC0000005 (3221225477).
  ...(isWin
    ? {
        experimental: {
          cpus: 1,
          webpackBuildWorker: false,
          parallelServerCompiles: false,
          parallelServerBuildTraces: false,
        },
      }
    : isDocker
    ? {
        // Trace deps from monorepo root so standalone output includes hoisted node_modules
        experimental: { outputFileTracingRoot: path.join(__dirname, '../../') },
      }
    : {}),
  // Docker: produce minimal self-contained .next/standalone bundle
  ...(isDocker ? { output: 'standalone' } : {}),
  async redirects() {
    return [
      // Каталог живёт на главной (`/#catalog`); старые ссылки /models?city=... ведут туда же с сохранением query.
      { source: '/models', destination: '/#catalog', permanent: true },
    ];
  },
  async rewrites() {
    /** Same-origin прокси для внешних картинок (WebGL + crossOrigin, старые URL в localStorage). */
    const picProxy = { source: '/pic-proxy/:path*', destination: 'https://picsum.photos/:path*' };
    const unsplashProxy = { source: '/img-proxy/:path*', destination: 'https://images.unsplash.com/:path*' };
    const mediaProxy = { source: '/media/:path*', destination: `${resolveMediaProxy()}/:path*` };
    const imageProxies = [picProxy, unsplashProxy, mediaProxy];

    // Браузер ходит на API напрямую — прокси не нужен (нужен CORS на Nest).
    if (process.env.NEXT_PUBLIC_API_URL?.trim()) {
      return imageProxies;
    }
    // На Vercel проксировать на 127.0.0.1 бессмысленно — задаётся NEXT_PUBLIC_API_URL.
    if (process.env.VERCEL === '1') {
      return imageProxies;
    }
    const upstream = resolveDevApiUpstream();
    // afterFiles: сначала срабатывают явные Route Handlers (app/api/.../route.ts), остальное /api/* — на Nest.
    // beforeFiles для /api/* перехватывал бы всё до файловой системы и ломал app/api/contact/message.
    return {
      beforeFiles: imageProxies,
      afterFiles: [{ source: '/api/:path*', destination: `${upstream}/:path*` }],
    };
  },
  env: {
    API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000',
  },
  // Windows: filesystem webpack cache often races (ENOENT rename, missing chunks → 500). Memory cache is slower but stable.
  ...(isWin && process.env.NODE_ENV === 'development'
    ? {
        webpack: (config) => {
          config.cache = { type: 'memory' };
          return config;
        },
      }
    : {}),
  images: {
    remotePatterns: [
      {
        protocol: 'http',
        hostname: 'localhost',
        port: '3000',
        pathname: '/**',
      },
      {
        protocol: 'http',
        hostname: 'localhost',
        port: '3001',
        pathname: '/**',
      },
      {
        protocol: 'http',
        hostname: 'localhost',
        port: '9000',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
      {
        protocol: 'http',
        hostname: '45.9.40.37',
        port: '9000',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'minio.examplesite.xyz',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'mymuseclub.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'www.mymuseclub.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'xn--h1akcbgbgai7cyd.xn--p1ai',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'www.xn--h1akcbgbgai7cyd.xn--p1ai',
        pathname: '/**',
      },
      ...(minioPublicPattern ? [minioPublicPattern] : []),
    ],
    // Встроенный оптимизатор Next 15.x падает с unhandledRejection «LRUCache: calculateSize
    // returned 0» на части ответов (подтверждено в проде на /escort-media/uploads/*.jpg) —
    // ронял весь процесс escort-web в цикл рестартов. Картинки уже приемлемого размера из
    // MinIO/CDN — выключаем оптимизацию целиком вместо точечных unoptimized на каждом источнике.
    unoptimized: true,
  },
}

// Keep immutable application code read-only under the dedicated web UID.
nextConfig.experimental = { ...nextConfig.experimental, isrFlushToDisk: false };

module.exports = nextConfig
