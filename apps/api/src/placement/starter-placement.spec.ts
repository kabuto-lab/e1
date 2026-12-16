import { ensureStarterPlacement, STARTER_PLACEMENT_DAYS } from './starter-placement';

describe('ensureStarterPlacement', () => {
  const base = { id: 'm1', userId: 'u1', verificationStatus: 'verified', isPublished: true };

  it('skips unverified or unpublished profiles without querying the DB', async () => {
    const execute = jest.fn();
    expect(await ensureStarterPlacement({ execute }, { ...base, verificationStatus: 'pending' })).toBe(false);
    expect(await ensureStarterPlacement({ execute }, { ...base, isPublished: false })).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });

  it('inserts 7 free day slots when no active slot exists (handles postgres array and { rows } shapes)', async () => {
    const sevenRows = Array.from({ length: STARTER_PLACEMENT_DAYS }, (_, i) => ({ id: `s${i}` }));
    const executeArray = jest.fn().mockResolvedValue(sevenRows);
    expect(await ensureStarterPlacement({ execute: executeArray }, base)).toBe(true);
    expect(executeArray).toHaveBeenCalledTimes(1);

    const executePg = jest.fn().mockResolvedValue({ rows: sevenRows });
    expect(await ensureStarterPlacement({ execute: executePg }, base)).toBe(true);
  });

  it('returns false when an active slot already exists (0 inserted rows)', async () => {
    const execute = jest.fn().mockResolvedValue([]);
    expect(await ensureStarterPlacement({ execute }, base)).toBe(false);
  });
});
