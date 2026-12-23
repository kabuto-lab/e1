'use client';

/**
 * Диалог кадрирования изображения (порт из SCEN ImageCropDialog):
 * перетаскивание, зум (ползунок / колёсико / пинч), поворот, сброс.
 * Результат — JPEG-файл заданного соотношения сторон (canvas, без зависимостей).
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { currentImageFile, imageCropRect } from '@/lib/image-crop';

type Props = {
  file: File | string;
  ratio: number;
  minWidth?: number;
  onCancel: () => void;
  onApply: (file: File) => void;
};

const initialPosition = { x: 0.5, y: 0.5, zoom: 1.1 };
const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(max, n));

export function ImageCropDialog({ file, ratio, minWidth = 320, onCancel, onApply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const urls = useRef(new Set<string>());
  const originalSource = useRef('');
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ x: 0, y: 0, fx: 0.5, fy: 0.5, distance: 0, zoom: 1.1 });
  const [url, setUrl] = useState('');
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [position, setPosition] = useState(initialPosition);
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const urlSet = urls.current;
    void (async () => {
      try {
        const asset = typeof file === 'string' ? await currentImageFile(file) : file;
        if (cancelled) return;
        const source = URL.createObjectURL(asset);
        urlSet.add(source);
        originalSource.current = source;
        setUrl(source);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Не удалось открыть изображение.');
      }
    })();
    const previous = document.activeElement;
    dialog.current?.showModal();
    const observer = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      setViewport({ width, height });
    });
    if (frame.current) observer.observe(frame.current);
    return () => {
      cancelled = true;
      observer.disconnect();
      urlSet.forEach((u) => URL.revokeObjectURL(u));
      urlSet.clear();
      if (previous instanceof HTMLElement) previous.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- диалог открывается один раз на file
  }, [file]);

  useEffect(() => {
    const target = frame.current;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setPosition((p) => ({ ...p, zoom: clamp(p.zoom * Math.exp(-e.deltaY * 0.002), 1, 4) }));
    };
    target?.addEventListener('wheel', wheel, { passive: false });
    return () => target?.removeEventListener('wheel', wheel);
  }, []);

  const rect = size.width ? imageCropRect(size.width, size.height, ratio, position.zoom, position.x, position.y) : null;
  const scale = rect && viewport.width ? viewport.width / rect.width : 1;

  async function jpeg(canvas: HTMLCanvasElement) {
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Не удалось подготовить изображение.'))), 'image/jpeg', 0.93),
    );
  }

  async function apply() {
    if (!image.current?.naturalWidth || !rect) return;
    setBusy(true);
    setError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(Math.max(minWidth, Math.min(rect.width, 2400)));
      canvas.height = Math.round(canvas.width / ratio);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Не удалось подготовить изображение.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image.current, rect.x, rect.y, rect.width, rect.height, 0, 0, canvas.width, canvas.height);
      const name = (typeof file === 'string' ? 'image' : file.name.replace(/\.[^.]+$/, '')) + '-crop.jpg';
      onApply(new File([await jpeg(canvas)], name, { type: 'image/jpeg' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить кадр.');
      setBusy(false);
    }
  }

  async function rotate() {
    if (!image.current?.naturalWidth) return;
    setBusy(true);
    setError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = size.height;
      canvas.height = size.width;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Не удалось повернуть изображение.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(image.current, 0, 0);
      const source = URL.createObjectURL(await jpeg(canvas));
      urls.current.add(source);
      setSize({ width: 0, height: 0 });
      setUrl(source);
      setPosition(initialPosition);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось повернуть изображение.');
    } finally {
      setBusy(false);
    }
  }

  function beginGesture() {
    const points = [...pointers.current.values()];
    gesture.current = {
      ...gesture.current,
      x: points[0].x,
      y: points[0].y,
      fx: position.x,
      fy: position.y,
      distance: points.length > 1 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0,
      zoom: position.zoom,
    };
  }

  return createPortal(
    <dialog
      className="image-crop"
      ref={dialog}
      aria-labelledby="image-crop-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <header className="image-crop-header">
        <button type="button" disabled={busy} onClick={onCancel}>
          Отмена
        </button>
        <h2 id="image-crop-title">Кадрирование</h2>
        <button className="image-crop-done" type="button" disabled={busy || !rect} onClick={() => void apply()}>
          {busy ? 'Сохраняем…' : 'Готово'}
        </button>
      </header>
      <p className="image-crop-hint" id="image-crop-hint">
        Перемещайте фото внутри рамки. Масштаб: ползунком, колёсиком или двумя пальцами.
      </p>
      <div
        className={`image-crop-frame${moving ? ' is-moving' : ''}`}
        ref={frame}
        style={{ aspectRatio: String(ratio), width: `min(100%, ${54 * ratio}vh)` }}
        tabIndex={0}
        role="group"
        aria-label="Кадр"
        aria-describedby="image-crop-hint"
        onKeyDown={(e) => {
          const d: Record<string, [number, number]> = {
            ArrowLeft: [-0.03, 0],
            ArrowRight: [0.03, 0],
            ArrowUp: [0, -0.03],
            ArrowDown: [0, 0.03],
          };
          if (d[e.key]) {
            e.preventDefault();
            const [x, y] = d[e.key];
            setPosition((p) => ({ ...p, x: clamp(p.x + x), y: clamp(p.y + y) }));
          }
          if (e.key === '+' || e.key === '-') {
            e.preventDefault();
            setPosition((p) => ({ ...p, zoom: clamp(p.zoom + (e.key === '+' ? 0.1 : -0.1), 1, 4) }));
          }
        }}
        onPointerDown={(e) => {
          if (busy) return;
          e.preventDefault();
          e.currentTarget.focus();
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          beginGesture();
          setMoving(true);
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (pointers.current.size) beginGesture();
          else setMoving(false);
        }}
        onPointerCancel={() => {
          pointers.current.clear();
          setMoving(false);
        }}
        onPointerMove={(e) => {
          if (!pointers.current.has(e.pointerId) || !rect) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const points = [...pointers.current.values()];
          const g = gesture.current;
          if (points.length > 1 && g.distance) {
            const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
            setPosition((p) => ({ ...p, zoom: clamp(g.zoom * (distance / g.distance), 1, 4) }));
          } else {
            const overflowX = size.width * scale - viewport.width;
            const overflowY = size.height * scale - viewport.height;
            setPosition((p) => ({
              ...p,
              x: overflowX > 0.5 ? clamp(g.fx - (e.clientX - g.x) / overflowX) : 0.5,
              y: overflowY > 0.5 ? clamp(g.fy - (e.clientY - g.y) / overflowY) : 0.5,
            }));
          }
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- объектный URL для кропа, next/image не подходит */}
        <img
          ref={image}
          src={url || undefined}
          alt="Предпросмотр"
          draggable={false}
          onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
          onError={() => setError('Не удалось открыть изображение. Выберите другой JPEG, PNG или WebP.')}
          style={
            rect
              ? { width: size.width * scale, height: size.height * scale, left: -rect.x * scale, top: -rect.y * scale }
              : { visibility: 'hidden' }
          }
        />
        <span className="image-crop-grid" aria-hidden="true" />
        <span className="image-crop-corners" aria-hidden="true" />
      </div>
      <div className="image-crop-tools">
        <button type="button" disabled={busy} onClick={() => void rotate()}>
          Повернуть ↻
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setPosition({ x: 0.5, y: 0.5, zoom: 1 });
            if (url !== originalSource.current) {
              setSize({ width: 0, height: 0 });
              setUrl(originalSource.current);
            }
          }}
        >
          Сбросить
        </button>
      </div>
      <label className="image-crop-zoom">
        Масштаб
        <input
          type="range"
          min="1"
          max="4"
          step="0.01"
          value={position.zoom}
          disabled={busy}
          onChange={(e) => setPosition((p) => ({ ...p, zoom: Number(e.target.value) }))}
        />
        <output>{Math.round(position.zoom * 100)}%</output>
      </label>
      {error && (
        <p className="image-crop-error" role="alert">
          {error}
        </p>
      )}
    </dialog>,
    document.body,
  );
}
