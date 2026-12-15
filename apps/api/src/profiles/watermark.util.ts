/**
 * Водяной знак «My Muse» на публичных фото моделей — накладывается после того, как файл уже
 * загружен в MinIO напрямую по presigned-ссылке (см. ProfilesService.confirmUpload,
 * единственная точка, где API вообще узнаёт о готовом файле).
 *
 * Позиция/размер (согласовано с пользователем): крупный полупрозрачный белый текст «My Muse»
 * на правой вертикальной линии 2/3 ближе к центру кадра — не срезается кропом 3:4 в каталоге
 * и не перекрывает лицо в центре, оставаясь хорошо заметным.
 * Все размеры — в долях от ширины/высоты самого фото, чтобы одинаково смотрелось
 * на разных разрешениях и пропорциях кадра.
 */

// Sharp 0.35 declares the factory as a default export; runtime remains CommonJS.
const sharp = require('sharp') as typeof import('sharp').default;

const WATERMARK_TEXT = 'My Muse';
const MIN_FONT_SIZE = 16;

export function buildWatermarkSvg(width: number, height: number): string {
  const fontSize = Math.max(MIN_FONT_SIZE, Math.round(width * 0.09));
  const textX = Math.round(width * 0.66);
  const textY = Math.round(height * 0.5);
  const scrimWidth = Math.round(width * 0.6);
  const scrimHeight = Math.round(height * 0.4);
  const scrimX = textX - Math.round(scrimWidth / 2);
  const scrimY = textY - Math.round(scrimHeight / 2);

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="scrim" cx="66%" cy="50%" r="45%">
        <stop offset="0%" stop-color="#000000" stop-opacity="0.22"/>
        <stop offset="65%" stop-color="#000000" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect x="${scrimX}" y="${scrimY}" width="${scrimWidth}" height="${scrimHeight}" fill="url(#scrim)"/>
    <text x="${textX}" y="${textY}" text-anchor="middle" dominant-baseline="middle"
          font-family="Arial, 'Segoe UI', sans-serif" font-weight="700"
          font-size="${fontSize}" letter-spacing="1.2"
          fill="#ffffff" fill-opacity="0.35"
          stroke="#000000" stroke-opacity="0.18" stroke-width="1.2" paint-order="stroke">${WATERMARK_TEXT}</text>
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
