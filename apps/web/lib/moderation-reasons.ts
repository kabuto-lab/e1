/** Общие причины отклонения и чистые хелперы очереди верификации (мастер–деталь в админке). */

export const VERIFICATION_REJECT_REASONS = [
  'Лицо не видно на фото',
  'Нет листа «My Muse» или даты',
  'Жест в видео не совпадает',
  'Плохое качество фото или видео',
  'Лицо не совпадает с фото анкеты',
] as const;

export const MEDIA_REJECT_REASONS = [
  'Не соответствует правилам площадки',
  'Слишком низкое качество',
  'Чужие фотографии или водяные знаки',
  'Лицо закрыто или обрезано',
] as const;

export const REVIEW_REJECT_REASONS = [
  'Спам или реклама',
  'Оскорбления или нецензурная лексика',
  'Контакты или личные данные в тексте',
  'Не относится к анкете',
] as const;

export interface ModerationMediaItem {
  id: string;
  modelId: string | null;
  cdnUrl: string | null;
  fileType: string;
  createdAt: string;
  displayName?: string | null;
  albumCategory?: string | null;
  metadata?: { originalName?: string; gesture?: string } | null;
}

export function isVerificationMedia(m: Pick<ModerationMediaItem, 'albumCategory'>): boolean {
  return m.albumCategory === 'verified' || m.albumCategory === 'verification_video';
}

export function latestVerificationPhoto(media: ModerationMediaItem[]): ModerationMediaItem | null {
  return media.find((m) => m.albumCategory === 'verified' && m.fileType === 'photo' && !!m.cdnUrl) ?? null;
}

export function latestVerificationVideo(media: ModerationMediaItem[]): ModerationMediaItem | null {
  return media.find((m) => m.albumCategory === 'verification_video' && m.fileType === 'video' && !!m.cdnUrl) ?? null;
}

export interface VerificationChecklist {
  hasPhoto: boolean;
  hasVideo: boolean;
  portfolioCount: number;
  /** Комплект для верификации собран: есть и селфи, и видео с жестом. */
  ready: boolean;
}

export function buildVerificationChecklist(
  profileId: string,
  media: ModerationMediaItem[],
): VerificationChecklist {
  const own = media.filter((m) => m.modelId === profileId);
  const hasPhoto = !!latestVerificationPhoto(own);
  const hasVideo = !!latestVerificationVideo(own);
  const portfolioCount = own.filter((m) => !isVerificationMedia(m)).length;
  return { hasPhoto, hasVideo, portfolioCount, ready: hasPhoto && hasVideo };
}

/** Человекочитаемый возраст заявки: «только что», «12 мин назад», «3 ч назад», «2 дн назад». */
export function relativeTimeRu(iso: string, now: number = Date.now()): string {
  const diffMs = Math.max(0, now - new Date(iso).getTime());
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return `${days} дн назад`;
}
