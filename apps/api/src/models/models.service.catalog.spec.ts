import { SQL } from 'drizzle-orm';
import { ModelsController } from './models.controller';
import { ModelsService } from './models.service';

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
    const controller = new ModelsController(modelsService as any, mediaService as any, {} as any, {} as any);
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
      orderBy: 'price',
      order: 'asc',
      limit: 20,
      offset: 0,
    });
    expect(modelsService.getCatalog).toHaveBeenCalledWith(expected);
    expect(modelsService.countCatalog).toHaveBeenCalledWith(expected);
    expect(res.setHeader).toHaveBeenCalledWith('X-Total-Count', '1');
    expect(result).toEqual([{ id: 'm1', media: [] }]);
  });

  it('controller ignores negative/non-numeric filter bounds and caps limit', async () => {
    const modelsService = { getCatalog: jest.fn().mockResolvedValue([]), countCatalog: jest.fn().mockResolvedValue(0) };
    const mediaService = { getPublicMediaForModels: jest.fn().mockResolvedValue({}) };
    const controller = new ModelsController(modelsService as any, mediaService as any, {} as any, {} as any);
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
      orderBy: (o: unknown) => { capturedOrder = o; return chain; },
      limit: () => chain,
      offset: () => Promise.resolve([]),
    };
    const db = { select: () => chain };
    const service = new ModelsService(db as any, {} as any, {} as any);

    await service.getCatalog({ orderBy: 'price', order: 'asc', priceMin: 1000, heightMin: 165, bustMax: 4, ageMax: 35 });
    expect(sqlText(capturedOrder).replace(/\s+/g, ' ')).toContain('ASC NULLS LAST');
    expect(sqlText(capturedOrder).indexOf('ASC')).toBeLessThan(sqlText(capturedOrder).indexOf('NULLS LAST'));
    const whereSql = sqlText(capturedWhere);
    expect(whereSql).toContain('jsonb_typeof');
    expect(whereSql).toContain('rate_hourly');

    await service.getCatalog({ orderBy: 'price', order: 'desc' });
    expect(sqlText(capturedOrder)).toContain('DESC NULLS LAST');
  });

  it('public catalog and public slug lookup require an active paid placement slot', async () => {
    let capturedWhere: unknown;
    const chain: any = {
      from: () => chain,
      where: (w: unknown) => { capturedWhere = w; return chain; },
      orderBy: () => chain,
      limit: () => chain,
      offset: () => Promise.resolve([]),
      then: (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve),
    };
    const db = { select: () => chain };
    const service = new ModelsService(db as any, {} as any, {} as any);

    await service.getCatalog();
    expect(sqlText(capturedWhere)).toContain('model_placement_slots');

    capturedWhere = undefined;
    await service.getCatalog({ includeDrafts: true });
    expect(capturedWhere).toBeUndefined();

    await service.findBySlugPublic('anna');
    expect(sqlText(capturedWhere)).toContain('model_placement_slots');
  });
});
