import { SQL } from 'drizzle-orm';
import { ModelsController } from './models.controller';
import { ModelsService } from './models.service';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';

function sqlText(node: unknown): string {
  if (node instanceof SQL) return node.queryChunks.map((c) => sqlText(c)).join('');
  if (Array.isArray(node)) return node.map(sqlText).join('');
  if (node && typeof node === 'object' && Symbol.for('drizzle:Name') in node) return String((node as any)[Symbol.for('drizzle:Name')]);
  if (node && typeof node === 'object' && 'value' in node) return String((node as { value: unknown }).value);
  if (node && typeof node === 'object' && 'name' in node) return String((node as { name: unknown }).name);
  return '';
}

describe('Catalog filters — controller parsing and service SQL', () => {
  it('controller passes search, online, price and body ranges to service and sets X-Total-Count', async () => {
    const modelsService = {
      getCatalog: jest.fn().mockResolvedValue([{ id: 'm1' }]),
      countCatalog: jest.fn().mockResolvedValue(1),
    };
    const mediaService = { getPublicMediaForModels: jest.fn().mockResolvedValue({}) };
    const boostsService = { getActiveTiers: jest.fn().mockResolvedValue({}) };
    const controller = new ModelsController(modelsService as any, mediaService as any, {} as any, {} as any, boostsService as any);
    const res = { setHeader: jest.fn() };

    const result = await controller.getCatalog({
      search: 'Анна',
      availabilityStatus: 'online',
      city: 'Сочи',
      priceMin: '3000',
      priceMax: '20000',
      heightMin: '165',
      heightMax: '180',
      weightMin: '50',
      weightMax: '65',
      bustMin: '2',
      bustMax: '4',
      districtOrMetro: 'Арбат',
      premiumOnly: 'true',
      hasVideoOnly: 'true',
      activeContactsOnly: 'true',
      programIds: ['66666666-6666-4666-8666-666666666666, 77777777-7777-4777-8777-777777777777', 'not-a-uuid'],
      orderBy: 'price',
      order: 'asc',
      limit: '20',
    }, res as any);

    const expected = expect.objectContaining({
      search: 'Анна',
      availabilityStatus: 'online',
      city: 'Сочи',
      priceMin: 3000,
      priceMax: 20000,
      heightMin: 165,
      heightMax: 180,
      weightMin: 50,
      weightMax: 65,
      bustMin: 2,
      bustMax: 4,
      districtOrMetro: 'Арбат',
      premiumOnly: true,
      hasVideoOnly: true,
      activeContactsOnly: true,
      programIds: ['66666666-6666-4666-8666-666666666666', '77777777-7777-4777-8777-777777777777'],
      orderBy: 'price',
      order: 'asc',
      limit: 20,
      offset: 0,
    });
    expect(modelsService.getCatalog).toHaveBeenCalledWith(expected);
    expect(modelsService.countCatalog).toHaveBeenCalledWith(expected);
    expect(res.setHeader).toHaveBeenCalledWith('X-Total-Count', '1');
    expect(result).toEqual([expect.objectContaining({ id: 'm1', media: [], activeBoostTier: null })]);
  });

  it('catalog serializer never leaks phone, email, verification video or internal commission fields', async () => {
    const modelsService = {
      getCatalog: jest.fn().mockResolvedValue([{
        id: 'm1',
        userId: 'u1',
        displayName: 'Анна',
        slug: 'anna',
        contactPhone: '+79001234567',
        contactEmail: 'secret@example.com',
        videoVerificationUrl: 'https://cdn/verif.mp4',
        managerCommissionRate: '0.100',
        platformCommissionRate: '0.050',
        operatorUserId: 'op-1',
        contactTelegram: '@anna',
      }]),
      countCatalog: jest.fn().mockResolvedValue(1),
    };
    const mediaService = { getPublicMediaForModels: jest.fn().mockResolvedValue({}) };
    const boostsService = { getActiveTiers: jest.fn().mockResolvedValue({}) };
    const controller = new ModelsController(modelsService as any, mediaService as any, {} as any, {} as any, boostsService as any);
    const res = { setHeader: jest.fn() };

    const [item] = await controller.getCatalog({}, res as any);
    expect(item).toMatchObject({ id: 'm1', displayName: 'Анна', contactTelegram: '@anna' });
    for (const forbidden of ['contactPhone', 'contactEmail', 'videoVerificationUrl', 'managerCommissionRate', 'platformCommissionRate', 'operatorUserId']) {
      expect(item).not.toHaveProperty(forbidden);
    }
  });

  it('controller ignores negative/non-numeric filter bounds and caps limit', async () => {
    const modelsService = { getCatalog: jest.fn().mockResolvedValue([]), countCatalog: jest.fn().mockResolvedValue(0) };
    const mediaService = { getPublicMediaForModels: jest.fn().mockResolvedValue({}) };
    const boostsService = { getActiveTiers: jest.fn().mockResolvedValue({}) };
    const controller = new ModelsController(modelsService as any, mediaService as any, {} as any, {} as any, boostsService as any);
    await controller.getCatalog({ priceMin: '-100', heightMin: 'abc', limit: '9999' }, { setHeader: jest.fn() } as any);
    expect(modelsService.getCatalog).toHaveBeenCalledWith(expect.objectContaining({
      priceMin: undefined,
      heightMin: undefined,
      limit: 100,
    }));
  });

  it('service emits ASC/DESC before NULLS LAST for price sort and safe numeric ranges', async () => {
    let capturedOrder: unknown;
    let capturedWhere: unknown;
    const chain: any = {
      from: () => chain,
      where: (w: unknown) => { capturedWhere = w; return chain; },
      orderBy: (...o: unknown[]) => { capturedOrder = o.length === 1 ? o[0] : o; return chain; },
      limit: () => chain,
      offset: () => Promise.resolve([]),
    };
    const db = { select: () => chain };
    const service = new ModelsService(db as any, {} as any, {} as any);

    await service.getCatalog({ orderBy: 'price', order: 'asc', priceMin: 1000, heightMin: 165, bustMax: 4, ageMax: 35 });
    // С активными фильтрами первым идёт приоритет бустов, вторым — цена ASC NULLS LAST
    const orders = (Array.isArray(capturedOrder) ? capturedOrder : [capturedOrder]).map((o) => sqlText(o).replace(/\s+/g, ' '));
    const priceOrder = orders.find((t) => t.includes('NULLS LAST')) ?? '';
    expect(priceOrder).toContain('ASC NULLS LAST');
    expect(priceOrder.indexOf('ASC')).toBeLessThan(priceOrder.indexOf('NULLS LAST'));
    const whereSql = sqlText(capturedWhere);
    expect(whereSql).toContain('jsonb_typeof');
    expect(whereSql).toContain('rate_hourly');

    await service.getCatalog({ orderBy: 'price', order: 'desc' });
    expect(sqlText(capturedOrder)).toContain('DESC NULLS LAST');
  });

  it('public catalog keeps inactive profiles in regular listing and flags isPlacementActive; activeContactsOnly filters by active slot', async () => {
    let capturedWhere: unknown;
    let rows: unknown[] = [];
    let activeSlotRows: unknown[] = [];
    const chain: any = {
      from: (table: any) => {
        chain.isSlots = table?.[Symbol.for('drizzle:Name')] === 'model_placement_slots';
        return chain;
      },
      where: (w: unknown) => { if (!chain.isSlots) capturedWhere = w; return chain; },
      orderBy: () => chain,
      limit: () => chain,
      offset: () => Promise.resolve(rows),
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve(chain.isSlots ? activeSlotRows : rows).then(resolve),
    };
    const db = { select: () => chain };
    const service = new ModelsService(db as any, {} as any, {} as any);

    await service.getCatalog();
    expect(sqlText(capturedWhere)).toContain('is_published');
    expect(sqlText(capturedWhere)).not.toContain('model_placement_slots');

    rows = [{ id: 'm1', slug: 'anna', userId: 'u1', contactTelegram: '@anna', contactsHidden: false }];
    activeSlotRows = [{ modelProfileId: 'm1' }];
    const catalogRows = await service.getCatalog();
    expect(catalogRows[0]).toMatchObject({ id: 'm1', isPlacementActive: true });
    activeSlotRows = [];
    const inactiveCatalog = await service.getCatalog();
    expect(inactiveCatalog[0]).toMatchObject({ id: 'm1', isPlacementActive: false });

    await service.getCatalog({ activeContactsOnly: true });
    expect(sqlText(capturedWhere)).toContain('contacts_hidden');
    expect(sqlText(capturedWhere)).toContain('model_placement_slots');

    capturedWhere = undefined;
    await service.getCatalog({ includeDrafts: true });
    expect(capturedWhere).toBeUndefined();

    rows = [{ id: 'm1', slug: 'anna', userId: 'u1', contactTelegram: '@anna' }];
    activeSlotRows = [];
    const inactive = await service.findBySlugPublic('anna');
    expect(inactive).toMatchObject({ slug: 'anna', isPlacementActive: false });
    activeSlotRows = [{ id: 'slot-1' }];
    const active = await service.findBySlugPublic('anna');
    expect(active).toMatchObject({ slug: 'anna', isPlacementActive: true });

    // Бессрочный показ от администрации не требует активного слота
    activeSlotRows = [];
    rows = [{ id: 'm1', slug: 'anna', userId: 'u1', contactTelegram: '@anna', permanentPlacement: true }];
    const permanent = await service.findBySlugPublic('anna');
    expect(permanent).toMatchObject({ slug: 'anna', isPlacementActive: true });

    // Поиск с явной сортировкой по цене всё равно ставит продвигаемые анкеты первыми
    let capturedOrders: unknown[] = [];
    chain.orderBy = (...o: unknown[]) => { capturedOrders = o; return chain; };
    await service.getCatalog({ search: 'Анна', orderBy: 'price', order: 'asc' });
    expect(capturedOrders.length).toBeGreaterThanOrEqual(3);
    expect(sqlText(capturedOrders[0])).toContain('model_placement_slots');
    expect(sqlText(capturedOrders[1])).toContain('model_boosts');
  });

  it('service emits metro/district, premium, video and program filters and boost-first default order', async () => {
    let capturedWhere: unknown;
    let capturedOrders: unknown[] = [];
    const chain: any = {
      from: () => chain,
      innerJoin: () => chain,
      where: (w: unknown) => { capturedWhere = w; return chain; },
      orderBy: (...o: unknown[]) => { capturedOrders = o; return chain; },
      limit: () => chain,
      offset: () => Promise.resolve([]),
    };
    const db = { select: () => chain };
    const service = new ModelsService(db as any, {} as any, {} as any);

    await service.getCatalog({
      districtOrMetro: 'Арбат',
      premiumOnly: true,
      hasVideoOnly: true,
      programIds: ['66666666-6666-4666-8666-666666666666'],
    });
    const whereSql = sqlText(capturedWhere);
    expect(whereSql).toContain('district');
    expect(whereSql).toContain('metro');
    expect(whereSql).toContain('rate_hourly >=');
    expect(whereSql).toContain('media_files');
    expect(whereSql).toContain('exists');
    expect(capturedOrders.length).toBeGreaterThanOrEqual(3);
    expect(sqlText(capturedOrders[0])).toContain('model_placement_slots');
    expect(sqlText(capturedOrders[1])).toContain('model_boosts');

    capturedOrders = [];
    await service.getCatalog({ orderBy: 'price', order: 'asc' });
    expect(capturedOrders).toHaveLength(2);
    expect(sqlText(capturedOrders[1])).toContain('ASC NULLS LAST');
  });

  it('findPromotedPublic filters by active home boost without hiding unpaid regular profiles', async () => {
    let capturedWhere: unknown;
    const chain: any = {
      from: () => chain,
      where: (w: unknown) => { capturedWhere = w; return chain; },
      orderBy: () => chain,
      limit: () => Promise.resolve([]),
    };
    const db = { select: () => chain };
    const service = new ModelsService(db as any, {} as any, {} as any);

    await service.findPromotedPublic('Москва', 8);
    const whereSql = sqlText(capturedWhere);
    expect(whereSql).toContain('model_boosts');
    expect(whereSql).toContain('tier =');
    expect(whereSql).toContain('city');
    const collectParams = (node: unknown, seen = new Set<unknown>()): string[] => {
      if (typeof node === 'string' || typeof node === 'number') return [String(node)];
      if (!node || typeof node !== 'object' || seen.has(node)) return [];
      if (node instanceof SQL || Array.isArray(node)) {
        seen.add(node);
        const chunks = node instanceof SQL ? node.queryChunks : node;
        return chunks.flatMap((c) => collectParams(c, seen));
      }
      const ctor = (node as object).constructor?.name;
      if (ctor === 'Param') return [String((node as { value: unknown }).value)];
      if (ctor?.startsWith('Pg') || Symbol.for('drizzle:Name') in node) return [];
      seen.add(node);
      return Object.values(node).flatMap((v) => collectParams(v, seen));
    };
    const boundValues = collectParams(capturedWhere);
    expect(boundValues).toContain('home');
    expect(boundValues).toContain('Москва');
  });

  it('hasVideoOnly excludes verification videos; boost ordering is FIFO (earliest paid first)', async () => {
    let capturedWhere: unknown;
    let catalogOrders: unknown[] = [];
    let promotedOrders: unknown[] = [];
    const chain: any = {
      from: () => chain,
      where: (w: unknown) => { capturedWhere = w; return chain; },
      orderBy: (...o: unknown[]) => { catalogOrders = o; return chain; },
      limit: () => chain,
      offset: () => Promise.resolve([]),
    };
    const db = { select: () => chain };
    const service = new ModelsService(db as any, {} as any, {} as any);

    await service.getCatalog({ hasVideoOnly: true });
    const whereSql = sqlText(capturedWhere);
    expect(whereSql).toContain('verification_video');
    expect(whereSql).toContain('verified');
    expect(catalogOrders[0]).toBeDefined();
    expect(sqlText(catalogOrders[0])).toContain('model_placement_slots');
    expect(sqlText(catalogOrders[1])).toContain('model_boosts');
    expect(sqlText(catalogOrders[2])).toContain('min(');
    expect(sqlText(catalogOrders[2])).toContain('ASC NULLS LAST');

    chain.limit = () => Promise.resolve([]);
    chain.orderBy = (...o: unknown[]) => { promotedOrders = o; return chain; };
    await service.findPromotedPublic(undefined, 24);
    expect(sqlText(promotedOrders[0])).toContain('min(');
    expect(sqlText(promotedOrders[0])).toContain('LEAST(COALESCE(featured_top_at');
    expect(sqlText(promotedOrders[0])).toContain('ASC');
  });

  it('featuredNewFirst relaxes createdAfter for pinned models and orders them first', async () => {
    let capturedWhere: unknown;
    let capturedOrders: unknown[] = [];
    const chain: any = {
      from: () => chain,
      where: (w: unknown) => { capturedWhere = w; return chain; },
      orderBy: (...o: unknown[]) => { capturedOrders = o; return chain; },
      limit: () => chain,
      offset: () => Promise.resolve([]),
    };
    const service = new ModelsService({ select: () => chain } as any, {} as any, {} as any);
    await service.getCatalog({ featuredNewFirst: true, createdAfter: '2026-12-09T00:00:00.000Z', orderBy: 'createdAt' });
    const whereSql = sqlText(capturedWhere);
    expect(whereSql).toContain('is_featured_new');
    expect(whereSql).toContain('created_at');
    expect(sqlText(capturedOrders[0])).toContain('is_featured_new');
    expect(sqlText(capturedOrders[1])).toContain('featured_new_at');
  });

  it('withTelegramFallback fills contactTelegram from users.telegramUsername only when empty', async () => {
    const rows = [
      { id: 'm1', userId: 'u1', contactTelegram: null },
      { id: 'm2', userId: 'u2', contactTelegram: '@manual_nick' },
    ];
    const chain: any = {
      from: (table: any) => {
        chain.isUsers = table?.[Symbol.for('drizzle:Name')] === 'users';
        return chain;
      },
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      offset: () => Promise.resolve(rows),
      then: (resolve: (rows: unknown[]) => unknown) =>
        Promise.resolve(chain.isUsers ? [{ id: 'u1', telegramUsername: 'tg_nick' }, { id: 'u2', telegramUsername: 'other' }] : rows).then(resolve),
    };
    const service = new ModelsService({ select: () => chain } as any, {} as any, {} as any);
    const result = await service.getCatalog();
    expect(result[0].contactTelegram).toBe('@tg_nick');
    expect(result[1].contactTelegram).toBe('@manual_nick');
  });

  it('getPublicBatch deduplicates, trims slugs, caps at 50 and returns [] for empty input', async () => {
    const modelsService = {
      findBySlugsPublic: jest.fn().mockResolvedValue([{ id: 'm1', slug: 'anna' }]),
    };
    const mediaService = { getPublicMediaForModels: jest.fn().mockResolvedValue({}) };
    const controller = new ModelsController(modelsService as any, mediaService as any, {} as any, {} as any, {} as any);

    expect(await controller.getPublicBatch(' , ')).toEqual([]);
    expect(modelsService.findBySlugsPublic).not.toHaveBeenCalled();

    const result = await controller.getPublicBatch(' anna,anna, bella , ');
    expect(modelsService.findBySlugsPublic).toHaveBeenCalledWith(['anna', 'bella']);
    expect(result).toEqual([expect.objectContaining({ id: 'm1', slug: 'anna', media: [] })]);

    const many = Array.from({ length: 60 }, (_, i) => `slug-${i}`).join(',');
    await controller.getPublicBatch(many);
    expect(modelsService.findBySlugsPublic).toHaveBeenLastCalledWith(expect.arrayContaining(['slug-0', 'slug-49']));
    expect(modelsService.findBySlugsPublic.mock.calls.at(-1)?.[0]).toHaveLength(50);
  });

  it('createdAfter and excludeIds filter both list and countCatalog', async () => {
    let capturedWhere: unknown;
    const chain: any = {
      from: () => chain,
      where: (w: unknown) => { capturedWhere = w; return chain; },
      orderBy: () => chain,
      limit: () => chain,
      offset: () => Promise.resolve([]),
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([{ value: 0 }]).then(resolve),
    };
    const db = { select: () => chain };
    const service = new ModelsService(db as any, {} as any, {} as any);
    const id = '11111111-2222-3333-4444-555555555555';
    const since = '2026-12-07T00:00:00.000Z';

    await service.getCatalog({ createdAfter: since, excludeIds: [id] });
    expect(sqlText(capturedWhere)).toContain('created_at');
    expect(sqlText(capturedWhere)).toContain('not in');

    await service.countCatalog({ createdAfter: since, excludeIds: [id] });
    expect(sqlText(capturedWhere)).toContain('created_at');
    expect(sqlText(capturedWhere)).toContain('not in');

    // Невалидная дата игнорируется безопасно
    await service.getCatalog({ createdAfter: 'not-a-date' });
    expect(sqlText(capturedWhere)).not.toContain('created_at >=');
  });
});
