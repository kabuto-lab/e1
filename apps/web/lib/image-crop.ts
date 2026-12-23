/** Геометрия кадра кропа: прямоугольник соотношения ratio внутри исходника при зуме и смещении. */
export function imageCropRect(width: number, height: number, ratio: number, zoom: number, x: number, y: number) {
  const w = Math.min(width, height * ratio) / zoom;
  const h = w / ratio;
  return {
    x: (width - w) * Math.max(0, Math.min(1, x)),
    y: (height - h) * Math.max(0, Math.min(1, y)),
    width: w,
    height: h,
  };
}

/** Текущее изображение по URL как File (для перекадрирования уже загруженной обложки). */
export async function currentImageFile(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Не удалось открыть изображение.');
  return new File([await response.blob()], 'image.jpg');
}
