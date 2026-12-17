import { toPublicModelProfile } from './public-model.serializer';

describe('public contact visibility across response shapes', () => {
  const profile = { id: 'profile-1', contactsHidden: false, isPlacementActive: true,
    contactTelegram: '@private', contactWhatsapp: '+79990000000', contactMax: 'private' };

  it('masks administratively hidden contacts even with active placement or a view grant', () => {
    for (const grant of [false, true]) {
      expect(toPublicModelProfile({ ...profile, contactsHidden: true }, grant)).toMatchObject({
        contactsHidden: true, contactTelegram: null, contactWhatsapp: null, contactMax: null,
      });
    }
  });

  it('masks inactive contacts by default while retaining the explicit signed-grant path', () => {
    const inactive = { ...profile, isPlacementActive: false };
    expect(toPublicModelProfile(inactive)).toMatchObject({
      contactTelegram: null, contactWhatsapp: null, contactMax: null,
    });
    expect(toPublicModelProfile(inactive, true).contactTelegram).toBe('@private');
    expect(toPublicModelProfile(profile).contactTelegram).toBe('@private');
  });
});
