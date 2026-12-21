import { applyWatermark, buildWatermarkSvg } from './watermark.util';

const sharp = require('sharp') as typeof import('sharp').default;

async function makeSample(format: 'jpeg' | 'png' | 'webp' | 'avif') {
  const base = sharp({
    create: {
      width: 600,
      height: 800,
      channels: 3,
      background: { r: 120, g: 100, b: 90 },
    },
  });
  if (format === 'jpeg') return base.jpeg().toBuffer();
  if (format === 'png') return base.png().toBuffer();
  if (format === 'webp') return base.webp().toBuffer();
  return base.avif({ effort: 1 }).toBuffer();
}

describe('applyWatermark', () => {
  it.each(['jpeg', 'png', 'webp', 'avif'] as const)('preserves format (%s) and dimensions while altering center pixels', async (format) => {
    const input = await makeSample(format);
    const output = await applyWatermark(input);
    const meta = await sharp(output).metadata();
    expect(meta.format).toBe(format === 'avif' ? 'heif' : format);
    expect(meta.width).toBe(600);
    expect(meta.height).toBe(800);

    const before = await sharp(input).raw().toBuffer();
    const after = await sharp(output).raw().toBuffer();
    expect(Buffer.compare(before, after)).not.toBe(0);
  });

  it('uses a slightly larger translucent Unbounded MY MUSE wordmark centered in the frame', () => {
    const svg = buildWatermarkSvg(1200, 1600);
    const transform = svg.match(/<g transform="translate\((\d+) (\d+)\) scale\(([\d.]+)\)"/);
    expect(transform).not.toBeNull();
    const fontSize = Number(transform![3]) * 1000;
    expect(fontSize).toBe(Math.round(1200 * 0.11));
    expect(fontSize).toBeGreaterThan(Math.round(1200 * 0.09));
    expect(svg).toContain('fill-opacity="0.35"');
    expect(Number(transform![1])).toBe(Math.round(1200 * 0.5));
    expect(Number(transform![2])).toBe(Math.round(1600 * 0.5));
    // Логотип рендерится векторным контуром Unbounded, без зависимости от системных шрифтов ОС.
    expect(svg).toContain('<path d="M-2062.8 -375V375');
    expect(svg).not.toContain('<text');
  });

  it('rejects non-image bytes', async () => {
    await expect(applyWatermark(Buffer.from('not an image'))).rejects.toThrow();
  });
});
