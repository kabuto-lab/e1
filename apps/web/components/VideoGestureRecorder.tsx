'use client';

import { useEffect, useRef, useState } from 'react';
import { Video, Upload, Loader2, RotateCcw, CheckCircle2 } from 'lucide-react';
import { api, resolveUploadMimeType } from '@/lib/api-client';

const GESTURES = [
  'Поднимите вверх два пальца — указательный и средний',
  'Покажите открытую ладонь, пальцы разведены',
  'Прикоснитесь указательным пальцем к кончику носа',
  'Скрестите руки перед собой',
  'Покажите большой палец вверх',
  'Помашите рукой в камеру',
];

const MAX_SECONDS = 8;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

type Stage = 'idle' | 'requesting' | 'ready' | 'recording' | 'preview' | 'uploading' | 'error';

function pickSupportedMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

/** Понятная причина, почему getUserMedia отклонён (браузер/WebView/Permissions-Policy часто режет камеру без системного промпта). */
export function describeCameraError(err: unknown, permissionState?: PermissionState): string {
  const name = err instanceof DOMException ? err.name : '';
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Запись с камеры доступна только по защищённому соединению HTTPS (или на localhost). Откройте сайт по HTTPS-ссылке или загрузите готовое видео файлом.';
  }
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      if (name === 'NotAllowedError' && permissionState === 'prompt') {
        return 'Браузер заблокировал камеру до запроса разрешения (код NotAllowedError). Так бывает из-за запрета Permissions-Policy на прокси или во встроенном окне мессенджера (Telegram/Instagram): откройте сайт в Safari или Chrome, либо загрузите готовое видео файлом.';
      }
      return 'Доступ к камере заблокирован браузером или системой. Разрешите камеру в настройках сайта (значок замка в адресной строке) и в настройках конфиденциальности ОС — либо запишите видео штатной камерой телефона и загрузите файл ниже.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'Камера на этом устройстве не найдена. Загрузите готовое верификационное видео из галереи.';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'Камера занята другим приложением или вкладкой. Закройте программы, использующие камеру, и попробуйте снова.';
    case 'OverconstrainedError':
      return 'Браузер не смог подобрать параметры камеры. Попробуйте снова или загрузите готовое видео файлом.';
    default:
      return `Не удалось включить камеру${name ? ` (${name})` : ''}. Загрузите готовое верификационное видео файлом.`;
  }
}

export function VideoGestureRecorder({
  modelId,
  onUploaded,
}: {
  modelId: string;
  onUploaded: (cdnUrl: string) => void;
}) {
  const [gesture] = useState(() => GESTURES[Math.floor(Math.random() * GESTURES.length)]);
  const [stage, setStage] = useState<Stage>('idle');
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(MAX_SECONDS);

  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeTypeRef = useRef<string>('video/webm');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const blobRef = useRef<Blob | null>(null);
  const startingRef = useRef(false);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
    stopStream();
  }, []);

  // Запрашиваем камеру ТОЛЬКО по клику пользователя (требование Safari и защита от гонок в StrictMode).
  const startCamera = async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    stopStream();
    setError(null);
    setStage('requesting');

    let permissionState: PermissionState | undefined;
    try {
      const status = await navigator.permissions?.query?.({ name: 'camera' as PermissionName });
      permissionState = status?.state;
    } catch {
      // Safari < 16 не поддерживает permissions.query для camera — продолжаем без него.
    }

    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new DOMException('Insecure context', 'SecurityError');
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'user' } }, audio: false });
      } catch (firstErr) {
        // На части веб-камер/драйверов facingMode вызывает OverconstrainedError — повторяем без ограничений.
        if (firstErr instanceof DOMException && firstErr.name === 'OverconstrainedError') {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw firstErr;
        }
      }
      streamRef.current = stream;
      setStage('ready');
      requestAnimationFrame(() => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          void liveVideoRef.current.play().catch(() => undefined);
        }
      });
    } catch (err) {
      stopStream();
      setError(describeCameraError(err, permissionState));
      setStage('error');
    } finally {
      startingRef.current = false;
    }
  };

  const startRecording = () => {
    const stream = streamRef.current;
    const mimeType = pickSupportedMimeType();
    if (!stream || !mimeType) {
      setError('Запись видео не поддерживается в этом браузере — загрузите готовое видео файлом.');
      setStage('error');
      return;
    }
    mimeTypeRef.current = mimeType;
    chunksRef.current = [];

    const recorder = new MediaRecorder(stream, { mimeType });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mimeTypeRef.current });
      blobRef.current = blob;
      stopStream();
      setStage('preview');
      requestAnimationFrame(() => {
        if (previewVideoRef.current) previewVideoRef.current.src = URL.createObjectURL(blob);
      });
    };

    recorderRef.current = recorder;
    recorder.start();
    setStage('recording');
    setSecondsLeft(MAX_SECONDS);

    timerRef.current = setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          stopRecording();
          return 0;
        }
        return s - 1;
      });
    }, 1000);
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const retake = () => {
    blobRef.current = null;
    setError(null);
    void startCamera();
  };

  const uploadVideoFile = async (file: File, sourceStage: Stage, extraMetadata: Record<string, string> = {}) => {
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('Видео больше 100 МБ — сожмите ролик или запишите короткое (до 8 секунд).');
      setStage(sourceStage);
      return;
    }
    setStage('uploading');
    setError(null);
    try {
      const mimeType = resolveUploadMimeType(file);
      const { uploadUrl, cdnUrl, mediaId } = await api.generatePresignedUrl({
        fileName: file.name,
        mimeType: mimeType as any,
        fileSize: file.size,
        modelId,
      });
      await api.uploadToMinIO(uploadUrl, file, mimeType);
      await api.confirmUpload(mediaId, {
        cdnUrl,
        modelId,
        metadata: { originalName: file.name, gesture, ...extraMetadata },
        isPublicVisible: false,
        albumCategory: 'verification_video',
      });
      onUploaded(cdnUrl);
    } catch (err: any) {
      setError(err.message ?? 'Ошибка загрузки видео');
      setStage(sourceStage);
    }
  };

  const submit = async () => {
    const blob = blobRef.current;
    if (!blob) return;
    const ext = mimeTypeRef.current.startsWith('video/mp4') ? 'mp4' : 'webm';
    const cleanMime = mimeTypeRef.current.split(';')[0];
    const file = new File([blob], `verification-video.${ext}`, { type: cleanMime });
    await uploadVideoFile(file, 'preview');
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopStream();
    await uploadVideoFile(file, stage === 'idle' ? 'idle' : stage, { source: 'file_upload' });
  };

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.04] px-3 py-2.5">
        <p className="text-xs font-medium mc-warn/60">Повторите на видео:</p>
        <p className="mt-0.5 text-sm font-semibold mc-warn">{gesture}</p>
      </div>

      {(stage === 'ready' || stage === 'recording') && (
        <div className="relative overflow-hidden rounded-lg border border-amber-400/25 bg-black">
          {/* object-contain: камера на телефоне отдаёт вертикальный поток 9:16 —
              модель должна видеть кадр целиком, чтобы лицо и жест попали в запись. */}
          <video ref={liveVideoRef} autoPlay muted playsInline className="max-h-[65vh] w-full rounded-lg bg-black object-contain" />
          {stage === 'recording' && (
            <span className="absolute right-2 top-2 flex items-center gap-1.5 rounded-full bg-rose-500/90 px-2 py-0.5 text-xs font-semibold mc-text">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
              {secondsLeft}с
            </span>
          )}
        </div>
      )}

      {stage === 'preview' && (
        <video ref={previewVideoRef} controls playsInline className="max-h-[65vh] w-full rounded-lg border border-amber-400/25 bg-black object-contain" />
      )}

      {error && <span className="block text-xs mc-err" data-qa="camera-error">{error}</span>}

      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
        className="hidden"
        data-qa="verification-video-file-input"
        onChange={(e) => void handleFileSelect(e)}
      />

      <div className="flex flex-wrap items-center gap-3">
        {(stage === 'idle' || stage === 'error') && (
          <button
            type="button"
            onClick={startCamera}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold mc-warn transition-colors hover:bg-amber-400/20"
          >
            <Video className="h-3.5 w-3.5" />
            Включить камеру
          </button>
        )}

        {stage === 'requesting' && (
          <span className="inline-flex items-center gap-2 text-xs mc-warn/60">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Запрашиваем доступ к камере…
          </span>
        )}

        {stage === 'ready' && (
          <button
            type="button"
            onClick={startRecording}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold mc-warn transition-colors hover:bg-amber-400/20"
          >
            <Video className="h-3.5 w-3.5" />
            Записать ({MAX_SECONDS} сек)
          </button>
        )}

        {stage === 'recording' && (
          <button
            type="button"
            onClick={stopRecording}
            className="inline-flex items-center gap-2 rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-400/20"
          >
            Остановить
          </button>
        )}

        {stage === 'preview' && (
          <>
            <button
              type="button"
              onClick={retake}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-400/30 bg-transparent px-3 py-1.5 text-xs font-semibold mc-warn transition-colors hover:bg-amber-400/10"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Записать заново
            </button>
            <button
              type="button"
              onClick={submit}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold mc-warn transition-colors hover:bg-amber-400/20"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Отправить видео
            </button>
          </>
        )}

        {stage === 'uploading' && (
          <span className="inline-flex items-center gap-2 text-xs mc-warn/60">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Загружаем видео…
          </span>
        )}

        {(stage === 'idle' || stage === 'error') && (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-400/30 bg-transparent px-3 py-1.5 text-xs font-semibold mc-warn transition-colors hover:bg-amber-400/10"
          >
            <Upload className="h-3.5 w-3.5" />
            Загрузить готовое видео
          </button>
        )}
      </div>
    </div>
  );
}
