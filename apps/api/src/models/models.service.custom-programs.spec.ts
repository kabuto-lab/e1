import { randomUUID } from 'crypto';
import { ModelsService } from './models.service';
import type { ModelProgram } from '@escort/db';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';

const MODEL_A = '11111111-1111-4111-8111-111111111111';
const MODEL_B = '22222222-2222-4222-8222-222222222222';
const TRAVEL_ID = '60105670-7d33-4040-a3a0-7c617b5c5a80';
const WARM_ID = '46a3b1a3-27fe-49d2-b6a2-c263e47ad0ed';

function makeProgram(overrides: Partial<ModelProgram>): ModelProgram {
  return {
    id: randomUUID(),
    slug: 'p',
    kind: 'program',
    category: 'hourly',
    ownerModelId: null,
    sourceProgramId: null,
    name: 'Program',
    russianName: null,
    description: null,
    price: null,
    priceFrom: false,
    priceLabel: null,
    durationMinutes: null,
    mastersCount: null,
    sections: null,
    sortOrder: 0,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeInMemoryDb() {
  const templates = [
    makeProgram({ id: TRAVEL_ID, slug: 'travel', kind: 'addon', category: 'travel', name: 'Выезд', priceLabel: 'от 2 часов или от 20 000 ₽', sortOrder: 90 }),
    makeProgram({ id: WARM_ID, slug: 'warm-entry', kind: 'program', category: 'hourly', name: 'Warm Entry', price: '10000.00', durationMinutes: 60, sortOrder: 10 }),
  ];
  const own: ModelProgram[] = [];
  const links: Array<{ modelId: string; programId: string }> = [];

  const matchEq = (row: any, cond: any): boolean => {
    // Достаточно для and(eq(col, val), ...) в тестируемых методах
    const chunks: any[] = [];
    const walk = (c: any) => {
      if (!c) return;
      if (Array.isArray(c)) c.forEach(walk);
      else if (c.queryChunks) c.queryChunks.forEach(walk);
      else chunks.push(c);
    };
    walk(cond);
    const values = chunks.filter((c) => c && typeof c === 'object' && 'value' in c && 'encoder' in c).map((c) => c.value);
    const strs = values.filter((v) => typeof v === 'string');
    if (strs.length > 0) {
      return strs.includes(row.id) || strs.includes(row.ownerModelId) || strs.includes(row.modelId) || strs.includes(row.programId);
    }
    return true;
  };

  const db: any = {
    select: (fields?: any) => ({
      from: (table: any) => {
        const name = table?.[Symbol.for('drizzle:Name')];
        const chain: any = {
          innerJoin: () => chain,
          where: (cond: any) => {
            let rows: any[] = [];
            if (name === 'model_profiles') rows = [{ id: MODEL_A }, { id: MODEL_B }].filter((r) => matchEq(r, cond));
            if (name === 'model_programs') rows = [...templates, ...own].filter((r) => matchEq(r, cond));
            if (name === 'model_profile_programs') rows = links.filter((r) => matchEq(r, cond));
            if (fields?.programId) rows = rows.map((r) => ({ programId: r.programId }));
            if (fields?.program) rows = rows.map((r) => ({ program: r }));
            const p: any = Promise.resolve(rows);
            p.orderBy = () => Promise.resolve(rows);
            p.limit = () => Promise.resolve(rows.slice(0, 1));
            return p;
          },
        };
        return chain;
      },
    }),
    insert: (table: any) => ({
      values: (vals: any) => {
        const name = table?.[Symbol.for('drizzle:Name')];
        const list = Array.isArray(vals) ? vals : [vals];
        if (name === 'model_programs') {
          const rows = list.map((v) => makeProgram(v));
          own.push(...rows);
          return { returning: () => Promise.resolve(rows) };
        }
        if (name === 'model_profile_programs') {
          links.push(...list);
          return Promise.resolve();
        }
        return Promise.resolve();
      },
    }),
    update: (table: any) => ({
      set: (patch: any) => ({
        where: (cond: any) => {
          const name = table?.[Symbol.for('drizzle:Name')];
          if (name === 'model_programs') {
            const updated = own.filter((r) => matchEq(r, cond)).map((r) => Object.assign(r, patch));
            return { returning: () => Promise.resolve(updated.map((r) => ({ id: r.id }))) };
          }
          if (name === 'model_profiles') {
            return { returning: () => Promise.resolve([{ id: MODEL_A }]) };
          }
          return { returning: () => Promise.resolve([]) };
        },
      }),
    }),
    delete: (table: any) => ({
      where: (cond: any) => {
        const name = table?.[Symbol.for('drizzle:Name')];
        if (name === 'model_programs') {
          for (let i = own.length - 1; i >= 0; i--) if (matchEq(own[i], cond)) own.splice(i, 1);
        }
        if (name === 'model_profile_programs') {
          for (let i = links.length - 1; i >= 0; i--) if (matchEq(links[i], cond)) links.splice(i, 1);
        }
        return Promise.resolve();
      },
    }),
    transaction: (fn: (tx: unknown) => unknown) => fn(db),
    _state: { templates, own, links },
  };
  return db;
}

describe('ModelsService — собственные программы модели', () => {
  it('модель создаёт свою программу (название, описание, длительность, цена) и допуслугу (название, описание, цена)', async () => {
    const db = makeInMemoryDb();
    const service = new ModelsService(db, {} as any, {} as any);

    const state = await service.syncModelPrograms(MODEL_A, {
      selectedIds: [],
      upserts: [
        { clientKey: 'p1', kind: 'program', name: 'Авторская программа', description: 'Описание программы', durationMinutes: 90, price: '12000', selected: true },
        { clientKey: 'a1', kind: 'addon', name: 'Моя допуслуга', description: 'Доп описание', price: '2500', selected: true },
      ],
    });

    expect(state.own).toHaveLength(2);
    expect(state.own[0]).toMatchObject({ ownerModelId: MODEL_A, name: 'Авторская программа', price: '12000.00', durationMinutes: 90 });
    expect(state.own[1]).toMatchObject({ ownerModelId: MODEL_A, kind: 'addon', category: 'additional', price: '2500.00' });
    expect(state.selectedProgramIds).toHaveLength(2);

    // Публичный справочник шаблонов не загрязняется личными программами
    expect(db._state.templates).toHaveLength(2);
  });

  it('выезд (well-known) можно настроить и включить, но нельзя удалить', async () => {
    const db = makeInMemoryDb();
    const service = new ModelsService(db, {} as any, {} as any);

    const state = await service.syncModelPrograms(MODEL_A, {
      selectedIds: [],
      upserts: [
        { clientKey: 't1', sourceProgramId: TRAVEL_ID, kind: 'addon', name: 'Выезд', description: 'По городу', price: '8000', selected: true },
      ],
    });

    expect(state.own).toHaveLength(1);
    expect(state.own[0]).toMatchObject({ sourceProgramId: TRAVEL_ID, category: 'travel', price: '8000.00' });
    const travelId = state.own[0].id;

    await expect(service.syncModelPrograms(MODEL_A, {
      selectedIds: [travelId],
      deleteIds: [travelId],
    })).rejects.toMatchObject({ status: 400 });
    expect(db._state.own).toHaveLength(1);

    // Повторное сохранение той же настройки выезда обновляет запись, а не плодит дубли
    await service.syncModelPrograms(MODEL_A, {
      selectedIds: [],
      upserts: [{ clientKey: 't1', sourceProgramId: TRAVEL_ID, kind: 'addon', name: 'Выезд', price: '9000', selected: true }],
    });
    expect(db._state.own).toHaveLength(1);
    expect(db._state.own[0].price).toBe('9000.00');
  });

  it('нельзя изменить или удалить чужую программу другой модели', async () => {
    const db = makeInMemoryDb();
    const service = new ModelsService(db, {} as any, {} as any);

    const stateA = await service.syncModelPrograms(MODEL_A, {
      upserts: [{ clientKey: 'p1', kind: 'program', name: 'Программа А', price: '5000', selected: true }],
    });
    const foreignId = stateA.own[0].id;

    await expect(service.syncModelPrograms(MODEL_B, {
      upserts: [{ clientKey: 'hack', id: foreignId, kind: 'program', name: 'Взлом', selected: true }],
    })).rejects.toMatchObject({ status: 400 });

    await expect(service.syncModelPrograms(MODEL_B, {
      selectedIds: [],
      deleteIds: [foreignId],
    })).rejects.toMatchObject({ status: 400 });

    expect(db._state.own[0].name).toBe('Программа А');
  });

  it('при сохранении анкеты админом шаблоны копируются модели, а её настройки и свои программы не затираются', async () => {
    const db = makeInMemoryDb();
    const service = new ModelsService(db, {} as any, {} as any);

    // 1. Админ выбрал шаблоны Warm Entry и Выезд → создаются копии у модели
    await service.updateProfileWithPrograms(MODEL_A, { displayName: 'Анна' }, [WARM_ID, TRAVEL_ID]);
    expect(db._state.own).toHaveLength(2);
    const warmCopy = db._state.own.find((r) => r.sourceProgramId === WARM_ID)!;
    expect(warmCopy).toMatchObject({ ownerModelId: MODEL_A, name: 'Warm Entry', price: '10000.00' });
    expect(db._state.links.map((l) => l.programId).sort()).toEqual(db._state.own.map((r) => r.id).sort());

    // 2. Модель настроила копию Warm Entry под себя и добавила свою программу
    await service.syncModelPrograms(MODEL_A, {
      selectedIds: [TRAVEL_ID],
      upserts: [
        { clientKey: 'w', id: warmCopy.id, kind: 'program', name: 'Моя тёплая встреча', price: '7000', durationMinutes: 60, selected: true },
        { clientKey: 'c', kind: 'addon', name: 'Личная допуслуга', price: '1500', selected: true },
      ],
    });

    // 3. Админ повторно сохранил анкету с теми же шаблонами — правки модели и её личная программа не потеряны
    await service.updateProfileWithPrograms(MODEL_A, { displayName: 'Анна' }, [WARM_ID, TRAVEL_ID]);
    const warmAfter = db._state.own.find((r) => r.id === warmCopy.id)!;
    expect(warmAfter).toMatchObject({ name: 'Моя тёплая встреча', price: '7000.00' });
    expect(db._state.own.some((r) => r.name === 'Личная допуслуга')).toBe(true);
    expect(db._state.own).toHaveLength(3);
  });
});
