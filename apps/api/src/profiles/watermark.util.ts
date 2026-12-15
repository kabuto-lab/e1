/**
 * Водяной знак «My Muse» на публичных фото моделей — накладывается после того, как файл уже
 * загружен в MinIO напрямую по presigned-ссылке (см. ProfilesService.confirmUpload,
 * единственная точка, где API вообще узнаёт о готовом файле).
 *
 * Позиция/размер подобраны на макете (согласовано с пользователем): полупрозрачный белый текст
 * в правом нижнем углу (слева внизу в каталоге расположены счётчики фото/видео и бейдж Premium),
 * лёгкая тёмная радиальная подложка для читаемости на любом по яркости фото.
 * Все размеры — в долях от ширины/высоты самого фото, чтобы одинаково смотрелось
 * на разных разрешениях и пропорциях кадра.
 */

// Sharp 0.35 declares the factory as a default export; runtime remains CommonJS.
const sharp = require('sharp') as typeof import('sharp').default;

const WATERMARK_TEXT = 'My Muse';
const MIN_FONT_SIZE = 16;

function buildWatermarkSvg(width: number, height: number): string {
  const fontSize = Math.max(MIN_FONT_SIZE, Math.round(width * 0.022));
  const scrimWidth = Math.round(width * 0.28);
  const scrimHeight = Math.round(height * 0.18);
  const rightPad = Math.round(width * 0.024);
  const bottomPad = Math.round(height * 0.026);

  const textX = width - rightPad;
  const textY = height - bottomPad;
  const scrimX = width - scrimWidth;
  const scrimY = height - scrimHeight;

  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="scrim" cx="100%" cy="100%" r="55%">
        <stop offset="0%" stop-color="#000000" stop-opacity="0.42"/>
        <stop offset="60%" stop-color="#000000" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect x="${scrimX}" y="${scrimY}" width="${scrimWidth}" height="${scrimHeight}" fill="url(#scrim)"/>
    <text x="${textX}" y="${textY}" text-anchor="end"
          font-family="Arial, 'Segoe UI', sans-serif" font-weight="700"
          font-size="${fontSize}" letter-spacing="0.6" fill="#ffffff" fill-opacity="0.48">${WATERMARK_TEXT}</text>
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
