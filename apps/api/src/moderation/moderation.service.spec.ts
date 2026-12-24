import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ModerationService } from './moderation.service';
import { PgDialect } from 'drizzle-orm/pg-core';

jest.mock('../models/models.service', () => ({ ModelsService: class ModelsService {} }));
jest.mock('../settings/settings.service', () => ({ SettingsService: class SettingsService {} }));

function makeDb(options: {
  candidates?: unknown[];
  media?: unknown[];
  queueMedia?: unknown[];
  queueReviews?: unknown[];
  reviewRow?: { id: string; modelId: string; managerId: string | null } | null;
  onReviewUpdate?: (patch: Record<string, unknown>) => void;
  onReviewInsert?: (values: Record<string, unknown>) => void;
  onReviewDelete?: () => void;
}) {
  const select = jest.fn((projection?: Record<string, unknown>) => {
    const chain: any = {
      from: (table: any) => {
        const tableName = table?.[Symbol.for('drizzle:Name')] ?? '';
        chain.leftJoin = () => chain;
        chain.innerJoin = () => chain;
        let reviewManager: string | undefined;
        let rowLimit: number | undefined;
        let profileManager: string | undefined;
        let requireVerificationSet = false;
        chain.where = (condition: any) => {
          if (tableName === 'model_profiles' && projection?.profile && condition) {
            // Фильтр очереди живёт в SQL (EXISTS по комплекту верификации) — мок
            // воспроизводит его по распарсенному условию.
            const query = new PgDialect().sqlToQuery(condition);
            if (query.sql.includes('album_category')) requireVerificationSet = true;
            const mgr = /"model_profiles"\."manager_id" = \$(\d+)/.exec(query.sql);
            if (mgr) profileManager = query.params[Number(mgr[1]) - 1] as string;
          }
          if (tableName === 'model_reviews' && projection?.modelDisplayName && condition) {
            const query = new PgDialect().sqlToQuery(condition);
            const parameter = /"model_profiles"\."manager_id" = \$(\d+)/.exec(query.sql);
            if (parameter) reviewManager = query.params[Number(parameter[1]) - 1] as string;
          }
          return chain;
        };
        chain.orderBy = () => chain;
        chain.limit = (value: number) => { rowLimit = value; return chain; };
        chain.then = (resolve: (rows: unknown[]) => unknown) => {
          if (tableName === 'model_profiles') {
            if (projection?.profile) {
              let rows = (options.candidates ?? []) as Array<{ id: string; managerId: string | null }>;
              if (profileManager) rows = rows.filter((p) => p.managerId === profileManager);
              if (requireVerificationSet) {
                const has = (id: string, category: string) =>
                  (options.media ?? []).some((m: any) => m.modelId === id && m.albumCategory === category);
                rows = rows.filter((p) => Boolean(p.managerId) || (has(p.id, 'verified') && has(p.id, 'verification_video')));
              }
              return Promise.resolve(rows.map((p) => ({ profile: p, userLogin: 'testmodel' }))).then(resolve);
            }
            return Promise.resolve(options.candidates ?? []).then(resolve);
          }
          if (tableName === 'media_files') {
            // Первый вызов — комплект верификации, второй — файлы на модерации.
            const hasModelFilter = projection && Object.keys(projection).length === 2 && 'albumCategory' in projection && !('cdnUrl' in projection);
            return Promise.resolve(hasModelFilter ? (options.media ?? []) : (options.queueMedia ?? [])).then(resolve);
          }
          if (tableName === 'model_reviews') {
            if (projection?.modelDisplayName) {
              const rows = (options.queueReviews ?? []).filter((row: any) => reviewManager === undefined || row.managerId === reviewManager);
              return Promise.resolve(rowLimit === undefined ? rows : rows.slice(0, rowLimit)).then(resolve);
            }
            return Promise.resolve(options.reviewRow ? [options.reviewRow] : []).then(resolve);
          }
          return Promise.resolve([]).then(resolve);
        };
        return chain;
      },
    };
    return chain;
  });
  const update = jest.fn(() => ({
    set: (patch: Record<string, unknown>) => {
      options.onReviewUpdate?.(patch);
      return {
        where: () => ({
          returning: async () => [{ id: options.reviewRow?.id ?? 'r1', ...patch }],
        }),
      };
    },
  }));
  const insert = jest.fn(() => ({
    values: (values: Record<string, unknown>) => {
      options.onReviewInsert?.(values);
      return { returning: async () => [{ id: 'new-rev', ...values }] };
    },
  }));
  const del = jest.fn(() => ({
    where: async () => {
      options.onReviewDelete?.();
    },
  }));
  return { select, update, insert, delete: del };
}

describe('ModerationService', () => {
  it('setProfileVerification сохраняет причину отказа и очищает её при одобрении', async () => {
    const modelsService = {
      findById: jest.fn(async () => ({ id: 'p1', managerId: 'mgr-1' })),
      updateProfile: jest.fn(async (_id: string, patch: Record<string, unknown>) => patch),
    };
    const service = new ModerationService(makeDb({}) as any, modelsService as any);

    await service.setProfileVerification('p1', 'rejected', 'moderator', 'mod-1', 'Нет листа «My Muse» или даты');
    expect(modelsService.updateProfile).toHaveBeenLastCalledWith(
      'p1',
      expect.objectContaining({
        verificationStatus: 'rejected',
        verificationCompletedAt: null,
        verificationRejectionReason: 'Нет листа «My Muse» или даты',
      }),
    );

    await service.setProfileVerification('p1', 'verified', 'moderator', 'mod-1');
    expect(modelsService.updateProfile).toHaveBeenLastCalledWith(
      'p1',
      expect.objectContaining({
        verificationStatus: 'verified',
        verificationRejectionReason: null,
        verificationCompletedAt: expect.any(Date),
      }),
    );
  });

  it('самостоятельную анкету без фото и видео верифицировать нельзя (400)', async () => {
    const modelsService = {
      findById: jest.fn(async () => ({ id: 'p1', managerId: null })),
      updateProfile: jest.fn(),
    };
    const db = makeDb({ media: [{ albumCategory: 'verified' }] });
    const service = new ModerationService(db as any, modelsService as any);

    await expect(service.setProfileVerification('p1', 'verified', 'admin', 'admin-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(modelsService.updateProfile).not.toHaveBeenCalled();
  });

  it('режим «без контактов»: по умолчанию публикует анкету со скрытыми контактами, явный hideContacts=false открывает их', async () => {
    const modelsService = {
      findById: jest.fn(async () => ({ id: 'p1', managerId: 'mgr-1' })),
      updateProfile: jest.fn(async (_id: string, patch: Record<string, unknown>) => patch),
    };
    const settingsOn = { isHideContactsOnVerifyEnabled: jest.fn(async () => true) };
    const service = new ModerationService(makeDb({}) as any, modelsService as any, settingsOn as any);

    await service.setProfileVerification('p1', 'verified', 'admin', 'admin-1');
    expect(modelsService.updateProfile).toHaveBeenLastCalledWith('p1', expect.objectContaining({
      verificationStatus: 'verified',
      isPublished: true,
      contactsHidden: true,
    }));

    await service.setProfileVerification('p1', 'verified', 'admin', 'admin-1', undefined, false);
    expect(modelsService.updateProfile).toHaveBeenLastCalledWith('p1', expect.objectContaining({
      isPublished: true,
      contactsHidden: false,
    }));

    const settingsOff = { isHideContactsOnVerifyEnabled: jest.fn(async () => false) };
    const openService = new ModerationService(makeDb({}) as any, modelsService as any, settingsOff as any);
    await openService.setProfileVerification('p1', 'verified', 'admin', 'admin-1');
    expect(modelsService.updateProfile).toHaveBeenLastCalledWith('p1', expect.objectContaining({
      isPublished: true,
      contactsHidden: false,
    }));
  });

  it('getQueue включает userLogin, скрывает самостоятельные анкеты без комплекта и оставляет менеджерские', async () => {
    const db = makeDb({
      candidates: [
        { id: 'p1', managerId: null },
        { id: 'p2', managerId: null },
        { id: 'p3', managerId: 'mgr-1' },
      ],
      media: [
        { modelId: 'p1', albumCategory: 'verified' },
        { modelId: 'p1', albumCategory: 'verification_video' },
        { modelId: 'p2', albumCategory: 'verified' },
      ],
      queueMedia: [],
    });
    const service = new ModerationService(db as any, {} as any);
    const queue = await service.getQueue('admin', 'admin-1');
    expect(queue.profiles.map((p: any) => p.id)).toEqual(['p1', 'p3']);
    expect(queue.profiles[0].userLogin).toBe('testmodel');
  });

  it('getQueue фильтрует отзывы менеджера по его анкетам, admin/moderator видят все', async () => {
    const db = makeDb({
      queueReviews: [
        { id: 'r1', modelId: 'p1', managerId: 'mgr-1', authorName: 'Гость', text: 'Отзыв 1' },
        { id: 'r2', modelId: 'p2', managerId: 'mgr-2', authorName: 'Аноним', text: 'Отзыв 2' },
      ],
    });
    const adminQueue = await new ModerationService(db as any, {} as any).getQueue('moderator', 'mod-1');
    expect(adminQueue.reviews.map((r: any) => r.id)).toEqual(['r1', 'r2']);

    const managerQueue = await new ModerationService(db as any, {} as any).getQueue('manager', 'mgr-1');
    expect(managerQueue.reviews.map((r: any) => r.id)).toEqual(['r1']);
  });

  it('manager queue applies ownership before the global 200-row limit', async () => {
    const otherReviews = Array.from({ length: 200 }, (_, i) => ({
      id: `other-${i}`, modelId: 'other-model', managerId: 'mgr-2',
    }));
    const ownReview = { id: 'own-older', modelId: 'own-model', managerId: 'mgr-1' };
    const db = makeDb({ queueReviews: [...otherReviews, ownReview] });
    const queue = await new ModerationService(db as any, {} as any).getQueue('manager', 'mgr-1');
    expect(queue.reviews.map((review: any) => review.id)).toEqual(['own-older']);
  });

  it.each([null, 'mgr-other'])('manager cannot change reviews when model ownership is %s', async (managerId) => {
    const db = makeDb({ reviewRow: { id: 'r1', modelId: 'p1', managerId } });
    const modelsService = { findById: jest.fn(async () => ({ id: 'p1', managerId })) };
    const service = new ModerationService(db as any, modelsService as any);

    for (const status of ['approved', 'rejected', 'pending'] as const) {
      await expect(service.setReviewStatus('r1', status, 'manager', 'mgr-1')).rejects.toBeInstanceOf(ForbiddenException);
    }
    await expect(service.createStaffReview({ modelId: 'p1', text: 'A review that must not be inserted' }, 'manager', 'mgr-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.deleteReview('r1', 'manager', 'mgr-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.update).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });

  it('manager can create, moderate and delete reviews on their own profile', async () => {
    const db = makeDb({ reviewRow: { id: 'r1', modelId: 'p1', managerId: 'mgr-1' } });
    const modelsService = { findById: jest.fn(async () => ({ id: 'p1', managerId: 'mgr-1' })) };
    const service = new ModerationService(db as any, modelsService as any);
    await service.setReviewStatus('r1', 'approved', 'manager', 'mgr-1');
    await service.createStaffReview({ modelId: 'p1', text: 'A review of my own model profile' }, 'manager', 'mgr-1');
    await service.deleteReview('r1', 'manager', 'mgr-1');
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(db.delete).toHaveBeenCalledTimes(1);
  });

  it.each(['admin', 'moderator'])('%s can manage reviews on an unmanaged profile', async (role) => {
    const db = makeDb({ reviewRow: { id: 'r1', modelId: 'p1', managerId: null } });
    const modelsService = { findById: jest.fn(async () => ({ id: 'p1', managerId: null })) };
    const service = new ModerationService(db as any, modelsService as any);
    await service.setReviewStatus('r1', 'approved', role, 'staff-1');
    await service.createStaffReview({ modelId: 'p1', text: 'An administrator review' }, role, 'staff-1');
    await service.deleteReview('r1', role, 'staff-1');
    expect(db.update).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalledTimes(1);
    expect(db.delete).toHaveBeenCalledTimes(1);
  });

  it('setReviewStatus одобряет и отклоняет с причиной, чужой менеджер получает 403', async () => {
    let patch: Record<string, unknown> | null = null;
    const db = makeDb({ reviewRow: { id: 'r1', modelId: 'p1', managerId: 'mgr-1' }, onReviewUpdate: (p) => { patch = p; } });
    const service = new ModerationService(db as any, {} as any);

    await service.setReviewStatus('r1', 'approved', 'moderator', 'mod-1');
    expect(patch).toMatchObject({ status: 'approved', moderationReason: null, moderatedBy: 'mod-1' });

    await service.setReviewStatus('r1', 'rejected', 'admin', 'adm-1', 'Спам');
    expect(patch).toMatchObject({ status: 'rejected', moderationReason: 'Спам', moderatedBy: 'adm-1' });

    await expect(service.setReviewStatus('r1', 'approved', 'manager', 'mgr-1')).resolves.toBeTruthy();
    await expect(service.setReviewStatus('r1', 'approved', 'manager', 'mgr-2')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('setReviewStatus отдаёт 404 для несуществующего отзыва', async () => {
    const service = new ModerationService(makeDb({ reviewRow: null }) as any, {} as any);
    await expect(service.setReviewStatus('missing', 'approved', 'admin', 'adm-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('createStaffReview публикует сразу (по умолчанию) или отправляет на модерацию, менеджер — только на свои анкеты', async () => {
    let inserted: Record<string, unknown> | null = null;
    const modelsService = { findById: jest.fn(async () => ({ id: 'p1', managerId: 'mgr-1' })) };
    const service = new ModerationService(makeDb({ onReviewInsert: (v) => { inserted = v; } }) as any, modelsService as any);

    const pub = await service.createStaffReview({ modelId: 'p1', authorName: ' Свят ', text: '  Отличный массаж, всё как на фото  ' }, 'moderator', 'mod-1');
    expect(inserted).toMatchObject({ modelId: 'p1', authorName: 'Свят', text: 'Отличный массаж, всё как на фото', status: 'approved', moderatedBy: 'mod-1' });
    expect(pub.moderatedAt).toBeInstanceOf(Date);

    await service.createStaffReview({ modelId: 'p1', text: 'Отзыв от менеджера без публикации', publish: false }, 'manager', 'mgr-1');
    expect(inserted).toMatchObject({ authorName: 'Аноним', status: 'pending', moderatedBy: null });

    await expect(service.createStaffReview({ modelId: 'p1', text: 'Чужой менеджер не может', publish: true }, 'manager', 'mgr-2')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('deleteReview проверяет scope и удаляет отзыв, listStaffReviews фильтрует по статусу', async () => {
    let deleted = false;
    const db = makeDb({
      reviewRow: { id: 'r1', modelId: 'p1', managerId: 'mgr-1' },
      queueReviews: [{ id: 'r1', modelDisplayName: 'Анна', status: 'approved' }],
      onReviewDelete: () => { deleted = true; },
    });
    const service = new ModerationService(db as any, {} as any);

    await expect(service.deleteReview('r1', 'manager', 'mgr-2')).rejects.toBeInstanceOf(ForbiddenException);
    expect(deleted).toBe(false);

    await service.deleteReview('r1', 'admin', 'adm-1');
    expect(deleted).toBe(true);

    const list = await service.listStaffReviews('moderator', 'mod-1', { status: 'approved' });
    expect(list).toEqual([{ id: 'r1', modelDisplayName: 'Анна', status: 'approved' }]);

    const allForModel = await service.listStaffReviews('moderator', 'mod-1', { modelId: 'p1' });
    expect(allForModel).toHaveLength(1);
  });
});
