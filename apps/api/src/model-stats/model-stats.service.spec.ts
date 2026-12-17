import { ModelStatsService } from './model-stats.service';
import { modelContactEvents, modelProfileViews, clientFavorites } from '@escort/db';

describe('ModelStatsService — клики по контактам', () => {
  function makeDb(options: {
    channelRows?: Array<{ channel: string; value: number | string }>;
    onInsert?: (row: { modelId: string; channel: string }) => void;
  } = {}) {
    const inserted: Array<{ modelId: string; channel: string }> = [];
    const db = {
      insert: (table: unknown) => ({
        values: (row: { modelId: string; channel: string }) => {
          if (table === modelContactEvents) {
            inserted.push(row);
            options.onInsert?.(row);
          }
          return {
            onConflictDoNothing: () => Promise.resolve(),
            then: (resolve: (v: unknown) => unknown) => Promise.resolve().then(resolve),
          };
        },
      }),
      select: () => {
        const chain: Record<string, unknown> = {};
        let table: unknown;
        chain.from = (t: unknown) => {
          table = t;
          return chain;
        };
        chain.where = () => chain;
        chain.groupBy = () => {
          if (table === modelContactEvents) return Promise.resolve(options.channelRows ?? []);
          return Promise.resolve([]);
        };
        chain.then = (resolve: (v: unknown[]) => unknown) => {
          if (table === modelProfileViews || table === modelContactEvents || table === clientFavorites) {
            return Promise.resolve([{ value: 0 }]).then(resolve);
          }
          return Promise.resolve([]).then(resolve);
        };
        return chain;
      },
    };
    return { service: new ModelStatsService(db), inserted };
  }

  it('записывает клики по всем четырём каналам и агрегирует их в byChannel', async () => {
    const { service, inserted } = makeDb({
      channelRows: [
        { channel: 'phone', value: 3 },
        { channel: 'telegram', value: '2' },
        { channel: 'whatsapp', value: 5 },
        { channel: 'max', value: 1 },
        // Старые события воронки учитываются в total, но не попадают в разбивку по каналам.
        { channel: 'click', value: 9 },
        { channel: 'platform', value: 4 },
      ],
    });

    for (const channel of ['phone', 'telegram', 'whatsapp', 'max'] as const) {
      await service.recordContactEvent('profile-1', channel);
    }
    expect(inserted).toHaveLength(4);
    expect(inserted.map((r) => r.channel)).toEqual(['phone', 'telegram', 'whatsapp', 'max']);

    const stats = await service.getStatsForModel('profile-1');
    expect(stats.contacts.byChannel).toEqual({ phone: 3, telegram: 2, whatsapp: 5, max: 1 });
  });

  it('не падает при ошибке записи аналитики (fire-and-forget)', async () => {
    const { service } = makeDb({
      onInsert: () => {
        throw new Error('db down');
      },
    });
    await expect(service.recordContactEvent('profile-1', 'whatsapp')).resolves.toBeUndefined();
  });
});
