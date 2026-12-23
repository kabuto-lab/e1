import { ModelsController } from './models.controller';
import { VIEW_TOKEN_TTL_MS, signViewToken, verifyViewToken } from './view-token';

const SECRET = 'test-secret-key';

describe('View-token ?t= (contacts after placement ends)', () => {
  const now = 1_800_000_000_000;

  it('signs and verifies profile-bound tokens; rejects tampering, wrong profile, wrong secret and expiry', () => {
    const token = signViewToken('profile-1', SECRET, now);
    expect(verifyViewToken(token, 'profile-1', SECRET, now + 59 * 60_000)).toBe(true);
    expect(verifyViewToken(token, 'profile-2', SECRET, now + 1000)).toBe(false);
    expect(verifyViewToken(token, 'profile-1', 'other-secret', now + 1000)).toBe(false);
    expect(verifyViewToken(token, 'profile-1', SECRET, now + VIEW_TOKEN_TTL_MS + 1)).toBe(false);

    const [payload, sig] = token.split('.');
    expect(verifyViewToken(`${payload}x.${sig}`, 'profile-1', SECRET, now)).toBe(false);
    expect(verifyViewToken(`${payload}.${sig.slice(0, -1)}x`, 'profile-1', SECRET, now)).toBe(false);
    expect(verifyViewToken('garbage', 'profile-1', SECRET, now)).toBe(false);
  });

  it('controller returns viewToken for active profile, contacts with valid ?t= and strips contacts without it', async () => {
    const baseProfile = {
      id: 'p1',
      slug: 'anna',
      displayName: 'Анна',
      contactTelegram: '@anna',
      contactWhatsapp: '+79001112233',
      contactMax: '@annamax',
    };
    const modelsService = {
      findBySlugPublic: jest.fn(),
      getProgramsForModel: jest.fn().mockResolvedValue([{ id: 'prog-1' }]),
    };
    const config = { get: (k: string) => (k === 'JWT_SECRET' ? SECRET : undefined) };
    const controller = new ModelsController(modelsService as any, {} as any, {} as any, {} as any, {} as any, config as any);

    // 1. Активная анкета → выдаёт viewToken и контакты
    modelsService.findBySlugPublic.mockResolvedValueOnce({ ...baseProfile, isPlacementActive: true });
    const active = await controller.getBySlug('anna');
    expect(active.isPlacementActive).toBe(true);
    expect(active.contactTelegram).toBe('@anna');
    const viewToken = (active as { viewToken?: string }).viewToken;
    expect(typeof viewToken).toBe('string');

    // 2. Показ закончился, токена нет → скрыты только контакты (анкета, программы и галерея открыты)
    modelsService.findBySlugPublic.mockResolvedValueOnce({ ...baseProfile, isPlacementActive: false });
    const stranger = await controller.getBySlug('anna');
    expect(stranger).toMatchObject({
      isPlacementActive: false,
      hasViewGrant: false,
      contactTelegram: null,
      contactWhatsapp: null,
      contactMax: null,
      programs: [{ id: 'prog-1' }],
    });

    // 3. Показ закончился, но ?t= из п.1 валиден → контакты доступны
    modelsService.findBySlugPublic.mockResolvedValueOnce({ ...baseProfile, isPlacementActive: false });
    const returning = await controller.getBySlug('anna', viewToken);
    expect(returning).toMatchObject({ isPlacementActive: false, hasViewGrant: true, contactTelegram: '@anna' });

    // 4. Поддельный ?t= → контакты скрыты
    modelsService.findBySlugPublic.mockResolvedValueOnce({ ...baseProfile, isPlacementActive: false });
    const forged = await controller.getBySlug('anna', `${viewToken}x`);
    expect(forged.hasViewGrant).toBe(false);
    expect(forged.contactTelegram).toBeNull();
  });
});
