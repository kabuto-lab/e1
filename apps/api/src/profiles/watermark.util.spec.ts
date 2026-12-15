import { applyWatermark } from './watermark.util';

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
  it.each(['jpeg', 'png', 'webp', 'avif'] as const)('preserves format (%s) and dimensions while altering bottom-right pixels', async (format) => {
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

  it('rejects non-image bytes', async () => {
    await expect(applyWatermark(Buffer.from('not an image'))).rejects.toThrow();
  });
});
