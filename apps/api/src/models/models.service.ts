/**
 * Models Service - бизнес-логика работы с профилями моделей
 */

import { Injectable, NotFoundException, ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq, and, or, ilike, desc, asc, count, exists, sql, inArray, notInArray, gte, isNull } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import {
  mediaFiles,
  modelBoosts,
  modelPlacementSlots,
  modelProfiles,
  modelPrograms,
  modelProfilePrograms,
  users,
  employeeProfiles,
  userTelegramAccounts,
  type ModelProfile,
  type NewModelProfile,
  type ModelProgram,
} from '@escort/db';
import { UsersService } from '../users/users.service';
import { PREMIUM_MIN_HOURLY_RATE_KOPECKS } from '../placement/placement.constants';
import { ensureStarterPlacement } from '../placement/starter-placement';

/** Экранирование спецсимволов LIKE (% и _), чтобы поиск по подстроке работал буквально. */
function escapeLikePattern(term: string): string {
  return `%${term.trim().replace(/[\\%_]/g, '\\$&')}%`;
}

const LOGIN_ALPHABET = '23456789';
const PASSWORD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';

export interface ModelProgramEditorState {
  catalog: ModelProgram[];
  own: ModelProgram[];
  selectedProgramIds: string[];
}

type CatalogFilters = {
  availabilityStatus?: 'offline' | 'online' | 'in_shift' | 'busy';
  verificationStatus?: 'pending' | 'video_required' | 'document_required' | 'verified' | 'rejected';
  eliteStatus?: boolean;
  managerId?: string;
  /** Точное совпадение с physicalAttributes.city */
  city?: string;
  /** Точное совпадение с physicalAttributes.country */
  country?: string;
  ageMin?: number;
  ageMax?: number;
  heightMin?: number;
  heightMax?: number;
  weightMin?: number;
  weightMax?: number;
  bustMin?: number;
  bustMax?: number;
  /** Фильтр по часовой ставке rateHourly (₽/час). */
  priceMin?: number;
  priceMax?: number;
  /** Подстрока в physicalAttributes.district или physicalAttributes.metro. */
  districtOrMetro?: string;
  /** Только Премиум-анкеты (ставка от 15 000 ₽ в час). */
  premiumOnly?: boolean;
  /** Только анкеты с одобренным публичным видео. */
  hasVideoOnly?: boolean;
  /** Только анкеты с открытыми контактами прямо сейчас (активный оплаченный показ и contactsHidden = false). */
  activeContactsOnly?: boolean;
  /** Анкеты, где подключена хотя бы одна из выбранных активных программ. */
  programIds?: string[];
  /** Только анкеты, созданные после указанной даты (ISO) — для блока «Свежачок». */
  /** Поднимать закреплённые админом в «Новые» анкеты выше остальных свежих (см. блок «Новые» на главной). */
  featuredNewFirst?: boolean;
  createdAfter?: string;
  /** Исключить анкеты по id (например, уже показанные в блоке «Топ анкеты»). */
  excludeIds?: string[];
  /** Публичный каталог: только опубликованные. Для дашборда админа — все анкеты. */
  includeDrafts?: boolean;
  /** Подстрока в displayName, регистронезависимо (дашборд «Мои модели» — поиск по имени). */
  search?: string;
  /** Черновик/опубликована — для дашборда владельца (публичный каталог сам форсирует true). */
  isPublished?: boolean;
  limit?: number;
  offset?: number;
  orderBy?: 'rating' | 'createdAt' | 'displayName' | 'price';
  order?: 'asc' | 'desc';
};

@Injectable()
export class ModelsService {
  constructor(
    @Inject('DRIZZLE') private readonly db: any,
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Клиент открыл deep-link бота по анкете (до оплаты) — уведомляем менеджера анкеты
   * (или саму модель, если менеджера нет / у него не привязан TG) в его личном Telegram.
   * Личный TG модели/менеджера клиенту не передаём — бот только пересылает уведомление.
   */
  async sendContactRequestNotification(
    modelId: string,
    clientTelegramId: string,
    clientTelegramUsername?: string,
  ): Promise<{ notified: boolean; displayName: string }> {
    const profile = await this.findById(modelId);
    if (!profile) throw new NotFoundException('Profile not found');

    const token = this.configService.get<string>('TELEGRAM_BOT_TOKEN');
    if (!token) return { notified: false, displayName: profile.displayName };

    let targetTelegramId: string | null = null;
    if (profile.managerId) {
      const manager = await this.usersService.findById(profile.managerId);
      targetTelegramId = manager?.telegramId ? manager.telegramId.toString() : null;
    }
    if (!targetTelegramId && profile.userId) {
      const modelUser = await this.usersService.findById(profile.userId);
      targetTelegramId = modelUser?.telegramId ? modelUser.telegramId.toString() : null;
    }

    const adminIds = (this.configService.get<string>('TELEGRAM_ADMIN_IDS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const recipients = targetTelegramId ? [targetTelegramId] : adminIds;
    if (recipients.length === 0) return { notified: false, displayName: profile.displayName };

    const clientTag = clientTelegramUsername ? `@${clientTelegramUsername}` : `id ${clientTelegramId}`;
    const text =
      `💬 Клиент ${clientTag} хочет пообщаться по анкете «${profile.displayName}» до оплаты.\n` +
      `Напишите ему в Telegram, чтобы ответить.`;

    await Promise.allSettled(
      recipients.map((chatId) =>
        fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text }),
        }),
      ),
    );

    return { notified: true, displayName: profile.displayName };
  }

  /** Логин для аккаунта, автосоздаваемого вместе с анкетой (см. createFullProfile). */
  private async generateModelLogin(base: string): Promise<string> {
    const cleaned = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'model';
    for (let attempt = 0; attempt < 20; attempt++) {
      const suffix = attempt === 0 ? '' : `-${Array.from({ length: 4 }, () => LOGIN_ALPHABET[Math.floor(Math.random() * LOGIN_ALPHABET.length)]).join('')}`;
      const candidate = `${cleaned}${suffix}`;
      const existing = await this.usersService.findByLogin(candidate);
      if (!existing) return candidate;
    }
    throw new Error('Failed to generate a unique login for model account');
  }

  private generateModelPassword(): string {
    return Array.from({ length: 12 }, () => PASSWORD_ALPHABET[Math.floor(Math.random() * PASSWORD_ALPHABET.length)]).join('');
  }

  /**
   * Создать профиль модели (legacy — displayName + slug only)
   */
  async createProfile(userId: string, displayName: string, slug?: string): Promise<ModelProfile> {
    const existing = await this.findByUserId(userId);
    if (existing) {
      throw new ConflictException('Profile already exists for this user');
    }

    if (slug) {
      const existingSlug = await this.findBySlug(slug);
      if (existingSlug) {
        throw new ConflictException('This slug is already taken');
      }
    }

    const newProfiles = await this.db.insert(modelProfiles).values({
      userId,
      displayName,
      slug,
      physicalAttributes: { city: 'Москва' },
    }).returning();

    return newProfiles[0];
  }

  /**
   * Создать профиль модели со всеми полями
   */
  async createFullProfile(data: {
    displayName: string;
    slug?: string;
    biography?: string;
    physicalAttributes?: any;
    languages?: string[];
    psychotypeTags?: string[];
    rateHourly?: number;
    rateOvernight?: number;
    managerId?: string;
    userId?: string | null;
    isPublished?: boolean;
    programIds?: string[];
    contactMethod?: 'phone' | 'telegram' | 'email' | 'whatsapp' | 'max';
    contactValue?: string;
  }): Promise<ModelProfile> {
    if (data.slug) {
      const existingSlug = await this.findBySlug(data.slug);
      if (existingSlug) {
        throw new ConflictException('This slug is already taken');
      }
    }

    const slug = data.slug || this.generateSlug(data.displayName);

    // Анкета всегда привязана к аккаунту (model_profiles.user_id NOT NULL) — если вызывающий
    // не передал существующий userId, создаём аккаунт модели тут же (логин из slug, случайный
    // пароль сохраняется plaintext в users.initial_password — иначе его негде будет посмотреть).
    let userId = data.userId ?? null;
    if (!userId) {
      const login = await this.generateModelLogin(slug);
      const password = this.generateModelPassword();
      const created = await this.usersService.createUser({
        login,
        password,
        role: 'model',
        storeInitialPasswordPlaintext: true,
      });
      userId = created.id;
    }

    // Значение "способа связи" пишем в соответствующую колонку — getContactsForUser
    // отдаёт все контактные поля разом, отдельная колонка "метод" не нужна.
    const contactColumn: Record<string, string> = {
      phone: 'contactPhone',
      telegram: 'contactTelegram',
      email: 'contactEmail',
      whatsapp: 'contactWhatsapp',
      max: 'contactMax',
    };
    const contactFields =
      data.contactMethod && data.contactValue
        ? { [contactColumn[data.contactMethod]]: data.contactValue }
        : {};

    const newProfiles = await this.db.insert(modelProfiles).values({
      userId,
      displayName: data.displayName,
      slug,
      biography: data.biography,
      physicalAttributes: {
        ...(data.physicalAttributes ?? {}),
        city: typeof data.physicalAttributes?.city === 'string' && data.physicalAttributes.city.trim()
          ? data.physicalAttributes.city.trim()
          : 'Москва',
      },
      languages: data.languages,
      psychotypeTags: data.psychotypeTags,
      rateHourly: data.rateHourly?.toString(),
      rateOvernight: data.rateOvernight?.toString(),
      managerId: data.managerId,
      isPublished: data.isPublished ?? true,
      availabilityStatus: 'offline',
      verificationStatus: 'pending',
      ...contactFields,
    }).returning();

    if (data.programIds && data.programIds.length > 0) {
      await this.updateProfileWithPrograms(newProfiles[0].id, {}, data.programIds);
    }

    return newProfiles[0];
  }

  private generateSlug(name: string): string {
    const translitMap: Record<string, string> = {
      'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo',
      'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
      'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
      'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'shch',
      'ы': 'y', 'э': 'e', 'ю': 'yu', 'я': 'ya', 'ъ': '', 'ь': '',
    };
    const base = name.toLowerCase().split('').map(c => translitMap[c] || c).join('')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const suffix = Math.random().toString(36).slice(2, 6);
    return `${base}-${suffix}`;
  }

  /**
   * Найти профиль по ID пользователя
   */
  async findByUserId(userId: string): Promise<ModelProfile | null> {
    const found = await this.db.select().from(modelProfiles).where(eq(modelProfiles.userId, userId)).limit(1);
    return found[0] || null;
  }

  /**
   * Найти профиль по slug
   */
  async findBySlug(slug: string): Promise<ModelProfile | null> {
    const found = await this.db.select().from(modelProfiles).where(eq(modelProfiles.slug, slug)).limit(1);
    return found[0] || null;
  }

  /**
   * Прямая ссылка на анкету: опубликованная, verified и активный владелец.
   * Без активного окна показа анкета не 404 — отдаётся с isPlacementActive=false (контакты для клиентов из чата/избранного).
   */
  async findBySlugPublic(slug: string): Promise<(ModelProfile & { isPlacementActive: boolean }) | null> {
    const found = await this.db
      .select()
      .from(modelProfiles)
      .where(and(eq(modelProfiles.slug, slug), ...this.basePublicProfileConditions()))
      .limit(1);
    if (!found[0]) return null;
    const active = await this.db
      .select({ id: modelPlacementSlots.id })
      .from(modelPlacementSlots)
      .where(and(
        eq(modelPlacementSlots.modelProfileId, found[0].id),
        sql`${modelPlacementSlots.startsAt} <= now()`,
        sql`${modelPlacementSlots.endsAt} > now()`,
      ))
      .limit(1);
    const [withTg] = await this.withTelegramFallback([found[0]]);
    const isPlacementActive = Boolean(found[0].permanentPlacement) || active.length > 0;
    return {
      ...withTg,
      isPlacementActive,
      availabilityStatus: isPlacementActive ? 'in_shift' : 'offline',
    };
  }

  /** Пакетная выдача анкет по slug для избранного: анкеты без показа остаются с isPlacementActive=false. */
  async findBySlugsPublic(slugs: string[]): Promise<Array<ModelProfile & { isPlacementActive: boolean }>> {
    if (slugs.length === 0) return [];
    const rows: ModelProfile[] = await this.db
      .select()
      .from(modelProfiles)
      .where(and(inArray(modelProfiles.slug, slugs), ...this.basePublicProfileConditions()));
    if (rows.length === 0) return [];
    const activeRows = await this.db
      .select({ modelProfileId: modelPlacementSlots.modelProfileId })
      .from(modelPlacementSlots)
      .where(and(
        inArray(modelPlacementSlots.modelProfileId, rows.map((r) => r.id)),
        sql`${modelPlacementSlots.startsAt} <= now()`,
        sql`${modelPlacementSlots.endsAt} > now()`,
      ));
    const activeIds = new Set(activeRows.map((r: { modelProfileId: string }) => r.modelProfileId));
    const withTg = await this.withTelegramFallback(rows);
    return withTg.map((r) => {
      const active = Boolean(r.permanentPlacement) || activeIds.has(r.id);
      return {
        ...r,
        isPlacementActive: active,
        availabilityStatus: active ? ('in_shift' as const) : ('offline' as const),
      };
    });
  }

  /** Анкета видна публично только при наличии оплаченного окна, включающего текущий момент (E2). */
  private activePlacementCondition() {
    return or(
      eq(modelProfiles.permanentPlacement, true),
      sql`EXISTS (SELECT 1 FROM ${modelPlacementSlots} WHERE ${modelPlacementSlots.modelProfileId} = ${modelProfiles.id} AND ${modelPlacementSlots.startsAt} <= now() AND ${modelPlacementSlots.endsAt} > now())`,
    );
  }

  /** Активный буст продвижения (E3); при указании tier — только этого типа. */
  private activeBoostCondition(tier?: 'catalog' | 'home') {
    const tierFilter = tier ? sql`AND ${modelBoosts.tier} = ${tier}` : sql``;
    return sql`EXISTS (SELECT 1 FROM ${modelBoosts} WHERE ${modelBoosts.modelProfileId} = ${modelProfiles.id} AND ${modelBoosts.startsAt} <= now() AND ${modelBoosts.endsAt} > now() ${tierFilter})`;
  }

  /**
   * Начало самого раннего активного буста (FIFO-очередь: кто первый оплатил, тот и выше).
   * У анкет без активного буста значение NULL — при ASC NULLS LAST они идут после продвигаемых.
   */
  private minActiveBoostStartsAt(tier?: 'catalog' | 'home') {
    const tierFilter = tier ? sql`AND ${modelBoosts.tier} = ${tier}` : sql``;
    return sql`(SELECT min(${modelBoosts.startsAt}) FROM ${modelBoosts} WHERE ${modelBoosts.modelProfileId} = ${modelProfiles.id} AND ${modelBoosts.startsAt} <= now() AND ${modelBoosts.endsAt} > now() ${tierFilter})`;
  }

  /** Опубликованная и верифицированная анкета владельца с активным аккаунтом (без требования оплаченного показа). */
  private basePublicProfileConditions() {
    return [
      eq(modelProfiles.isPublished, true),
      eq(modelProfiles.verificationStatus, 'verified'),
      sql`NOT EXISTS (SELECT 1 FROM ${users} WHERE ${users.id} = ${modelProfiles.userId} AND ${users.status} IN ('blacklisted', 'suspended'))`,
    ];
  }

  /**
   * Каталог и «Топ анкеты»: все верифицированные опубликованные анкеты остаются в обычной выдаче.
   * Оплаченный показ открывает контакты (isPlacementActive), а фильтр «С контактами» — activeContactsOnly.
   */
  private publicVisibilityConditions() {
    return [...this.basePublicProfileConditions()];
  }

  /** Проставляет isPlacementActive по активному окну показа или бессрочному размещению. */
  private async withPlacementActiveFlag<T extends ModelProfile>(rows: T[]): Promise<Array<T & { isPlacementActive: boolean }>> {
    if (rows.length === 0) return [];
    const activeRows = await this.db
      .select({ modelProfileId: modelPlacementSlots.modelProfileId })
      .from(modelPlacementSlots)
      .where(and(
        inArray(modelPlacementSlots.modelProfileId, rows.map((r) => r.id)),
        sql`${modelPlacementSlots.startsAt} <= now()`,
        sql`${modelPlacementSlots.endsAt} > now()`,
      ));
    const activeIds = new Set(activeRows.map((r: { modelProfileId: string }) => r.modelProfileId));
    return rows.map((r) => {
      const active = Boolean(r.permanentPlacement) || activeIds.has(r.id);
      return {
        ...r,
        isPlacementActive: active,
        // В оплаченный день модель автоматически «В смене», вне показа — «Не в смене».
        availabilityStatus: active ? ('in_shift' as const) : ('offline' as const),
      };
    });
  }

  /**
   * Найти профиль по ID
   */
  async findById(id: string): Promise<ModelProfile | null> {
    const found = await this.db.select().from(modelProfiles).where(eq(modelProfiles.id, id)).limit(1);
    return found[0] || null;
  }

  /** Условия WHERE, общие для getCatalog() и countCatalog() — держать в одном месте, чтобы total совпадал со списком. */
  private buildCatalogConditions(filters?: CatalogFilters): any[] {
    const conditions: any[] = [];

    if (filters?.managerId) {
      conditions.push(eq(modelProfiles.managerId, filters.managerId));
    }

    if (filters?.availabilityStatus) {
      if (filters.availabilityStatus === 'online' && !filters.includeDrafts) {
        // Публичный фильтр «Только онлайн» = модели «В смене» прямо сейчас (активный оплаченный день и открытые контакты).
        conditions.push(this.activePlacementCondition(), eq(modelProfiles.contactsHidden, false));
      } else {
        conditions.push(eq(modelProfiles.availabilityStatus, filters.availabilityStatus));
      }
    }

    if (filters?.verificationStatus) {
      conditions.push(eq(modelProfiles.verificationStatus, filters.verificationStatus));
    }

    if (filters?.eliteStatus === true) {
      conditions.push(eq(modelProfiles.eliteStatus, true));
    }

    if (filters?.search?.trim()) {
      if (filters.includeDrafts) {
        const pattern = escapeLikePattern(filters.search);
        conditions.push(
          or(
            ilike(modelProfiles.displayName, pattern),
            ilike(modelProfiles.slug, pattern),
            exists(
              this.db
                .select({ id: users.id })
                .from(users)
                .where(and(eq(users.id, modelProfiles.userId), ilike(users.login, pattern))),
            ),
          ),
        );
      } else {
        conditions.push(ilike(modelProfiles.displayName, `%${filters.search.trim()}%`));
      }
    }

    if (filters?.isPublished != null) {
      conditions.push(eq(modelProfiles.isPublished, filters.isPublished));
    }

    if (filters?.verificationStatus === 'pending') {
      conditions.push(inArray(modelProfiles.verificationStatus, ['pending', 'video_required', 'document_required']));
    } else if (filters?.verificationStatus) {
      conditions.push(eq(modelProfiles.verificationStatus, filters.verificationStatus));
    }

    if (filters?.city) {
      conditions.push(sql`${modelProfiles.physicalAttributes}->>'city' = ${filters.city}`);
    }

    if (filters?.country) {
      conditions.push(sql`${modelProfiles.physicalAttributes}->>'country' = ${filters.country}`);
    }

    this.pushNumericJsonbRange(conditions, 'age', filters?.ageMin, filters?.ageMax);
    this.pushNumericJsonbRange(conditions, 'height', filters?.heightMin, filters?.heightMax);
    this.pushNumericJsonbRange(conditions, 'weight', filters?.weightMin, filters?.weightMax);
    this.pushNumericJsonbRange(conditions, 'bustSize', filters?.bustMin, filters?.bustMax);

    if (filters?.priceMin != null && Number.isFinite(filters.priceMin)) {
      conditions.push(sql`${modelProfiles.rateHourly} >= ${filters.priceMin}`);
    }
    if (filters?.priceMax != null && Number.isFinite(filters.priceMax)) {
      conditions.push(sql`${modelProfiles.rateHourly} <= ${filters.priceMax}`);
    }

    if (filters?.districtOrMetro?.trim()) {
      const pattern = escapeLikePattern(filters.districtOrMetro);
      conditions.push(
        sql`(${modelProfiles.physicalAttributes}->>'district' ILIKE ${pattern} ESCAPE '\\' OR ${modelProfiles.physicalAttributes}->>'metro' ILIKE ${pattern} ESCAPE '\\')`,
      );
    }

    if (filters?.premiumOnly) {
      conditions.push(sql`${modelProfiles.rateHourly} >= ${PREMIUM_MIN_HOURLY_RATE_KOPECKS / 100}`);
    }

    if (filters?.hasVideoOnly) {
      // Верификационные ролики — не публичное видео анкеты, в фильтр «Только с видео» не входят.
      conditions.push(sql`EXISTS (
        SELECT 1 FROM ${mediaFiles}
        WHERE ${mediaFiles.modelId} = ${modelProfiles.id}
          AND ${mediaFiles.fileType} = 'video'
          AND (${mediaFiles.albumCategory} IS NULL OR ${mediaFiles.albumCategory} NOT IN ('verified', 'verification_video'))
          AND ${mediaFiles.moderationStatus} = 'approved'
          AND ${mediaFiles.isPublicVisible} IS NOT FALSE
      )`);
    }

    if (filters?.createdAfter) {
      const ts = Date.parse(filters.createdAfter);
      if (Number.isFinite(ts)) {
        const afterDate = new Date(ts);
        conditions.push(
          filters?.featuredNewFirst
            ? or(eq(modelProfiles.isFeaturedNew, true), gte(modelProfiles.createdAt, afterDate))
            : gte(modelProfiles.createdAt, afterDate),
        );
      }
    } else if (filters?.featuredNewFirst) {
      conditions.push(eq(modelProfiles.isFeaturedNew, true));
    }

    if (filters?.excludeIds && filters.excludeIds.length > 0) {
      conditions.push(notInArray(modelProfiles.id, filters.excludeIds));
    }

    if (filters?.programIds && filters.programIds.length > 0) {
      conditions.push(
        exists(
          this.db
            .select({ id: modelProfilePrograms.programId })
            .from(modelProfilePrograms)
            .innerJoin(modelPrograms, eq(modelPrograms.id, modelProfilePrograms.programId))
            .where(and(
              eq(modelProfilePrograms.modelId, modelProfiles.id),
              eq(modelPrograms.isActive, true),
              // Анкета может быть привязана как к самому шаблону, так и к его копии, настроенной моделью/админом
              sql`(${inArray(modelProfilePrograms.programId, filters.programIds)} OR ${inArray(modelPrograms.sourceProgramId, filters.programIds)})`,
            )),
        ),
      );
    }

    if (filters?.activeContactsOnly) {
      conditions.push(eq(modelProfiles.contactsHidden, false), this.activePlacementCondition());
    }

    const publicCatalogOnly = !filters?.managerId && !filters?.includeDrafts;
    if (publicCatalogOnly) {
      // Гости видят верифицированные опубликованные анкеты (в т.ч. без активного показа, но с закрытыми контактами).
      conditions.push(...this.publicVisibilityConditions());
    }

    return conditions;
  }

  /** Безопасный диапазон по числовому полю JSONB: строки/пустые значения в старых анкетах не роняют запрос. */
  private pushNumericJsonbRange(conditions: any[], key: string, min?: number, max?: number): void {
    const hasMin = min != null && Number.isFinite(min);
    const hasMax = max != null && Number.isFinite(max);
    if (!hasMin && !hasMax) return;
    const expr = sql`CASE WHEN jsonb_typeof(${modelProfiles.physicalAttributes}->${key}) = 'number' THEN (${modelProfiles.physicalAttributes}->>${key})::numeric WHEN coalesce(${modelProfiles.physicalAttributes}->>${key}, '') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (${modelProfiles.physicalAttributes}->>${key})::numeric ELSE NULL END`;
    if (hasMin) conditions.push(sql`${expr} >= ${min}`);
    if (hasMax) conditions.push(sql`${expr} <= ${max}`);
  }

  /**
   * Получить каталог моделей с фильтрацией
   */
  async getCatalog(filters?: CatalogFilters): Promise<ModelProfile[]> {
    const conditions = this.buildCatalogConditions(filters);

    // Sorting
    const orderFunc = filters?.order === 'asc' ? asc : desc;
    let orderByColumn: any = null;
    let rawOrder: ReturnType<typeof sql> | null = null;
    switch (filters?.orderBy) {
      case 'rating':
        orderByColumn = modelProfiles.ratingReliability;
        break;
      case 'createdAt':
        orderByColumn = modelProfiles.createdAt;
        break;
      case 'price':
        // Анкеты без указанной ставки — в конец. ASC/DESC обязан идти ДО NULLS LAST.
        rawOrder = filters?.order === 'asc'
          ? sql`${modelProfiles.rateHourly} ASC NULLS LAST`
          : sql`${modelProfiles.rateHourly} DESC NULLS LAST`;
        break;
      case 'displayName':
      default:
        // en_US.utf8 collation в БД сортирует регистрозависимо (сначала все имена с
        // заглавной буквы, потом все со строчной) — lower() даёт нормальный А-Я/A-Z.
        orderByColumn = sql`lower(${modelProfiles.displayName})`;
    }

    const limit = filters?.limit ?? 50;
    const offset = filters?.offset ?? 0;
    const isPublicCatalog = !filters?.managerId && !filters?.includeDrafts;
    // Продвигаемые анкеты идут первыми и на дефолтной выдаче, и при любом поиске/фильтрах
    // (поиск по имени, метро, цене, программам и т.п.), независимо от выбранной сортировки.
    const hasSearchOrFilters = Boolean(
      filters?.search?.trim() ||
      filters?.availabilityStatus ||
      filters?.eliteStatus ||
      filters?.ageMin != null || filters?.ageMax != null ||
      filters?.heightMin != null || filters?.heightMax != null ||
      filters?.weightMin != null || filters?.weightMax != null ||
      filters?.bustMin != null || filters?.bustMax != null ||
      filters?.priceMin != null || filters?.priceMax != null ||
      filters?.districtOrMetro?.trim() ||
      filters?.premiumOnly ||
      filters?.hasVideoOnly ||
      filters?.programIds?.length ||
      filters?.activeContactsOnly ||
      filters?.createdAfter,
    );
    const boostFirst = isPublicCatalog && (hasSearchOrFilters || !filters?.orderBy || filters.orderBy === 'rating');

    let qb = this.db.select().from(modelProfiles);

    if (conditions.length > 0) {
      qb = qb.where(and(...conditions));
    }

    const secondaryOrder = rawOrder ?? orderFunc(orderByColumn);
    // FIFO-очередь продвижения: внутри бустнутых первым идёт тот, кто раньше оплатил буст.
    // Модели «В смене» (активный оплаченный день) всегда поднимаются вверх каталога и поиска.
    const onShiftFirst = isPublicCatalog ? [desc(sql`(${this.activePlacementCondition()})`)] : [];
    const orderings = filters?.featuredNewFirst && isPublicCatalog
      ? [
          desc(modelProfiles.isFeaturedNew),
          sql`${modelProfiles.featuredNewAt} ASC NULLS LAST`,
          ...onShiftFirst,
          ...(boostFirst
            ? [desc(this.activeBoostCondition()), sql`${this.minActiveBoostStartsAt()} ASC NULLS LAST`]
            : []),
          secondaryOrder,
          desc(modelProfiles.createdAt),
        ]
      : boostFirst
      ? [
          ...onShiftFirst,
          desc(this.activeBoostCondition()),
          sql`${this.minActiveBoostStartsAt()} ASC NULLS LAST`,
          secondaryOrder,
          desc(modelProfiles.createdAt),
        ]
      : [...onShiftFirst, secondaryOrder];

    const rows = await qb
      .orderBy(...orderings)
      .limit(limit)
      .offset(offset);
    return this.withPlacementActiveFlag(await this.withTelegramFallback(rows));
  }

  /**
   * Если модель зарегистрировалась через Telegram и не заполняла «Telegram» в контактах анкеты —
   * подставляем @username её аккаунта, чтобы плитка Telegram в анкете работала сразу.
   */
  private async withTelegramFallback<T extends ModelProfile>(rows: T[]): Promise<T[]> {
    const missingUserIds = [...new Set(
      rows.filter((r) => !r.contactsHidden && !r.contactTelegram?.trim()).map((r) => r.userId),
    )];
    if (missingUserIds.length === 0) return rows;
    const tgRows = await this.db
      .select({ id: users.id, telegramUsername: users.telegramUsername })
      .from(users)
      .where(inArray(users.id, missingUserIds));
    const byId = new Map<string, string>(
      tgRows.filter((u: any) => u.telegramUsername).map((u: any) => [u.id, `@${String(u.telegramUsername).replace(/^@+/, '')}`]),
    );
    return rows.map((r) => {
      const fallback = !r.contactsHidden && !r.contactTelegram?.trim() ? byId.get(r.userId) : null;
      return fallback ? { ...r, contactTelegram: fallback } : r;
    });
  }

  /** Продвигаемые анкеты для блока на главной: активные home-бусты + закреплённые админом, единая FIFO-очередь. */
  async findPromotedPublic(city?: string, limit = 24): Promise<ModelProfile[]> {
    const conditions = [
      ...this.publicVisibilityConditions(),
      or(this.activeBoostCondition('home'), eq(modelProfiles.isFeaturedTop, true)),
    ];
    if (city?.trim()) {
      conditions.push(sql`${modelProfiles.physicalAttributes}->>'city' = ${city.trim()}`);
    }

    const rows = await this.db
      .select()
      .from(modelProfiles)
      .where(and(...conditions))
      .orderBy(
        sql`LEAST(COALESCE(${modelProfiles.featuredTopAt}, TIMESTAMPTZ 'infinity'), COALESCE(${this.minActiveBoostStartsAt('home')}, TIMESTAMPTZ 'infinity')) ASC`,
        asc(modelProfiles.createdAt),
      )
      .limit(Math.min(24, Math.max(1, limit)));
    return this.withPlacementActiveFlag(await this.withTelegramFallback(rows));
  }

  /** Ручные флаги витрины от администрации: закрепление в «Топ анкеты» / «Новые» и бессрочный показ. */
  async setFeatured(id: string, patch: { top?: boolean; fresh?: boolean; permanent?: boolean }): Promise<ModelProfile> {
    const current = await this.findById(id);
    if (!current) throw new NotFoundException('Profile not found');

    const updates: Partial<NewModelProfile> = { updatedAt: new Date() };
    if (patch.top !== undefined) {
      updates.isFeaturedTop = patch.top;
      if (patch.top && !current.isFeaturedTop) updates.featuredTopAt = new Date();
      if (!patch.top) updates.featuredTopAt = null;
    }
    if (patch.fresh !== undefined) {
      updates.isFeaturedNew = patch.fresh;
      if (patch.fresh && !current.isFeaturedNew) updates.featuredNewAt = new Date();
      if (!patch.fresh) updates.featuredNewAt = null;
    }
    if (patch.permanent !== undefined) {
      updates.permanentPlacement = patch.permanent;
    }

    const [updated] = await this.db.update(modelProfiles).set(updates).where(eq(modelProfiles.id, id)).returning();
    return updated;
  }

  /** Общее число моделей, подходящих под те же фильтры, что и getCatalog() (без limit/offset) — для пагинации. */
  async countCatalog(filters?: CatalogFilters): Promise<number> {
    const conditions = this.buildCatalogConditions(filters);

    let qb = this.db.select({ value: count() }).from(modelProfiles);
    if (conditions.length > 0) {
      qb = qb.where(and(...conditions));
    }

    const [row] = await qb;
    return Number(row?.value ?? 0);
  }

  /** Обогащение списка анкет для админки: логин аккаунта, активный показ, следующий оплаченный слот и активный буст. */
  async getAdminListEnrichment(profileIds: string[]): Promise<Map<string, {
    userLogin: string | null;
    activeSlotEndsAt: string | null;
    nextSlotStartsAt: string | null;
    activeBoostTier: 'home' | 'catalog' | null;
    activeBoostEndsAt: string | null;
  }>> {
    const result = new Map<string, {
      userLogin: string | null;
      activeSlotEndsAt: string | null;
      nextSlotStartsAt: string | null;
      activeBoostTier: 'home' | 'catalog' | null;
      activeBoostEndsAt: string | null;
    }>();
    if (profileIds.length === 0) return result;

    const toIso = (v: unknown): string | null => {
      if (!v) return null;
      const d = v instanceof Date ? v : new Date(String(v));
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    };

    const query = await this.db.execute(sql`
      SELECT p.id,
             u.login AS user_login,
             (SELECT MAX(s.ends_at) FROM model_placement_slots s
                WHERE s.model_profile_id = p.id AND s.starts_at <= NOW() AND s.ends_at > NOW()) AS active_slot_ends_at,
             (SELECT MIN(s.starts_at) FROM model_placement_slots s
                WHERE s.model_profile_id = p.id AND s.starts_at > NOW()) AS next_slot_starts_at,
             (SELECT b.tier FROM model_boosts b
                WHERE b.model_profile_id = p.id AND b.ends_at > NOW()
                ORDER BY (b.tier = 'home') DESC, b.ends_at DESC LIMIT 1) AS active_boost_tier,
             (SELECT MAX(b.ends_at) FROM model_boosts b
                WHERE b.model_profile_id = p.id AND b.ends_at > NOW()) AS active_boost_ends_at
      FROM model_profiles p
      LEFT JOIN users u ON u.id = p.user_id
      WHERE p.id IN (${sql.join(profileIds.map((id) => sql`${id}::uuid`), sql`, `)})
    `);
    const rows: any[] = Array.isArray(query) ? query : (query?.rows ?? []);
    for (const row of rows) {
      const tier = row.active_boost_tier === 'home' || row.active_boost_tier === 'catalog' ? row.active_boost_tier : null;
      result.set(String(row.id), {
        userLogin: row.user_login ? String(row.user_login) : null,
        activeSlotEndsAt: toIso(row.active_slot_ends_at),
        nextSlotStartsAt: toIso(row.next_slot_starts_at),
        activeBoostTier: tier,
        activeBoostEndsAt: toIso(row.active_boost_ends_at),
      });
    }
    return result;
  }

  /** Активный общий справочник шаблонов программ и дополнительных услуг (без личных программ моделей). */
  async getProgramCatalog(): Promise<ModelProgram[]> {
    return this.db
      .select()
      .from(modelPrograms)
      .where(and(eq(modelPrograms.isActive, true), isNull(modelPrograms.ownerModelId)))
      .orderBy(asc(modelPrograms.sortOrder), asc(modelPrograms.name));
  }

  /** Данные для редактора анкеты модели: общие шаблоны + её собственные позиции/настройки + выбранные id. */
  async getModelProgramEditorState(modelId: string, db: any = this.db): Promise<ModelProgramEditorState> {
    const [catalog, own, selected] = await Promise.all([
      db
        .select()
        .from(modelPrograms)
        .where(and(eq(modelPrograms.isActive, true), isNull(modelPrograms.ownerModelId)))
        .orderBy(asc(modelPrograms.sortOrder), asc(modelPrograms.name)),
      db
        .select()
        .from(modelPrograms)
        .where(eq(modelPrograms.ownerModelId, modelId))
        .orderBy(asc(modelPrograms.createdAt), asc(modelPrograms.name)),
      db
        .select({ programId: modelProfilePrograms.programId })
        .from(modelProfilePrograms)
        .where(eq(modelProfilePrograms.modelId, modelId)),
    ]);
    return {
      catalog,
      own,
      selectedProgramIds: selected.map((row: { programId: string }) => row.programId),
    };
  }

  /**
   * Атомарно сохранить собственные программы/настройки модели и выбранные позиции.
   * - upserts создаёт/обновляет личные позиции или переопределения шаблонов (тёплая встреча, выезд);
   * - «Выезд» (well-known) нельзя удалить — его можно только включить/выключить и настроить;
   * - selectedIds — id общих шаблонов и уже существующих личных позиций.
   */
  async syncModelPrograms(
    modelId: string,
    input: {
      selectedIds?: string[];
      upserts?: Array<{
        clientKey: string;
        id?: string;
        sourceProgramId?: string;
        kind: 'program' | 'addon';
        name: string;
        description?: string | null;
        durationMinutes?: number | null;
        price?: string | null;
        priceFrom?: boolean;
        priceLabel?: string | null;
        selected: boolean;
      }>;
      deleteIds?: string[];
    },
  ): Promise<ModelProgramEditorState> {
    return this.db.transaction(async (tx: any) => {
      const profile = await tx
        .select({ id: modelProfiles.id })
        .from(modelProfiles)
        .where(eq(modelProfiles.id, modelId))
        .limit(1);
      if (!profile[0]) throw new NotFoundException('Profile not found');

      const ownRows: ModelProgram[] = await tx
        .select()
        .from(modelPrograms)
        .where(eq(modelPrograms.ownerModelId, modelId));
      const templates: ModelProgram[] = await tx
        .select()
        .from(modelPrograms)
        .where(and(isNull(modelPrograms.ownerModelId), eq(modelPrograms.isActive, true)));
      const templateById = new Map(templates.map((t) => [t.id, t]));

      // 1. Удаление личных программ (кроме well-known «Выезд» с живым шаблоном —
      //    осиротевшие копии, чей шаблон уже удалён из справочника, удалять можно)
      const deleteIds = [...new Set(input.deleteIds ?? [])];
      for (const deleteId of deleteIds) {
        const row = ownRows.find((r) => r.id === deleteId);
        if (!row) throw new BadRequestException('Можно удалить только собственную программу или допуслугу');
        if (row.category === 'travel' && row.sourceProgramId) {
          throw new BadRequestException('Услугу «Выезд» можно только включить или выключить, но не удалить');
        }
        await tx.delete(modelPrograms).where(and(eq(modelPrograms.id, deleteId), eq(modelPrograms.ownerModelId, modelId)));
      }

      // 2. Создание/обновление личных позиций и переопределений шаблонов
      const selectedOwnIds = new Set<string>();
      for (const item of input.upserts ?? []) {
        const name = (item.name ?? '').trim();
        if (!name) throw new BadRequestException('Укажите название программы или услуги');
        if (name.length > 150) throw new BadRequestException('Название слишком длинное (максимум 150 символов)');
        const description = item.description?.trim() || null;
        if (description && description.length > 2000) throw new BadRequestException('Описание слишком длинное (максимум 2000 символов)');

        let price: string | null = null;
        if (item.price !== undefined && item.price !== null && String(item.price).trim() !== '') {
          const num = Number(item.price);
          if (!Number.isFinite(num) || num < 0 || num > 10_000_000) {
            throw new BadRequestException('Некорректная цена');
          }
          price = num.toFixed(2);
        }

        let existing: ModelProgram | undefined;
        let source: ModelProgram | undefined;
        if (item.id) {
          existing = ownRows.find((r) => r.id === item.id);
          if (!existing) throw new BadRequestException('Собственная программа не найдена');
          if (existing.sourceProgramId) source = templateById.get(existing.sourceProgramId);
        } else if (item.sourceProgramId) {
          source = templateById.get(item.sourceProgramId);
          if (!source) throw new BadRequestException('Шаблон программы не найден или неактивен');
          existing = ownRows.find((r) => r.sourceProgramId === source!.id);
        }

        const kind = source ? source.kind : item.kind;
        if (kind !== 'program' && kind !== 'addon') throw new BadRequestException('Некорректный тип позиции');
        const category = source
          ? source.category
          : existing
            ? existing.category
            : kind === 'program'
              ? 'all_inclusive'
              : 'additional';

        let durationMinutes: number | null = null;
        if (kind === 'program' || category === 'travel') {
          const rawDuration = item.durationMinutes ?? (existing ? existing.durationMinutes : source?.durationMinutes);
          if (rawDuration !== null && rawDuration !== undefined) {
            const d = Number(rawDuration);
            if (!Number.isInteger(d) || d < 1 || d > 1440) {
              throw new BadRequestException('Некорректная длительность (от 1 до 1440 минут)');
            }
            durationMinutes = d;
          }
        }

        const values = {
          kind,
          category,
          name,
          russianName: null,
          description,
          price,
          priceFrom: Boolean(item.priceFrom),
          // Если модель задала свою цену — старый текстовый ценник шаблона («от 2 часов…») уступает ей место,
          // иначе оставляем заданную подпись либо подпись шаблона (например, для «Выезда»).
          priceLabel: price ? (item.priceLabel?.trim() || null) : (item.priceLabel?.trim() || source?.priceLabel || existing?.priceLabel || null),
          durationMinutes,
          updatedAt: new Date(),
        };

        let savedId: string;
        if (existing) {
          const updated = await tx
            .update(modelPrograms)
            .set(values)
            .where(and(eq(modelPrograms.id, existing.id), eq(modelPrograms.ownerModelId, modelId)))
            .returning({ id: modelPrograms.id });
          savedId = updated[0].id;
        } else {
          const inserted = await tx
            .insert(modelPrograms)
            .values({
              ...values,
              slug: `custom-${modelId.slice(0, 8)}-${randomUUID().slice(0, 8)}`,
              ownerModelId: modelId,
              sourceProgramId: source?.id ?? null,
              sections: source?.sections ?? null,
            })
            .returning({ id: modelPrograms.id });
          savedId = inserted[0].id;
        }
        if (item.selected) selectedOwnIds.add(savedId);
      }

      // 3. Итоговый набор выбранных позиций: активные общие шаблоны + личные позиции (кроме удалённых)
      const deletedSet = new Set(deleteIds);
      const finalIds = new Set<string>();
      for (const selectedId of input.selectedIds ?? []) {
        if (deletedSet.has(selectedId)) continue;
        if (templateById.has(selectedId)) {
          // Если модель уже настроила этот шаблон под себя — подключаем её копию, а не сырой шаблон
          const override = ownRows.find((r) => r.sourceProgramId === selectedId && !deletedSet.has(r.id));
          finalIds.add(override ? override.id : selectedId);
        } else if (ownRows.some((r) => r.id === selectedId)) {
          finalIds.add(selectedId);
        } else {
          throw new BadRequestException('Некоторые программы не найдены или больше недоступны');
        }
      }
      for (const ownId of selectedOwnIds) finalIds.add(ownId);

      await tx.delete(modelProfilePrograms).where(eq(modelProfilePrograms.modelId, modelId));
      if (finalIds.size > 0) {
        await tx.insert(modelProfilePrograms).values(
          [...finalIds].map((programId) => ({ modelId, programId })),
        );
      }

      return this.getModelProgramEditorState(modelId, tx);
    });
  }

  /** Категории, допустимые для каждого вида позиции (допы не бывают «почасовыми» и т.п.). */
  private static readonly KIND_CATEGORIES: Record<ModelProgram['kind'], ModelProgram['category'][]> = {
    program: ['hourly', '90_minutes', '120_minutes', 'vip', 'consumption', 'all_inclusive'],
    addon: ['additional', 'travel'],
  };

  private assertKindCategory(kind: ModelProgram['kind'], category: ModelProgram['category']): void {
    if (!ModelsService.KIND_CATEGORIES[kind]?.includes(category)) {
      throw new BadRequestException(
        `Категория «${category}» недоступна для вида «${kind === 'program' ? 'программа' : 'допуслуга'}»`,
      );
    }
  }

  /** Весь общий справочник программ/допуслуг для админки, включая неактивные (без личных программ моделей). */
  async listProgramsAdmin(): Promise<ModelProgram[]> {
    return this.db
      .select()
      .from(modelPrograms)
      .where(isNull(modelPrograms.ownerModelId))
      .orderBy(asc(modelPrograms.kind), asc(modelPrograms.sortOrder), asc(modelPrograms.name));
  }

  async createProgram(data: {
    slug: string;
    kind: ModelProgram['kind'];
    category: ModelProgram['category'];
    name: string;
    russianName?: string | null;
    description?: string | null;
    price?: number | null;
    priceFrom?: boolean;
    priceLabel?: string | null;
    durationMinutes?: number | null;
    mastersCount?: number | null;
    sections?: ModelProgram['sections'];
    sortOrder?: number;
    isActive?: boolean;
  }): Promise<ModelProgram> {
    this.assertKindCategory(data.kind, data.category);
    const existing = await this.db
      .select({ id: modelPrograms.id })
      .from(modelPrograms)
      .where(eq(modelPrograms.slug, data.slug));
    if (existing.length > 0) throw new ConflictException('Позиция с таким slug уже существует');

    const created = await this.db
      .insert(modelPrograms)
      .values({
        slug: data.slug,
        kind: data.kind,
        category: data.category,
        name: data.name,
        russianName: data.russianName ?? null,
        description: data.description ?? null,
        price: data.price != null ? data.price.toString() : null,
        priceFrom: data.priceFrom ?? false,
        priceLabel: data.priceLabel ?? null,
        durationMinutes: data.durationMinutes ?? null,
        mastersCount: data.mastersCount ?? null,
        sections: data.sections ?? null,
        sortOrder: data.sortOrder ?? 0,
        isActive: data.isActive ?? true,
        updatedAt: new Date(),
      })
      .returning();
    return created[0];
  }

  async updateProgram(
    id: string,
    patch: Partial<{
      slug: string;
      kind: ModelProgram['kind'];
      category: ModelProgram['category'];
      name: string;
      russianName: string | null;
      description: string | null;
      price: number | null;
      priceFrom: boolean;
      priceLabel: string | null;
      durationMinutes: number | null;
      mastersCount: number | null;
      sections: ModelProgram['sections'] | null;
      sortOrder: number;
      isActive: boolean;
    }>,
  ): Promise<ModelProgram> {
    if (patch.kind || patch.category) {
      const current = await this.db
        .select({ kind: modelPrograms.kind, category: modelPrograms.category })
        .from(modelPrograms)
        .where(eq(modelPrograms.id, id));
      if (!current[0]) throw new NotFoundException('Программа не найдена');
      this.assertKindCategory(patch.kind ?? current[0].kind, patch.category ?? current[0].category);
    }
    if (patch.slug) {
      const existing = await this.db
        .select({ id: modelPrograms.id })
        .from(modelPrograms)
        .where(and(eq(modelPrograms.slug, patch.slug)));
      if (existing.length > 0 && existing[0].id !== id) {
        throw new ConflictException('Позиция с таким slug уже существует');
      }
    }

    const values: Record<string, unknown> = { ...patch, updatedAt: new Date() };
    if (patch.price != null) values.price = patch.price.toString();

    const updated = await this.db
      .update(modelPrograms)
      .set(values)
      .where(eq(modelPrograms.id, id))
      .returning();
    if (!updated[0]) throw new NotFoundException('Программа не найдена');
    return updated[0];
  }

  /**
   * Удаление позиции справочника: вместе с ней убираем личные копии-переопределения
   * моделей (sourceProgramId = шаблон) — иначе удалённая программа «остаётся» у анкет
   * и её невозможно снять ни из админки, ни из редактора модели.
   */
  async deleteProgram(id: string): Promise<void> {
    await this.db.transaction(async (tx: any) => {
      const overrides = await tx
        .select({ id: modelPrograms.id })
        .from(modelPrograms)
        .where(eq(modelPrograms.sourceProgramId, id));
      const overrideIds = overrides.map((o: { id: string }) => o.id);
      if (overrideIds.length > 0) {
        await tx.delete(modelProfilePrograms).where(inArray(modelProfilePrograms.programId, overrideIds));
        await tx.delete(modelPrograms).where(inArray(modelPrograms.id, overrideIds));
      }
      const deleted = await tx.delete(modelPrograms).where(eq(modelPrograms.id, id)).returning();
      if (!deleted[0]) throw new NotFoundException('Программа не найдена');
    });
  }

  /**
   * Позиции, выбранные в конкретной анкете; неактивные программы из публичного ответа исчезают.
   * Если модель настроила шаблон под себя (ownerModelId = modelId, sourceProgramId = шаблон),
   * в публичном ответе шаблон заменяется её собственной версией (цена, длительность, описание).
   */
  async getProgramsForModel(modelId: string): Promise<ModelProgram[]> {
    const rows = await this.db
      .select({ program: modelPrograms })
      .from(modelProfilePrograms)
      .innerJoin(modelPrograms, eq(modelProfilePrograms.programId, modelPrograms.id))
      .where(and(
        eq(modelProfilePrograms.modelId, modelId),
        eq(modelPrograms.isActive, true),
        sql`(${modelPrograms.ownerModelId} IS NULL OR ${modelPrograms.ownerModelId} = ${modelId})`,
      ))
      .orderBy(asc(modelPrograms.sortOrder), asc(modelPrograms.name));
    const programs: ModelProgram[] = rows.map((row: { program: ModelProgram }) => row.program);
    const selectedIds = new Set<string>(programs.map((p: ModelProgram) => p.id));
    const overrides: ModelProgram[] = await this.db
      .select()
      .from(modelPrograms)
      .where(and(
        eq(modelPrograms.ownerModelId, modelId),
        eq(modelPrograms.isActive, true),
        inArray(modelPrograms.sourceProgramId, [...selectedIds]),
      ));
    if (overrides.length === 0) return programs;
    const overrideBySource = new Map<string, ModelProgram>(overrides.map((o: ModelProgram) => [o.sourceProgramId!, o]));
    return programs.map((p: ModelProgram) => overrideBySource.get(p.id) ?? p);
  }

  /**
   * Атомарно обновить поля анкеты и скопировать выбранные админом шаблоны справочника
   * в собственные программы модели (ownerModelId = id, sourceProgramId = templateId).
   * Если копия шаблона уже есть (модель настроила её под себя) — она сохраняется без перезаписи.
   * Полностью собственные программы модели (sourceProgramId IS NULL) при правке админом
   * не отвязываются — кроме явно переданных в detachProgramIds, которые удаляются вместе с анкетой
   * (осиротевшие копии удалённых из справочника шаблонов и позиции, которые модель больше не ведёт).
   */
  async updateProfileWithPrograms(
    id: string,
    updates: Partial<NewModelProfile>,
    programIds: string[],
    detachProgramIds: string[] = [],
  ): Promise<ModelProfile> {
    const uniqueProgramIds = [...new Set(programIds)];
    const detachSet = new Set(detachProgramIds ?? []);

    return this.db.transaction(async (tx: any) => {
      const templates: ModelProgram[] = uniqueProgramIds.length > 0
        ? await tx
            .select()
            .from(modelPrograms)
            .where(and(inArray(modelPrograms.id, uniqueProgramIds), eq(modelPrograms.isActive, true), isNull(modelPrograms.ownerModelId)))
        : [];
      if (templates.length !== uniqueProgramIds.length) {
        throw new BadRequestException('Некоторые программы не найдены или больше недоступны');
      }

      const updated = await tx
        .update(modelProfiles)
        .set({ ...updates, updatedAt: new Date() })
        .where(eq(modelProfiles.id, id))
        .returning();
      if (!updated[0]) throw new NotFoundException('Profile not found');

      const ownRows: ModelProgram[] = await tx
        .select()
        .from(modelPrograms)
        .where(eq(modelPrograms.ownerModelId, id));
      const overrideBySource = new Map<string, ModelProgram>(
        ownRows.filter((r) => r.sourceProgramId).map((r) => [r.sourceProgramId!, r]),
      );

      const finalProgramIds: string[] = [];
      for (const tpl of templates) {
        const existingOverride = overrideBySource.get(tpl.id);
        if (existingOverride) {
          finalProgramIds.push(existingOverride.id);
        } else {
          const inserted = await tx
            .insert(modelPrograms)
            .values({
              slug: `custom-${id.slice(0, 8)}-${randomUUID().slice(0, 8)}`,
              kind: tpl.kind,
              category: tpl.category,
              name: tpl.name,
              russianName: tpl.russianName,
              description: tpl.description,
              price: tpl.price,
              priceFrom: tpl.priceFrom,
              priceLabel: tpl.priceLabel,
              durationMinutes: tpl.durationMinutes,
              mastersCount: tpl.mastersCount,
              sections: tpl.sections,
              sortOrder: tpl.sortOrder,
              isActive: true,
              ownerModelId: id,
              sourceProgramId: tpl.id,
            })
            .returning({ id: modelPrograms.id });
          finalProgramIds.push(inserted[0].id);
        }
      }
      for (const row of ownRows) {
        if (!row.sourceProgramId) {
          if (detachSet.has(row.id)) {
            await tx.delete(modelPrograms).where(eq(modelPrograms.id, row.id));
            continue;
          }
          finalProgramIds.push(row.id);
        }
      }

      await tx.delete(modelProfilePrograms).where(eq(modelProfilePrograms.modelId, id));
      if (finalProgramIds.length > 0) {
        await tx.insert(modelProfilePrograms).values(
          finalProgramIds.map((programId) => ({ modelId: id, programId })),
        );
      }

      if ('verificationStatus' in updates || 'isPublished' in updates) {
        await ensureStarterPlacement(tx, updated[0]);
      }
      return updated[0];
    });
  }

  /**
   * Обновить профиль модели
   */
  async updateProfile(id: string, updates: Partial<NewModelProfile>): Promise<ModelProfile> {
    const patch: Record<string, unknown> = { ...updates };
    if (Object.prototype.hasOwnProperty.call(patch, 'mainPhotoUrl') && patch.mainPhotoUrl === '') {
      patch.mainPhotoUrl = null;
    }
    if (!Object.values(patch).some((v) => v !== undefined)) {
      // Контроллер мог вырезать все поля по правам (например, contactsHidden у модели) — не вызываем Drizzle .set({}).
      const current = await this.findById(id);
      if (!current) throw new NotFoundException('Profile not found');
      return current;
    }
    const updated = await this.db.update(modelProfiles).set(patch as Partial<NewModelProfile>).where(eq(modelProfiles.id, id)).returning();

    if (!updated || updated.length === 0) {
      throw new NotFoundException('Profile not found');
    }

    if ('verificationStatus' in updates || 'isPublished' in updates) {
      await ensureStarterPlacement(this.db, updated[0]);
    }
    return updated[0];
  }

  /**
   * Обновить статус доступности. nextAvailableAt — когда модель сама укажет, во сколько
   * снова свободна (только для status='offline'); если не передано — дефолт +1 час.
   */
  async updateAvailability(
    userId: string,
    status: 'offline' | 'online' | 'in_shift' | 'busy',
    nextAvailableAt?: Date | null,
  ): Promise<ModelProfile> {
    const profile = await this.findByUserId(userId);

    if (!profile) {
      throw new NotFoundException('Profile not found');
    }

    const updated = await this.db.update(modelProfiles)
      .set({
        availabilityStatus: status,
        nextAvailableAt: status === 'offline' ? (nextAvailableAt ?? new Date(Date.now() + 3600000)) : null,
      })
      .where(eq(modelProfiles.userId, userId))
      .returning();

    return updated[0];
  }

  /** Менеджер, к которому привязан сотрудник (employee_profiles.managerId) — null, если сотрудник ни к кому не привязан. */
  async getEmployeeManagerId(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ managerId: employeeProfiles.managerId })
      .from(employeeProfiles)
      .where(eq(employeeProfiles.userId, userId))
      .limit(1);
    return row?.managerId ?? null;
  }

  /**
   * Назначить/снять оператора анкеты — не только про Telegram-маршрутизацию (см. ТЗ «Логика ТГ»
   * для исходного кейса). Оператор обязан быть самим менеджером анкеты или его сотрудником —
   * назначить постороннего пользователя нельзя даже admin'у, это защищает от случайной утечки
   * обращений не в ту команду.
   */
  async setOperator(
    modelId: string,
    operatorUserId: string | null,
    actorUserId: string,
    actorRole: string,
    operatorTelegramAccountId?: string | null,
  ): Promise<ModelProfile> {
    const profile = await this.findById(modelId);
    if (!profile) {
      throw new NotFoundException('Profile not found');
    }
    if (actorRole === 'manager' && profile.managerId !== actorUserId) {
      throw new ForbiddenException('Not your model');
    }

    if (operatorUserId) {
      const isManagerSelf = operatorUserId === profile.managerId;
      const operatorManagerId = isManagerSelf ? null : await this.getEmployeeManagerId(operatorUserId);
      if (!isManagerSelf && operatorManagerId !== profile.managerId) {
        throw new BadRequestException('Operator must be this model\'s manager or one of their employees');
      }
    }

    // Слот доп. TG имеет смысл только вместе с оператором и должен реально принадлежать ЕМУ.
    let resolvedTgAccountId: string | null = operatorTelegramAccountId ?? null;
    if (!operatorUserId) {
      resolvedTgAccountId = null;
    } else if (resolvedTgAccountId) {
      const [account] = await this.db
        .select({ userId: userTelegramAccounts.userId })
        .from(userTelegramAccounts)
        .where(eq(userTelegramAccounts.id, resolvedTgAccountId))
        .limit(1);
      if (!account || account.userId !== operatorUserId) {
        throw new BadRequestException('Telegram account does not belong to the selected operator');
      }
    }

    const updated = await this.db
      .update(modelProfiles)
      .set({ operatorUserId, operatorTelegramAccountId: resolvedTgAccountId, updatedAt: new Date() })
      .where(eq(modelProfiles.id, modelId))
      .returning();
    return updated[0];
  }

  /**
   * Установить главное фото модели
   */
  async setMainPhoto(modelId: string, photoUrl: string): Promise<ModelProfile> {
    const profile = await this.findById(modelId);

    if (!profile) {
      throw new NotFoundException('Model profile not found');
    }

    const updated = await this.db.update(modelProfiles)
      .set({ mainPhotoUrl: photoUrl })
      .where(eq(modelProfiles.id, modelId))
      .returning();

    return updated[0];
  }

  /**
   * Удалить профиль
   */
  async deleteProfile(id: string): Promise<void> {
    const deleted = await this.db.delete(modelProfiles).where(eq(modelProfiles.id, id)).returning();
    if (!deleted || deleted.length === 0) {
      throw new NotFoundException('Profile not found');
    }
  }

  /**
   * Получить статистику по всем моделям
   */
  async getStats(): Promise<{
    total: number;
    online: number;
    verified: number;
    elite: number;
  }> {
    const [row] = await this.db
      .select({
        total:    count(),
        online:   sql<number>`count(*) filter (where ${modelProfiles.availabilityStatus} = 'online')`,
        verified: sql<number>`count(*) filter (where ${modelProfiles.verificationStatus} = 'verified')`,
        elite:    sql<number>`count(*) filter (where ${modelProfiles.eliteStatus} = true)`,
      })
      .from(modelProfiles);

    return {
      total:    Number(row.total),
      online:   Number(row.online),
      verified: Number(row.verified),
      elite:    Number(row.elite),
    };
  }
}
