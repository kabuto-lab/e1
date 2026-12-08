/**
 * Bookings Service - бизнес-логика с state machine
 *
 * Флоу по ТЗ: заявка (draft) -> подтверждение (confirmed) / предложить время (time_proposed) /
 * отклонить (declined) -> ТОЛЬКО ПОСЛЕ подтверждения оплата (pending_payment -> escrow_funded) ->
 * встреча -> завершение (completed, тут же удерживается комиссия площадки).
 */

import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, Logger, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq, and, desc, inArray, notInArray, isNull } from 'drizzle-orm';
import { bookings, escrowTransactions, modelProfiles, modelPrograms, modelProfilePrograms, users, type Booking, type BookingProgramSnapshot, type NewBooking } from '@escort/db';
import { ModelsService } from '../models/models.service';
import { UsersService } from '../users/users.service';
import { TelegramNotifyService, type TgNotifyEvent } from '../notifications/telegram-notify.service';
import { TelegramRelayService } from '../telegram-relay/telegram-relay.service';

// State machine transitions
const STATE_TRANSITIONS: Record<string, string[]> = {
  draft: ['time_proposed', 'confirmed', 'declined', 'cancelled'],
  time_proposed: ['confirmed', 'declined', 'cancelled'],
  confirmed: ['pending_payment', 'cancelled'],
  pending_payment: ['escrow_funded', 'cancelled'],
  escrow_funded: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed', 'disputed', 'cancelled'],
  completed: ['disputed'],
  disputed: ['refunded', 'completed'],
  declined: [],
  cancelled: [],
  refunded: [],
};

const VALID_TRANSITIONS = new Set(Object.keys(STATE_TRANSITIONS));

/**
 * Эскроу в одном из этих статусов = деньги уже физически у платформы (холд на T-Bank или USDT
 * на hot wallet). Бронь с таким эскроу нельзя тихо "отменить" через cancel() — нужен явный
 * refund через соответствующий провайдер (см. cancel() и requestRefund() ниже).
 */
const ESCROW_STATUS_WITH_COLLECTED_FUNDS = new Set([
  'funded',
  'hold_period',
  'disputed_hold',
  'release_in_flight',
  'refund_in_flight',
]);

/**
 * Фиксированная комиссия площадки (не настраивается из админки — см. MVP-2.0.pdf п.7).
 * Экспортирована — переиспользуется TonEscrowService.computeTonCommissionSplit, чтобы крипто-
 * релиз считал ту же комиссию, что и обычные RUB-брони, одним источником правды.
 */
export const PLATFORM_COMMISSION_RATE = 0.05;

/**
 * Дефолт доли менеджера (model_profiles.managerCommissionRate), когда она явно не задана
 * (NULL — не то же самое, что explicit 0%, см. computeCommissionSplit). Применяется только
 * когда владелец модели — реальный аккаунт с ролью manager; если модель числится за admin
 * (или владельца нет вовсе) — доля менеджера всегда 0, весь пул уходит модели (см. ниже).
 * Совпадает с фронтом (dashboard/users/page.tsx, SplitCells) — при изменении менять в обоих местах.
 * Экспортирована по той же причине, что и PLATFORM_COMMISSION_RATE выше.
 */
export const DEFAULT_MANAGER_COMMISSION_RATE = 0.5;

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @Inject('DRIZZLE') private readonly db: any,
    private readonly modelsService: ModelsService,
    private readonly usersService: UsersService,
    private readonly tgNotify: TelegramNotifyService,
    private readonly config: ConfigService,
    private readonly telegramRelayService: TelegramRelayService,
  ) {}

  /**
   * Комиссия площадки (model_profiles.platformCommissionRate, дефолт 5%) снимается первой —
   * ТОЛЬКО если владелец модели — реальный аккаунт с ролью manager, есть смысл делить остаток
   * с менеджером; иначе (admin-владелец или владельца нет вовсе) делить не с кем, весь остаток
   * уходит модели, managerPayout = null (см. PayoutsModule — доли считаются только по этим полям).
   *
   * Важная асимметрия (осознанная, не баг):
   *  - Ставка НЕ задана явно (NULL, не 0%) → дефолт DEFAULT_MANAGER_COMMISSION_RATE — доля
   *    менеджера от ПУЛА (суммы за вычетом комиссии площадки), как было всегда — не трогаем
   *    существующее поведение для моделей без явно настроенных ставок.
   *  - Ставка ЗАДАНА явно (admin/moderator сохранили значение через UI) → это доля менеджера
   *    от ПОЛНОЙ суммы брони (totalAmount), НЕ от пула — ровно то, что показывает и сохраняет
   *    dashboard/users/page.tsx (SplitCells: «Доля менеджера»/«Доля модели» — абсолютные % от
   *    суммы, N+A+B=100%). До этого фикса explicit-ставка тоже применялась к пулу, из-за чего
   *    UI показывал корректные 90/5, а реальная выплата по брони не совпадала (доля менеджера
   *    неявно "усыхала" из-за двойного деления на пул) — см. разбор конкретной брони в чате.
   */
  private async computeCommissionSplit(
    totalAmount: string,
    modelId: string,
  ): Promise<{ platformFee: string; modelPayout: string; managerPayout: string | null }> {
    const cents = Math.round(parseFloat(totalAmount || '0') * 100);
    const model = await this.modelsService.findById(modelId);

    const platformRate = model?.platformCommissionRate != null
      ? parseFloat(model.platformCommissionRate)
      : PLATFORM_COMMISSION_RATE;
    const feeCents = Math.round(cents * platformRate);
    const poolCents = cents - feeCents;

    let managerCents: number | null = null;
    if (model?.managerId) {
      const owner = await this.usersService.findById(model.managerId);
      if (owner?.role === 'manager') {
        managerCents = model.managerCommissionRate != null
          ? Math.round(cents * parseFloat(model.managerCommissionRate))
          : Math.round(poolCents * DEFAULT_MANAGER_COMMISSION_RATE);
      }
    }

    if (managerCents == null || managerCents <= 0) {
      return {
        platformFee: (feeCents / 100).toFixed(2),
        modelPayout: (poolCents / 100).toFixed(2),
        managerPayout: null,
      };
    }

    return {
      platformFee: (feeCents / 100).toFixed(2),
      modelPayout: ((cents - feeCents - managerCents) / 100).toFixed(2),
      managerPayout: (managerCents / 100).toFixed(2),
    };
  }

  private async notifyBookingEvent(
    booking: Booking,
    event: TgNotifyEvent,
    targets: Array<'client' | 'model' | 'manager' | 'employee'>,
    note?: string,
  ): Promise<void> {
    try {
      const modelProfile = await this.modelsService.findById(booking.modelId);
      const frontendUrl = this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3001';
      // У модели нет отдельной страницы брони по id — ведём на список; у клиента и staff
      // страницы конкретной брони есть, ссылка открывает её напрямую.
      const clientLink = `${frontendUrl}/cabinet/bookings/${booking.id}`;
      const staffLink = `${frontendUrl}/dashboard/bookings/${booking.id}`;
      const modelLink = `${frontendUrl}/model/bookings`;

      const sends: Promise<void>[] = [];
      const sentIds = new Set<bigint>();
      if (targets.includes('client') && booking.clientId) {
        const id = await this.usersService.getNotifiableTelegramId(booking.clientId);
        if (id) sentIds.add(id);
        sends.push(this.tgNotify.notify(id, { event, bookingId: booking.id, note, link: clientLink }));
      }
      if (targets.includes('model') && modelProfile?.userId) {
        const id = await this.usersService.getNotifiableTelegramId(modelProfile.userId);
        if (id) sentIds.add(id);
        sends.push(this.tgNotify.notify(id, { event, bookingId: booking.id, note, link: modelLink }));
      }
      const staffIds: Array<bigint | null | undefined> = [];
      if (targets.includes('employee')) {
        // Тот же получатель, что у переписки: закреплённый рабочий TG оператора,
        // иначе команда менеджера. Основной TG не подменяет выбранный доп. аккаунт.
        const candidates = await this.telegramRelayService.resolveCandidates(booking.modelId);
        staffIds.push(...candidates.map((candidate) => candidate.telegramId));
        if (staffIds.length === 0) {
          this.logger.warn(`No Telegram booking recipients for model ${booking.modelId}`);
        }
      } else if (targets.includes('manager') && modelProfile?.managerId) {
        staffIds.push(await this.usersService.getNotifiableTelegramId(modelProfile.managerId));
      }
      if (targets.includes('employee') || staffIds.length > 0) {
        const uniqueIds = [...new Set(staffIds)].filter((id) => id && !sentIds.has(id));
        // При fallback на саму модель ей нужна ссылка на кабинет модели.
        const link = !modelProfile?.managerId ? modelLink : staffLink;
        sends.push(this.tgNotify.notifyMany(uniqueIds, { event, bookingId: booking.id, note, link }));
      }
      await Promise.all(sends);
    } catch (e) {
      this.logger.warn(`notifyBookingEvent failed: ${(e as Error).message}`);
    }
  }

  /** Новая заявка на бронирование — доп. пинг в общий Telegram-канал (см. createBooking). */
  private async notifyNewBookingToGroup(booking: Booking): Promise<void> {
    try {
      const model = await this.modelsService.findById(booking.modelId);
      if (!model) return;
      const frontendUrl = this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3001';
      await this.tgNotify.notifyNewBookingRequest(model.displayName, `${frontendUrl}/dashboard/bookings/${booking.id}`);
    } catch (e) {
      this.logger.warn(`notifyNewBookingToGroup failed: ${(e as Error).message}`);
    }
  }

  /**
   * Собрать снимки выбранных клиентом позиций справочника для брони.
   * Позиция валидна, только если она активна И подключена этой моделью
   * (model_profile_programs) — иначе 400: клиент мог прислать чужой/неактивный id.
   * Снимок (название + цена) фиксируется в bookings.programs и дальше не меняется.
   */
  private async buildProgramSnapshots(modelId: string, programIds?: string[]): Promise<BookingProgramSnapshot[]> {
    const uniqueIds = [...new Set(programIds ?? [])];
    if (uniqueIds.length === 0) return [];

    const rows = await this.db
      .select({ program: modelPrograms })
      .from(modelProfilePrograms)
      .innerJoin(modelPrograms, eq(modelProfilePrograms.programId, modelPrograms.id))
      .where(and(
        eq(modelProfilePrograms.modelId, modelId),
        eq(modelPrograms.isActive, true),
        inArray(modelPrograms.id, uniqueIds),
      ));

    if (rows.length !== uniqueIds.length) {
      throw new BadRequestException('Одна из выбранных программ недоступна у этой модели');
    }

    // Порядок — как в справочнике (sortOrder), чтобы везде отображалось одинаково.
    return rows
      .map((r: { program: typeof modelPrograms.$inferSelect }) => r.program)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        russianName: p.russianName,
        kind: p.kind,
        category: p.category,
        price: p.price,
        priceFrom: p.priceFrom,
        priceLabel: p.priceLabel,
      }));
  }

  /** Сумма позиций с числовой ценой; «обсуждается лично» (price=NULL) в сумму не входит. */
  private sumProgramPrices(programs: BookingProgramSnapshot[]): number {
    return programs.reduce((acc, p) => acc + (p.price != null ? Number(p.price) : 0), 0);
  }

  /**
   * Создать новое бронирование
   */
  async createBooking(data: {
    clientId: string;
    modelId: string;
    managerId?: string;
    startTime: Date;
    durationHours: number;
    locationType?: 'incall' | 'outcall' | 'travel' | 'hotel' | 'dacha';
    /** База: тариф × часы (считается контроллером по модели). Программы добавляются здесь. */
    totalAmount: string;
    platformFee?: string;
    modelPayout?: string;
    specialRequests?: string;
    programIds?: string[];
  }): Promise<Booking> {
    if (data.durationHours < 1) {
      throw new BadRequestException('Duration must be at least 1 hour');
    }
    await this.assertNoOverlap(data.modelId, data.startTime, data.durationHours);

    const programs = await this.buildProgramSnapshots(data.modelId, data.programIds);
    const totalAmount = (Number(data.totalAmount) + this.sumProgramPrices(programs)).toFixed(2);

    const split = data.platformFee != null && data.modelPayout != null
      ? { platformFee: data.platformFee, modelPayout: data.modelPayout, managerPayout: null as string | null }
      : await this.computeCommissionSplit(totalAmount, data.modelId);

    const newBookings = await this.db.insert(bookings).values({
      clientId: data.clientId,
      modelId: data.modelId,
      managerId: data.managerId,
      startTime: data.startTime,
      durationHours: data.durationHours,
      locationType: data.locationType,
      totalAmount,
      platformFee: split.platformFee,
      modelPayout: split.modelPayout,
      managerPayout: split.managerPayout,
      specialRequests: data.specialRequests,
      programs: programs.length > 0 ? programs : null,
      status: 'draft',
    }).returning();

    const booking = newBookings[0];
    void this.notifyBookingEvent(booking, 'booking_requested', ['model', 'manager', 'employee']);
    void this.notifyNewBookingToGroup(booking);
    return booking;
  }

  /**
   * Найти бронирование по ID
   */
  async findById(id: string): Promise<Booking | null> {
    const found = await this.db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
    return found[0] || null;
  }

  /**
   * Имена для отображения брони (модель/клиент) — для деталки и списков.
   */
  private async getBookingDisplayNames(id: string): Promise<{ modelName: string | null; modelSlug: string | null; clientLogin: string | null }> {
    const rows = await this.db
      .select({
        modelName: modelProfiles.displayName,
        modelSlug: modelProfiles.slug,
        clientLogin: users.login,
      })
      .from(bookings)
      .leftJoin(modelProfiles, eq(bookings.modelId, modelProfiles.id))
      .leftJoin(users, eq(bookings.clientId, users.id))
      .where(eq(bookings.id, id))
      .limit(1);
    return {
      modelName: rows[0]?.modelName ?? null,
      modelSlug: rows[0]?.modelSlug ?? null,
      clientLogin: rows[0]?.clientLogin ?? null,
    };
  }

  /**
   * Найти бронирование по ID с проверкой доступа — владелец-клиент, модель/менеджер/сотрудник
   * этой брони, или admin. Раньше GET /bookings/:id отдавал любую бронь любому залогиненному
   * пользователю (IDOR) — теперь видимость та же, что и у assertCanManage, плюс клиент-владелец.
   * Возвращает бронь с display-именами (modelName/modelSlug/clientLogin) для карточки.
   */
  async findByIdForViewer(id: string, actorUserId: string, actorRole: string, actorModelProfileId: string | null): Promise<Booking & { modelName: string | null; modelSlug: string | null; clientLogin: string | null }> {
    const booking = await this.findById(id);
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    const names = await this.getBookingDisplayNames(id);
    if (booking.clientId === actorUserId) {
      return { ...booking, ...names };
    }
    const managed = await this.assertCanManage(id, actorUserId, actorRole, actorModelProfileId);
    return { ...managed, ...names };
  }

  /**
   * Получить все бронирования пользователя, с именем, slug и userId (для чата) модели
   */
  async findByUser(
    userId: string,
    role: 'client' | 'model' | 'manager',
  ): Promise<(Booking & { modelName: string | null; modelSlug: string | null; modelUserId: string | null; modelManagerUserId: string | null })[]> {
    let condition;

    switch (role) {
      case 'client':
        condition = eq(bookings.clientId, userId);
        break;
      case 'model':
        condition = eq(bookings.modelId, userId);
        break;
      case 'manager':
        condition = eq(bookings.managerId, userId);
        break;
    }

    const rows = await this.db
      .select({
        booking: bookings,
        modelName: modelProfiles.displayName,
        modelSlug: modelProfiles.slug,
        modelUserId: modelProfiles.userId,
        modelManagerUserId: modelProfiles.managerId,
      })
      .from(bookings)
      .leftJoin(modelProfiles, eq(bookings.modelId, modelProfiles.id))
      .where(condition)
      .orderBy(desc(bookings.createdAt));

    return rows.map((r: any) => ({
      ...r.booking,
      modelName: r.modelName ?? null,
      modelSlug: r.modelSlug ?? null,
      modelUserId: r.modelUserId ?? null,
      modelManagerUserId: r.modelManagerUserId ?? null,
    }));
  }

  /**
   * State machine transition. extra — доп. поля, которые нужно записать вместе со сменой статуса
   * (например proposedStartTime при переходе в time_proposed).
   */
  async transitionState(id: string, newStatus: string, userId: string, reason?: string, extra?: Partial<NewBooking>): Promise<Booking> {
    const booking = await this.findById(id);

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    // Validate state transition
    const currentStatus = booking.status || 'draft';
    if (!VALID_TRANSITIONS.has(currentStatus)) {
      throw new BadRequestException(`Invalid current state: ${currentStatus}`);
    }

    const allowedTransitions = STATE_TRANSITIONS[currentStatus];
    if (!allowedTransitions.includes(newStatus)) {
      throw new ConflictException(`Cannot transition from ${currentStatus} to ${newStatus}`);
    }

    // Build update object
    const updates: any = {
      status: newStatus,
      updatedAt: new Date(),
      ...extra,
    };

    // Set timestamp/derived fields based on new status
    if (newStatus === 'confirmed') {
      updates.confirmedAt = new Date();
    } else if (newStatus === 'completed') {
      updates.completedAt = new Date();
      // Комиссия площадки удерживается автоматически при завершении сделки (MVP-2.0.pdf п.7).
      const split = await this.computeCommissionSplit(booking.totalAmount, booking.modelId);
      updates.platformFee = split.platformFee;
      updates.modelPayout = split.modelPayout;
      updates.managerPayout = split.managerPayout;
    } else if (newStatus === 'cancelled' || newStatus === 'declined') {
      updates.cancelledAt = new Date();
      updates.cancelledBy = userId;
      if (reason) {
        updates.cancellationReason = reason;
      }
    }

    const updated = await this.db.update(bookings)
      .set(updates)
      .where(and(eq(bookings.id, id), booking.status == null
        ? isNull(bookings.status) : eq(bookings.status, currentStatus)))
      .returning();

    if (!updated[0]) {
      throw new ConflictException('Booking state changed; retry the transition');
    }
    return updated[0];
  }

  /**
   * Проверить, что actor вправе управлять заявкой (подтвердить/отклонить/предложить время/отменить):
   * admin — всегда; менеджер — если это модель из его пула (model_profiles.managerId, а не
   * bookings.managerId — та колонка нигде не заполняется); модель — если это её собственная анкета.
   */
  private async assertCanManage(id: string, actorUserId: string, actorRole: string, actorModelProfileId: string | null): Promise<Booking> {
    const booking = await this.findById(id);
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    if (actorRole === 'admin') return booking;
    if (actorRole === 'model' && actorModelProfileId != null && actorModelProfileId === booking.modelId) {
      return booking;
    }
    if (actorRole === 'manager') {
      const model = await this.modelsService.findById(booking.modelId);
      if (model?.managerId === actorUserId) return booking;
    }
    if (actorRole === 'employee') {
      // Базовая возможность сотрудника («расписание») — без отдельного флага, см. схему employee_profiles.
      const managerId = await this.modelsService.getEmployeeManagerId(actorUserId);
      const model = managerId ? await this.modelsService.findById(booking.modelId) : null;
      if (managerId && model?.managerId === managerId) return booking;
    }
    throw new ForbiddenException('Not authorized to manage this booking');
  }

  /**
   * Подтвердить заявку (исполнитель или её менеджер) — только ДО оплаты.
   */
  async confirmForActor(id: string, actorUserId: string, actorRole: string, actorModelProfileId: string | null): Promise<Booking> {
    await this.assertCanManage(id, actorUserId, actorRole, actorModelProfileId);
    const updated = await this.transitionState(id, 'confirmed', actorUserId);
    void this.notifyBookingEvent(updated, 'booking_confirmed', ['client']);
    return updated;
  }

  /**
   * Отклонить заявку (исполнитель или её менеджер) — до оплаты, с необязательной причиной.
   */
  async declineForActor(id: string, actorUserId: string, actorRole: string, actorModelProfileId: string | null, reason?: string): Promise<Booking> {
    await this.assertCanManage(id, actorUserId, actorRole, actorModelProfileId);
    const updated = await this.transitionState(id, 'declined', actorUserId, reason);
    void this.notifyBookingEvent(updated, 'booking_declined', ['client']);
    return updated;
  }

  /**
   * Предложить другое время встречи (исполнитель или её менеджер).
   */
  async proposeTimeForActor(id: string, actorUserId: string, actorRole: string, actorModelProfileId: string | null, proposedStartTime: Date): Promise<Booking> {
    await this.assertCanManage(id, actorUserId, actorRole, actorModelProfileId);
    const updated = await this.transitionState(id, 'time_proposed', actorUserId, undefined, {
      proposedStartTime,
      proposedByUserId: actorUserId,
    });
    void this.notifyBookingEvent(updated, 'booking_time_proposed', ['client']);
    return updated;
  }

  /**
   * Клиент принимает предложенное время — заменяет startTime и подтверждает бронь.
   */
  async acceptProposedTime(id: string, actorUserId: string): Promise<Booking> {
    const booking = await this.findById(id);
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    if (booking.clientId !== actorUserId) {
      throw new ForbiddenException('Only the booking client can accept a proposed time');
    }
    if (!booking.proposedStartTime) {
      throw new BadRequestException('No proposed time to accept');
    }
    const updated = await this.transitionState(id, 'confirmed', actorUserId, undefined, {
      startTime: booking.proposedStartTime,
      proposedStartTime: null,
      proposedByUserId: null,
    });
    void this.notifyBookingEvent(updated, 'booking_confirmed', ['model', 'manager']);
    return updated;
  }

  /**
   * Отменить бронирование — клиент (своя бронь), исполнитель/её менеджер, или admin.
   */
  async cancel(id: string, actorUserId: string, actorRole: string, actorModelProfileId: string | null, reason?: string): Promise<Booking> {
    const booking = await this.findById(id);

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    if (booking.status === 'completed' || booking.status === 'refunded') {
      throw new ConflictException('Cannot cancel completed or refunded booking');
    }

    const isOwnClient = booking.clientId === actorUserId;
    const isOwnModel = actorRole === 'model' && actorModelProfileId != null && actorModelProfileId === booking.modelId;
    let isOwnManager = false;
    if (actorRole === 'manager') {
      const model = await this.modelsService.findById(booking.modelId);
      isOwnManager = model?.managerId === actorUserId;
    }
    if (actorRole !== 'admin' && !isOwnClient && !isOwnModel && !isOwnManager) {
      throw new ForbiddenException('Not authorized to cancel this booking');
    }

    const escrow = await this.findEscrowWithCollectedFunds(id);
    if (escrow) {
      throw new ConflictException(
        `Booking already has funds collected in escrow (${escrow.paymentProvider}, status=${escrow.status}) — ` +
          'use the refund flow instead of a plain cancel (client: request-refund; staff: escrow refund endpoint)',
      );
    }

    return this.transitionState(id, 'cancelled', actorUserId, reason);
  }

  /** Эскроу этой брони, если в нём уже физически лежат деньги (см. ESCROW_STATUS_WITH_COLLECTED_FUNDS). */
  private async findEscrowWithCollectedFunds(bookingId: string): Promise<{ paymentProvider: string | null; status: string | null } | null> {
    const [row] = await this.db
      .select({ paymentProvider: escrowTransactions.paymentProvider, status: escrowTransactions.status })
      .from(escrowTransactions)
      .where(eq(escrowTransactions.bookingId, bookingId))
      .limit(1);
    if (!row || !ESCROW_STATUS_WITH_COLLECTED_FUNDS.has(row.status ?? '')) {
      return null;
    }
    return row;
  }

  /**
   * Клиент просит возврат, когда деньги уже в эскроу (status=escrow_funded) — статус брони НЕ
   * меняется (это делает сам refund через TonEscrowService/TbankEscrowService), только флаг для
   * очереди staff + уведомление модели/менеджера/сотрудника в Telegram.
   */
  async requestRefund(id: string, actorUserId: string, reason?: string): Promise<Booking> {
    const booking = await this.findById(id);
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }
    if (booking.clientId !== actorUserId) {
      throw new ForbiddenException('Only the booking client can request a refund');
    }
    if (booking.status !== 'escrow_funded') {
      throw new ConflictException(`Refund can only be requested for escrow_funded bookings (current: ${booking.status})`);
    }
    if (booking.refundRequestedAt) {
      throw new ConflictException('Refund already requested for this booking');
    }

    const [updated] = await this.db
      .update(bookings)
      .set({
        refundRequestedAt: new Date(),
        refundRequestedReason: reason ?? null,
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, id))
      .returning();

    void this.notifyBookingEvent(updated, 'refund_requested', ['model', 'manager', 'employee'], reason);
    return updated;
  }

  /**
   * Завершить встречу — обычно вызывается изнутри эскроу-релиза (TonEscrowService/
   * TbankEscrowService), сюда доходит редко (ручной override). Роли admin/manager
   * ограничены на уровне контроллера (@Roles) — здесь только own-manager проверка,
   * т.к. admin проходит без нужды знать modelId.
   */
  async complete(id: string, actorUserId: string, actorRole: string): Promise<Booking> {
    if (actorRole === 'manager') {
      const booking = await this.findById(id);
      if (!booking) {
        throw new NotFoundException('Booking not found');
      }
      const model = await this.modelsService.findById(booking.modelId);
      if (model?.managerId !== actorUserId) {
        throw new ForbiddenException('Not authorized to complete this booking');
      }
    }
    const updated = await this.transitionState(id, 'completed', actorUserId);
    void this.notifyBookingEvent(updated, 'review_prompt', ['client']);
    return updated;
  }

  /**
   * Начать спор — доступно клиенту или модели этой конкретной брони, либо admin/manager.
   */
  async startDispute(id: string, actorUserId: string, actorRole: string, actorModelProfileId: string | null): Promise<Booking> {
    const booking = await this.findById(id);
    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    const isOwnClient = booking.clientId === actorUserId;
    const isOwnModel = actorRole === 'model' && actorModelProfileId != null && actorModelProfileId === booking.modelId;
    let isOwnManager = false;
    if (actorRole === 'manager') {
      const model = await this.modelsService.findById(booking.modelId);
      isOwnManager = model?.managerId === actorUserId;
    }
    if (actorRole !== 'admin' && !isOwnClient && !isOwnModel && !isOwnManager) {
      throw new ForbiddenException('Not authorized to open a dispute on this booking');
    }

    return this.transitionState(id, 'disputed', actorUserId);
  }

  /**
   * Разрешить спор возвратом клиенту — решение staff (роли ограничены на уровне контроллера).
   */
  async refund(id: string, actorUserId: string): Promise<Booking> {
    return this.transitionState(id, 'refunded', actorUserId);
  }

  /**
   * Обновить бронирование
   */
  async update(id: string, updates: Partial<NewBooking>): Promise<Booking> {
    // Don't allow direct status updates - use state machine
    if ('status' in updates) {
      delete updates.status;
    }

    const updated = await this.db.update(bookings).set(updates).where(eq(bookings.id, id)).returning();

    if (!updated || updated.length === 0) {
      throw new NotFoundException('Booking not found');
    }

    return updated[0];
  }

  /**
   * Удалить бронирование (только draft или cancelled) — владелец-клиент или admin.
   */
  async delete(id: string, actorUserId: string, actorRole: string): Promise<void> {
    const booking = await this.findById(id);

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    if (actorRole !== 'admin' && booking.clientId !== actorUserId) {
      throw new ForbiddenException('Not authorized to delete this booking');
    }

    if (booking.status !== 'draft' && booking.status !== 'cancelled') {
      throw new ConflictException('Can only delete draft or cancelled bookings');
    }

    await this.db.delete(bookings).where(eq(bookings.id, id));
  }

  /**
   * Создать гостевую бронь без аккаунта (5.16)
   */
  async createGuestBooking(data: {
    modelId: string;
    guestName: string;
    guestPhone: string;
    guestEmail?: string;
    guestMessage?: string;
    startTime: Date;
    durationHours: number;
    /** База: тариф × часы (считается сервером по модели, НЕ принимается от клиента). Программы добавляются здесь. */
    totalAmount: string;
    currency?: string;
    programIds?: string[];
  }): Promise<Booking> {
    if (data.durationHours < 1) {
      throw new BadRequestException('Duration must be at least 1 hour');
    }
    await this.assertNoOverlap(data.modelId, data.startTime, data.durationHours);

    const programs = await this.buildProgramSnapshots(data.modelId, data.programIds);
    const totalAmount = (Number(data.totalAmount) + this.sumProgramPrices(programs)).toFixed(2);

    const rows = await this.db.insert(bookings).values({
      modelId: data.modelId,
      guestName: data.guestName,
      guestPhone: data.guestPhone,
      guestEmail: data.guestEmail ?? null,
      guestMessage: data.guestMessage ?? null,
      startTime: data.startTime,
      durationHours: data.durationHours,
      totalAmount,
      currency: data.currency ?? 'RUB',
      programs: programs.length > 0 ? programs : null,
      status: 'draft',
    }).returning();
    const booking = rows[0];
    void this.notifyBookingEvent(
      booking,
      'booking_requested',
      ['model', 'manager', 'employee'],
      `Гость: ${data.guestName}, тел. ${data.guestPhone}`,
    );
    void this.notifyNewBookingToGroup(booking);
    return booking;
  }

  /**
   * Все бронирования (admin/manager) — с именем модели и логином клиента для списка в дашборде.
   */
  async findAll(managerId?: string): Promise<(Booking & { modelName: string | null; modelSlug: string | null; clientLogin: string | null })[]> {
    const baseQuery = () => this.db
      .select({
        booking: bookings,
        modelName: modelProfiles.displayName,
        modelSlug: modelProfiles.slug,
        clientLogin: users.login,
      })
      .from(bookings)
      .leftJoin(modelProfiles, eq(bookings.modelId, modelProfiles.id))
      .leftJoin(users, eq(bookings.clientId, users.id))
      .orderBy(desc(bookings.createdAt));

    let rows: { booking: Booking; modelName: string | null; modelSlug: string | null; clientLogin: string | null }[];
    if (!managerId) {
      rows = await baseQuery();
    } else {
      const managerModels = await this.db
        .select({ id: modelProfiles.id })
        .from(modelProfiles)
        .where(eq(modelProfiles.managerId, managerId));
      if (managerModels.length === 0) return [];
      const modelIds = managerModels.map((m: { id: string }) => m.id);
      rows = await this.db
        .select({
          booking: bookings,
          modelName: modelProfiles.displayName,
          modelSlug: modelProfiles.slug,
          clientLogin: users.login,
        })
        .from(bookings)
        .leftJoin(modelProfiles, eq(bookings.modelId, modelProfiles.id))
        .leftJoin(users, eq(bookings.clientId, users.id))
        .where(inArray(bookings.modelId, modelIds))
        .orderBy(desc(bookings.createdAt));
    }

    return rows.map((r) => ({
      ...r.booking,
      modelName: r.modelName ?? null,
      modelSlug: r.modelSlug ?? null,
      clientLogin: r.clientLogin ?? null,
    }));
  }

  /**
   * Серверная проверка пересечения по времени с уже существующими активными бронями
   * модели — раньше пересечение проверялось только на клиенте через getBusyRanges
   * (UI-подсказка), сам INSERT ничего не проверял, и два клиента могли забронировать
   * одно и то же время. Не защищает от гонки при двух одновременных запросах
   * (нет уровня БД-констрейнта/транзакционной блокировки) — этого пока достаточно
   * для обычного потока, где заявки идут не строго одновременно.
   */
  private async assertNoOverlap(modelId: string, startTime: Date, durationHours: number): Promise<void> {
    const requestedStart = startTime.getTime();
    const requestedEnd = requestedStart + durationHours * 3600_000;

    const rows = await this.db
      .select({ startTime: bookings.startTime, durationHours: bookings.durationHours })
      .from(bookings)
      .where(and(
        eq(bookings.modelId, modelId),
        notInArray(bookings.status, ['cancelled', 'declined', 'refunded', 'completed']),
      ));

    const hasOverlap = rows.some((r: { startTime: Date; durationHours: number }) => {
      const existingStart = new Date(r.startTime).getTime();
      const existingEnd = existingStart + r.durationHours * 3600_000;
      return existingStart < requestedEnd && existingEnd > requestedStart;
    });

    if (hasOverlap) {
      throw new ConflictException('На это время у модели уже есть бронь');
    }
  }

  /**
   * Занятые интервалы модели — для UI (дизейблить даты/время при создании новой брони).
   * Учитываются только активные брони (не отменённые/отклонённые/возвращённые/завершённые) и
   * только будущие интервалы.
   */
  async getBusyRanges(modelId: string): Promise<{ start: string; end: string }[]> {
    const now = new Date();
    const rows = await this.db
      .select({ startTime: bookings.startTime, durationHours: bookings.durationHours })
      .from(bookings)
      .where(and(
        eq(bookings.modelId, modelId),
        notInArray(bookings.status, ['cancelled', 'declined', 'refunded', 'completed']),
      ));

    return rows
      .map((r: { startTime: Date; durationHours: number }) => {
        const start = new Date(r.startTime);
        const end = new Date(start.getTime() + r.durationHours * 3600_000);
        return { start, end };
      })
      .filter((r: { start: Date; end: Date }) => r.end > now)
      .map((r: { start: Date; end: Date }) => ({ start: r.start.toISOString(), end: r.end.toISOString() }));
  }

  /**
   * Получить статистику по бронированиям
   */
  async getStats(): Promise<{
    total: number;
    byStatus: Record<string, number>;
    totalRevenue: string;
  }> {
    const all = await this.db.select().from(bookings);

    const byStatus: Record<string, number> = {};
    let totalRevenue = 0;

    all.forEach((b: Booking) => {
      const status = b.status || 'unknown';
      byStatus[status] = (byStatus[status] || 0) + 1;
      if (status === 'completed') {
        totalRevenue += Math.round(parseFloat(b.totalAmount || '0') * 100);
      }
    });

    return {
      total: all.length,
      byStatus,
      totalRevenue: (totalRevenue / 100).toString(),
    };
  }
}
