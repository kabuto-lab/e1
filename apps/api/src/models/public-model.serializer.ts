import type { MediaFile, ModelProfile } from '@escort/db';

/**
 * Строгий whitelist публичных полей анкеты.
 * Никогда не отдаёт наружу:
 * - contactPhone (только через GET /models/:slug/phone с rate-limit) и contactEmail;
 * - videoVerificationUrl, lastVideoVerification (приватная верификация);
 * - managerCommissionRate / platformCommissionRate (финансовые настройки);
 * - operatorUserId / operatorTelegramAccountId (служебные назначения);
 * - totalCancellations / cancellationsLast3Months (внутренняя статистика).
 */
export function toPublicModelProfile<T extends Partial<ModelProfile>>(profile: T) {
  return {
    id: profile.id,
    userId: profile.userId,
    managerId: profile.managerId ?? null,
    displayName: profile.displayName,
    slug: profile.slug ?? null,
    biography: profile.biography ?? null,
    verificationStatus: profile.verificationStatus,
    verificationCompletedAt: profile.verificationCompletedAt ?? null,
    verificationRejectionReason: profile.verificationRejectionReason ?? null,
    eliteStatus: profile.eliteStatus ?? false,
    rateHourly: profile.rateHourly ?? null,
    rateOvernight: profile.rateOvernight ?? null,
    availabilityStatus: profile.availabilityStatus,
    nextAvailableAt: profile.nextAvailableAt ?? null,
    psychotypeTags: profile.psychotypeTags ?? null,
    languages: profile.languages ?? null,
    physicalAttributes: profile.physicalAttributes ?? null,
    ratingReliability: profile.ratingReliability ?? null,
    totalMeetings: profile.totalMeetings ?? 0,
    photoCount: profile.photoCount ?? 0,
    videoWalkthroughUrl: profile.videoWalkthroughUrl ?? null,
    mainPhotoUrl: profile.mainPhotoUrl ?? null,
    heroSliderTypography: profile.heroSliderTypography ?? null,
    contactTelegram: profile.contactTelegram ?? null,
    contactWhatsapp: profile.contactWhatsapp ?? null,
    contactMax: profile.contactMax ?? null,
    contactsHidden: profile.contactsHidden ?? false,
    isPublished: profile.isPublished ?? false,
    publishedAt: profile.publishedAt ?? null,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export type PublicModelProfile = ReturnType<typeof toPublicModelProfile>;

/** Публичное представление одобренного медиафайла без storageKey, метаданных и причин отклонения. */
export function toPublicMediaFile(file: MediaFile) {
  return {
    id: file.id,
    url: file.cdnUrl ?? '',
    fileType: file.fileType as 'photo' | 'video',
    sortOrder: file.sortOrder ?? 0,
  };
}
