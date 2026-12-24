import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModelsController } from './models.controller';
import type { RequestWithUser } from '../auth/guards/jwt-auth.guard';

const MODEL_PROFILE_ID = '33333333-3333-4333-8333-333333333333';
const MODEL_USER_ID = '44444444-4444-4444-8444-444444444444';
const MANAGER_ID = '55555555-5555-4555-8555-555555555555';
const OTHER_USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROGRAM_ID = '66666666-6666-4666-8666-666666666666';

function makeReq(userId: string, role: string): RequestWithUser {
  return { user: { userId, role } } as unknown as RequestWithUser;
}

describe('ModelsController.update — ownership check', () => {
  let controller: ModelsController;
  let modelsService: { findById: jest.Mock; updateProfile: jest.Mock; updateProfileWithPrograms: jest.Mock };
  let employeesService: { getAccess: jest.Mock };

  const baseProfile = () => ({ id: MODEL_PROFILE_ID, userId: MODEL_USER_ID, managerId: MANAGER_ID } as any);

  beforeEach(() => {
    modelsService = {
      findById: jest.fn().mockResolvedValue(baseProfile()),
      updateProfile: jest.fn().mockImplementation((id, patch) => Promise.resolve({ ...baseProfile(), ...patch })),
      updateProfileWithPrograms: jest.fn().mockImplementation((id, patch) => Promise.resolve({ ...baseProfile(), ...patch })),
    };
    employeesService = { getAccess: jest.fn().mockResolvedValue(null) };

    // Прямая конструкция контроллера (без Test.createTestingModule) — методы вызываются
    // напрямую, минуя HTTP/guard pipeline, так что гварды (@UseGuards) резолвить не нужно.
    controller = new ModelsController(modelsService as any, {} as any, {} as any, employeesService as any, {} as any);
  });

  it('throws NotFound when the profile does not exist', async () => {
    modelsService.findById.mockResolvedValue(null);
    await expect(
      controller.update(makeReq(MODEL_USER_ID, 'model'), MODEL_PROFILE_ID, { displayName: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('allows a model to edit her own profile', async () => {
    await controller.update(makeReq(MODEL_USER_ID, 'model'), MODEL_PROFILE_ID, { displayName: 'New name' });
    expect(modelsService.updateProfile).toHaveBeenCalledWith(MODEL_PROFILE_ID, expect.objectContaining({ displayName: 'New name' }));
  });

  it('updates selected programs together with the own profile', async () => {
    await controller.update(makeReq(MODEL_USER_ID, 'model'), MODEL_PROFILE_ID, {
      displayName: 'New name',
      programIds: [PROGRAM_ID],
      detachProgramIds: ['77777777-7777-4777-8777-777777777777'],
    });
    expect(modelsService.updateProfileWithPrograms).toHaveBeenCalledWith(
      MODEL_PROFILE_ID,
      expect.objectContaining({ displayName: 'New name' }),
      [PROGRAM_ID],
      ['77777777-7777-4777-8777-777777777777'],
    );
    expect(modelsService.updateProfile).not.toHaveBeenCalled();
  });

  it('does not allow replacing programs on another model\'s profile', async () => {
    await expect(
      controller.update(makeReq(OTHER_USER_ID, 'model'), MODEL_PROFILE_ID, { programIds: [PROGRAM_ID] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(modelsService.updateProfileWithPrograms).not.toHaveBeenCalled();
  });

  it('throws Forbidden when a model tries to edit another model\'s profile (IDOR check)', async () => {
    await expect(
      controller.update(makeReq(OTHER_USER_ID, 'model'), MODEL_PROFILE_ID, { displayName: 'Hijacked' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(modelsService.updateProfile).not.toHaveBeenCalled();
  });

  it('allows the assigned manager to edit any field of their own model', async () => {
    await controller.update(makeReq(MANAGER_ID, 'manager'), MODEL_PROFILE_ID, { rateHourly: '5000.00', isPublished: true });
    expect(modelsService.updateProfile).toHaveBeenCalledWith(
      MODEL_PROFILE_ID,
      expect.objectContaining({ rateHourly: '5000.00', isPublished: true }),
    );
  });

  it('passes programIds and isPublished on admin create to createFullProfile', async () => {
    const createFullProfile = jest.fn().mockResolvedValue(baseProfile());
    (modelsService as any).createFullProfile = createFullProfile;
    await controller.create(makeReq(MANAGER_ID, 'admin'), {
      displayName: 'New model',
      programIds: [PROGRAM_ID],
      isPublished: false,
    });
    expect(createFullProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: 'New model',
        programIds: [PROGRAM_ID],
        isPublished: false,
        managerId: MANAGER_ID,
      }),
    );
  });

  it('throws Forbidden when a manager tries to edit a model they do not manage (IDOR check)', async () => {
    await expect(
      controller.update(makeReq(OTHER_USER_ID, 'manager'), MODEL_PROFILE_ID, { rateHourly: '1.00' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(modelsService.updateProfile).not.toHaveBeenCalled();
  });

  it('strips managerCommissionRate/platformCommissionRate for a manager editing their own model', async () => {
    await controller.update(makeReq(MANAGER_ID, 'manager'), MODEL_PROFILE_ID, {
      managerCommissionRate: '0.900',
      platformCommissionRate: '0',
    } as any);
    const patch = modelsService.updateProfile.mock.calls[0][1];
    expect(patch.managerCommissionRate).toBeUndefined();
    expect(patch.platformCommissionRate).toBeUndefined();
  });

  it('allows admin to set commission rates on any model', async () => {
    await controller.update(makeReq(OTHER_USER_ID, 'admin'), MODEL_PROFILE_ID, {
      managerCommissionRate: '0.900',
    } as any);
    const patch = modelsService.updateProfile.mock.calls[0][1];
    expect(patch.managerCommissionRate).toBe('0.900');
  });

  it('allows an employee with canEditModels for their manager\'s model', async () => {
    employeesService.getAccess.mockResolvedValue({ managerId: MANAGER_ID, canEditModels: true });
    await controller.update(makeReq(OTHER_USER_ID, 'employee'), MODEL_PROFILE_ID, { displayName: 'Edited by employee' });
    expect(modelsService.updateProfile).toHaveBeenCalled();
  });

  it('strips isPublished for an employee even with canEditModels', async () => {
    employeesService.getAccess.mockResolvedValue({ managerId: MANAGER_ID, canEditModels: true });
    await controller.update(makeReq(OTHER_USER_ID, 'employee'), MODEL_PROFILE_ID, { isPublished: false } as any);
    const patch = modelsService.updateProfile.mock.calls[0][1];
    expect(patch.isPublished).toBeUndefined();
  });

  it('throws Forbidden for an employee without canEditModels', async () => {
    employeesService.getAccess.mockResolvedValue({ managerId: MANAGER_ID, canEditModels: false });
    await expect(
      controller.update(makeReq(OTHER_USER_ID, 'employee'), MODEL_PROFILE_ID, { displayName: 'x' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('разрешает менять contactsHidden только admin/moderator', async () => {
    await controller.update(makeReq(MODEL_USER_ID, 'model'), MODEL_PROFILE_ID, { contactsHidden: false });
    expect(modelsService.updateProfile.mock.calls[0][1].contactsHidden).toBeUndefined();

    await controller.update(makeReq(OTHER_USER_ID, 'admin'), MODEL_PROFILE_ID, { contactsHidden: true });
    expect(modelsService.updateProfile.mock.calls[1][1].contactsHidden).toBe(true);
  });

  it('getBySlug при contactsHidden=true не отдаёт контакты мессенджеров даже при активном показе', async () => {
    const config = new ConfigService({ JWT_SECRET: 'test-secret-for-view-tokens' });
    const c = new ModelsController(modelsService as any, {} as any, {} as any, employeesService as any, {} as any, config);
    (modelsService as any).findBySlugPublic = jest.fn().mockResolvedValue({
      ...baseProfile(),
      slug: 'anna',
      displayName: 'Анна',
      isPlacementActive: true,
      contactsHidden: true,
      contactTelegram: '@love_manager_msk',
      contactWhatsapp: '+79168614508',
      contactMax: '@max',
    });
    (c as any).withPrograms = jest.fn().mockImplementation(async (p: unknown) => ({
      ...(p as object),
      contactTelegram: '@love_manager_msk',
      contactWhatsapp: '+79168614508',
      contactMax: '@max',
      programs: [],
    }));

    const res = await c.getBySlug('anna');
    expect(res).toMatchObject({ contactsHidden: true, contactTelegram: null, contactWhatsapp: null, contactMax: null });
  });
});

describe('ModelsController public list contact policy', () => {
  it('does not expose hidden or inactive contacts through catalog, promoted or favorites responses', async () => {
    const rows = [
      { id: MODEL_PROFILE_ID, isPlacementActive: true, contactsHidden: true, contactTelegram: '@hidden', contactWhatsapp: '123', contactMax: 'hidden' },
      { id: MODEL_USER_ID, isPlacementActive: false, contactsHidden: false, contactTelegram: '@inactive', contactWhatsapp: '456', contactMax: 'inactive' },
    ];
    const models = { findBySlugsPublic: jest.fn().mockResolvedValue(rows),
      findPromotedPublic: jest.fn().mockResolvedValue(rows), getCatalog: jest.fn().mockResolvedValue(rows),
      countCatalog: jest.fn().mockResolvedValue(2) };
    const media = { getPublicMediaForModels: jest.fn().mockResolvedValue({}) };
    const boosts = { getActiveTiers: jest.fn().mockResolvedValue({}) };
    const controller = new ModelsController(models as any, media as any, {} as any, {} as any, boosts as any,
      { get: () => 'test-only-public-contact-secret' } as any);
    const response = { setHeader: jest.fn() } as any;
    const results = [await controller.getPublicBatch('one,two'), await controller.getPromoted(undefined, '24'),
      await controller.getCatalog({}, response)];
    for (const result of results) {
      for (const item of result) expect(item).toMatchObject({ contactTelegram: null, contactWhatsapp: null, contactMax: null });
    }
  });
});

describe('ModelsController.getMy — staff-список сохраняет флаги витрины', () => {
  const rows = () => [{
    id: MODEL_PROFILE_ID,
    userId: MODEL_USER_ID,
    isPlacementActive: true,
    permanentPlacement: true,
    isFeaturedTop: true,
    isFeaturedNew: false,
  }];

  function makeController() {
    const models = {
      getCatalog: jest.fn().mockImplementation(() => Promise.resolve(rows())),
      countCatalog: jest.fn().mockResolvedValue(1),
      getAdminListEnrichment: jest.fn().mockResolvedValue(new Map([[MODEL_PROFILE_ID, { userLogin: 'anna' }]])),
    };
    const media = { getPublicMediaForModels: jest.fn().mockResolvedValue({}) };
    const boosts = { getActiveTiers: jest.fn().mockResolvedValue({}) };
    const controller = new ModelsController(models as any, media as any, {} as any, {} as any, boosts as any,
      { get: () => 'test-only-showcase-secret' } as any);
    return { controller, models };
  }

  it('admin-список отдаёт permanentPlacement/isFeaturedTop/isFeaturedNew поверх публичного сериализатора', async () => {
    const { controller } = makeController();
    const res = { setHeader: jest.fn() } as any;
    const result = await controller.getMyModels(makeReq(OTHER_USER_ID, 'admin'), {}, res);
    expect(result[0]).toMatchObject({
      permanentPlacement: true,
      isFeaturedTop: true,
      isFeaturedNew: false,
      userLogin: 'anna',
    });
  });

  it('список менеджера флаги витрины не получает', async () => {
    const { controller, models } = makeController();
    const res = { setHeader: jest.fn() } as any;
    const result = await controller.getMyModels(makeReq(MANAGER_ID, 'manager'), {}, res);
    expect(models.getAdminListEnrichment).not.toHaveBeenCalled();
    expect((result[0] as any).permanentPlacement).toBeUndefined();
    expect((result[0] as any).isFeaturedTop).toBeUndefined();
  });
});
