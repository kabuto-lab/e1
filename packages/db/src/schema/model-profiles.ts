/**
 * Model Profiles - профили моделей с верификацией и рейтингом
 * Updated for MVP: Create Model Card functionality
 */

import { pgTable, uuid, varchar, decimal, integer, jsonb, boolean, timestamp, index, uniqueIndex, text } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';
import { users } from './users';
import { userTelegramAccounts } from './user-telegram-accounts';

export const modelProfiles = pgTable(
  'model_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    /** Аккаунт модели — обязателен: анкета всегда создаётся вместе с аккаунтом (см. ModelsService.createFullProfile), чтобы удаление аккаунта каскадно удаляло и карточку. */
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    managerId: uuid('manager_id').references(() => users.id, { onDelete: 'set null' }),
    /**
     * Закреплённый оператор анкеты (менеджер или его сотрудник) — не только про Telegram:
     * когда задан, TelegramRelayService.resolveCandidates отдаёт ТОЛЬКО его telegramId вместо
     * рассылки всей команде. Null — старое поведение (broadcast всей команде).
     */
    operatorUserId: uuid('operator_user_id').references(() => users.id, { onDelete: 'set null' }),
    /**
     * Уточняет, какой ИМЕННО доп. Telegram-слот оператора (user_telegram_accounts)
     * использовать для этой анкеты — если не задан, берётся основной users.telegramId
     * оператора (как раньше). Позволяет одному человеку делегировать анкеты между
     * несколькими своими рабочими TG, не заводя фиктивных сотрудников под каждый.
     */
    operatorTelegramAccountId: uuid('operator_telegram_account_id').references(() => userTelegramAccounts.id, { onDelete: 'set null' }),

    // Basic info
    displayName: varchar('display_name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 100 }).unique(),
    biography: text('biography'), // Short bio/description

    // Verification
    verificationStatus: varchar('verification_status', { length: 30 })
      .$type<'pending' | 'video_required' | 'document_required' | 'verified' | 'rejected'>()
      .default('pending'),
    verificationCompletedAt: timestamp('verification_completed_at'),
    /** Причина последнего отказа верификации — показывается модели на шаге верификации; очищается при повторной загрузке и одобрении. */
    verificationRejectionReason: varchar('verification_rejection_reason', { length: 500 }),
    lastVideoVerification: timestamp('last_video_verification'),
    eliteStatus: boolean('elite_status').default(false),
    /** Ручное закрепление админом в блоке «Топ анкеты» на главной (наряду с платными home-бустами, общая FIFO-очередь по featuredTopAt/startsAt). */
    isFeaturedTop: boolean('is_featured_top').notNull().default(false),
    featuredTopAt: timestamp('featured_top_at', { withTimezone: true }),
    /** Ручное закрепление админом в блоке «Новые» на главной (идёт первой, даже если регистрация старше 7 дней). */
    isFeaturedNew: boolean('is_featured_new').notNull().default(false),
    featuredNewAt: timestamp('featured_new_at', { withTimezone: true }),
    /** Бессрочное размещение от администрации: анкета видна в каталоге и на главной без активных слотов оплаты. */
    permanentPlacement: boolean('permanent_placement').notNull().default(false),

    // Pricing
    rateHourly: decimal('rate_hourly', { precision: 10, scale: 2 }),
    rateOvernight: decimal('rate_overnight', { precision: 10, scale: 2 }),

    /**
     * Доля менеджера (0..1) от 95%-пула при завершении брони (см. BookingsService.
     * computeCommissionSplit). NULL/не задано → 0, то есть 100% модели — задаётся явно
     * админом на карточке модели, никогда самим менеджером (conflict of interest).
     */
    managerCommissionRate: decimal('manager_commission_rate', { precision: 4, scale: 3 }),

    /**
     * Комиссия площадки (0..1) для этой модели, замещает глобальный дефолт
     * PLATFORM_COMMISSION_RATE при завершении брони (см. BookingsService.computeCommissionSplit).
     * NULL/не задано → берётся глобальный дефолт 5%. Задаётся только admin/moderator.
     */
    platformCommissionRate: decimal('platform_commission_rate', { precision: 4, scale: 3 }),

    // Availability
    availabilityStatus: varchar('availability_status', { length: 30 })
      .$type<'offline' | 'online' | 'in_shift' | 'busy'>()
      .default('offline'),
    nextAvailableAt: timestamp('next_available_at'),

    // Attributes (JSONB for flexibility)
    psychotypeTags: jsonb('psychotype_tags').$type<string[]>(),
    languages: jsonb('languages').$type<string[]>(),

    physicalAttributes: jsonb('physical_attributes').$type<{
      age?: number;
      height?: number;
      weight?: number;
      bustSize?: number;
      bustType?: 'natural' | 'silicone';
      bodyType?: 'slim' | 'normal' | 'curvy' | 'bbw' | 'pear' | 'fit';
      temperament?: 'gentle' | 'active' | 'adaptable';
      sexuality?: 'active' | 'passive' | 'universal';
      hairColor?: string;
      eyeColor?: string;
      city?: string;
      country?: string;
      district?: string;
      metro?: string;
    }>(),

    // Stats
    ratingReliability: decimal('rating_reliability', { precision: 3, scale: 2 }).default('0.00'),
    totalMeetings: integer('total_meetings').default(0),
    totalCancellations: integer('total_cancellations').default(0),
    cancellationsLast3Months: integer('cancellations_last_3_months').default(0),

    // Media
    photoCount: integer('photo_count').default(0),
    videoWalkthroughUrl: varchar('video_walkthrough_url', { length: 500 }),
    videoVerificationUrl: varchar('video_verification_url', { length: 500 }),
    mainPhotoUrl: varchar('main_photo_url', { length: 500 }), // Primary photo for display

    /** Типографика оверлея главного слайда (публичная страница + мокап в редакторе) */
    heroSliderTypography: jsonb('hero_slider_typography').$type<{
      fontKey?: 'unbounded' | 'inter' | 'playfair' | 'space_grotesk' | 'system';
      textColor?: string;
      metaColor?: string;
    }>(),

    // Contacts (phone reveals on click; Telegram/WhatsApp/MAX — public messenger tiles)
    contactTelegram: varchar('contact_telegram', { length: 120 }),
    contactPhone: varchar('contact_phone', { length: 40 }),
    contactWhatsapp: varchar('contact_whatsapp', { length: 40 }),
    contactMax: varchar('contact_max', { length: 120 }),
    contactEmail: varchar('contact_email', { length: 255 }),

    // Publication
    isPublished: boolean('is_published').default(false),
    publishedAt: timestamp('published_at'),
    /** Анкета на сайте, но без контактов: видна в каталоге и по ссылке, кнопки связи скрыты до ручного открытия админом. */
    contactsHidden: boolean('contacts_hidden').notNull().default(false),

    // Timestamps
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => ({
    userIdIdx: uniqueIndex('model_user_unique').on(table.userId),
    managerIdx: index('model_manager_idx').on(table.managerId),
    slugIdx: uniqueIndex('model_slug_unique').on(table.slug),
    statusIdx: index('model_status_idx').on(table.availabilityStatus),
    eliteIdx: index('model_elite_idx').on(table.eliteStatus),
    verificationIdx: index('model_verification_idx').on(table.verificationStatus),
    publishedIdx: index('model_published_idx').on(table.isPublished),
  })
);

export const modelProfilesRelations = relations(modelProfiles, ({ one, many }) => ({
  user: one(users, {
    fields: [modelProfiles.userId],
    references: [users.id],
  }),
  manager: one(users, {
    fields: [modelProfiles.managerId],
    references: [users.id],
  }),
  mediaFiles: many(mediaFiles),
}));

// Type exports
export type ModelProfile = typeof modelProfiles.$inferSelect;
export type NewModelProfile = typeof modelProfiles.$inferInsert;

// Forward imports for relations
import { mediaFiles } from './media';
