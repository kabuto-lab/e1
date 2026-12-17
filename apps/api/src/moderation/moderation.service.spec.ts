import { BadRequestException } from '@nestjs/common';
import { ModerationService } from './moderation.service';

function makeDb(options: { candidates?: unknown[]; media?: unknown[]; queueMedia?: unknown[] }) {
  const select = jest.fn((projection?: Record<string, unknown>) => {
    const chain: any = {
      from: (table: any) => {
        const tableName = table?.[Symbol.for('drizzle:Name')] ?? '';
        chain.leftJoin = () => chain;
        chain.where = () => chain;
        chain.orderBy = () => chain;
        chain.limit = () => chain;
        chain.then = (resolve: (rows: unknown[]) => unknown) => {
          if (tableName === 'model_profiles') {
            if (projection?.profile) {
              return Promise.resolve((options.candidates ?? []).map((p) => ({ profile: p, userLogin: 'testmodel' }))).then(resolve);
            }
            return Promise.resolve(options.candidates ?? []).then(resolve);
          }
          if (tableName === 'media_files') {
            // Первый вызов — комплект верификации, второй — файлы на модерации.
            const hasModelFilter = projection && Object.keys(projection).length === 2 && 'albumCategory' in projection && !('cdnUrl' in projection);
            return Promise.resolve(hasModelFilter ? (options.media ?? []) : (options.queueMedia ?? [])).then(resolve);
          }
          return Promise.resolve([]).then(resolve);
        };
        return chain;
      },
    };
    return chain;
  });
  return { select };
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
});
