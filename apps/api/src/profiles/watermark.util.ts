/**
 * Водяной знак «MY MUSE» на публичных фото моделей — накладывается после того, как файл уже
 * загружен в MinIO напрямую по presigned-ссылке (см. ProfilesService.confirmUpload,
 * единственная точка, где API вообще узнаёт о готовом файле).
 *
 * Позиция/размер (согласовано с пользователем): крупный полупрозрачный белый логотип «MY MUSE»
 * (Unbounded Bold, капс, как в шапке сайта) ровно по центру превью — не срезается кропом 3:4
 * в каталоге и хорошо заметен в кадре. Все размеры — в долях от ширины/высоты самого фото,
 * чтобы одинаково смотрелось на разных разрешениях и пропорциях кадра.
 */

import { WATERMARK_WORDMARK } from './watermark-wordmark';

// Sharp 0.35 declares the factory as a default export; runtime remains CommonJS.
const sharp = require('sharp') as typeof import('sharp').default;

const MIN_FONT_SIZE = 16;

export function buildWatermarkSvg(width: number, height: number): string {
  const fontSize = Math.max(MIN_FONT_SIZE, Math.round(width * 0.11));
  const textX = Math.round(width * 0.5);
  const textY = Math.round(height * 0.5);
  const scale = fontSize / WATERMARK_WORDMARK.upm;
  // Толщина обводки в единицах контура — чтобы на любом разрешении оставалась ~1.2 px.
  const strokeWidth = Number((1.2 / scale).toFixed(2));
  const scrimWidth = Math.round(width * 0.85);
  const scrimHeight = Math.round(height * 0.35);
  const scrimX = textX - Math.round(scrimWidth / 2);
  const scrimY = textY - Math.round(scrimHeight / 2);

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="scrim" cx="50%" cy="50%" r="45%">
        <stop offset="0%" stop-color="#000000" stop-opacity="0.22"/>
        <stop offset="65%" stop-color="#000000" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect x="${scrimX}" y="${scrimY}" width="${scrimWidth}" height="${scrimHeight}" fill="url(#scrim)"/>
    <g transform="translate(${textX} ${textY}) scale(${scale})">
      <path d="${WATERMARK_WORDMARK.path}"
            fill="#ffffff" fill-opacity="0.35"
            stroke="#000000" stroke-opacity="0.18" stroke-width="${strokeWidth}"
            paint-order="stroke" stroke-linejoin="round"/>
    </g>
  </svg>`;
}

/**
 * Наложить водяной знак на изображение, сохранив исходный формат (jpeg/png/webp/avif).
 * EXIF-ориентация нормализуется через rotate(), чтобы фото с iPhone не переворачивалось
 * после перекодирования.
 */
export async function applyWatermark(buffer: Buffer): Promise<Buffer> {
  const metadata = await sharp(buffer, { failOn: 'none' }).metadata();
  const width = metadata.width ?? 1200;
  const height = metadata.height ?? 800;

  const composed = sharp(buffer, { failOn: 'none' })
    .rotate()
    .composite([{ input: Buffer.from(buildWatermarkSvg(width, height)) }]);

  switch (metadata.format) {
    case 'png':
      return composed.png().toBuffer();
    case 'webp':
      return composed.webp({ quality: 90 }).toBuffer();
    case 'heif':
      // Sharp кодирует и AVIF, и HEIC через libheif; в проекте канон — AVIF.
      return composed.avif({ quality: 80, effort: 4 }).toBuffer();
    default:
      return composed.jpeg({ quality: 90 }).toBuffer();
  }
}
