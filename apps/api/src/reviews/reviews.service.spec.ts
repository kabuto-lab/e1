import { NotFoundException } from '@nestjs/common';
import { ReviewsService } from './reviews.service';

function makeDb(options: { model?: { id: string } | null; approved?: unknown[]; onInsert?: (values: Record<string, unknown>) => void }) {
  const select = jest.fn(() => {
    const chain: any = {
      from: (table: any) => {
        const tableName = table?.[Symbol.for('drizzle:Name')] ?? '';
        chain.where = () => chain;
        chain.orderBy = () => chain;
        chain.limit = () => (tableName === 'model_profiles' ? Promise.resolve(options.model ? [options.model] : []) : chain);
        chain.then = (resolve: (rows: unknown[]) => unknown) => {
          if (tableName === 'model_reviews') return Promise.resolve(options.approved ?? []).then(resolve);
          return Promise.resolve([]).then(resolve);
        };
        return chain;
      },
    };
    return chain;
  });
  const insert = jest.fn(() => ({
    values: (values: Record<string, unknown>) => {
      options.onInsert?.(values);
      return {
        returning: async () => [{ id: 'rev-1', status: values.status }],
      };
    },
  }));
  return { select, insert };
}

describe('ReviewsService', () => {
  it('listApprovedForModel возвращает только одобренные отзывы существующей анкеты', async () => {
    const approved = [{ id: 'r1', authorName: 'Свят', text: 'Отличный массаж', createdAt: new Date() }];
    const service = new ReviewsService(makeDb({ model: { id: 'm1' }, approved }) as any);
    await expect(service.listApprovedForModel('m1')).resolves.toEqual(approved);
  });

  it('listApprovedForModel отдаёт пустой список для неопубликованной/несуществующей анкеты', async () => {
    const service = new ReviewsService(makeDb({ model: null }) as any);
    await expect(service.listApprovedForModel('missing')).resolves.toEqual([]);
  });

  it('createReview подставляет «Аноним» при пустом имени и обрезает пробелы', async () => {
    let inserted: Record<string, unknown> | null = null;
    const service = new ReviewsService(
      makeDb({ model: { id: 'm1' }, onInsert: (v) => { inserted = v; } }) as any,
    );
    const result = await service.createReview({ modelId: 'm1', authorName: '   ', rating: 5, text: '  Хороший отзыв про массаж  ' });
    expect(result).toEqual({ id: 'rev-1', status: 'pending' });
    expect(inserted).toEqual({
      modelId: 'm1',
      authorName: 'Аноним',
      text: 'Хороший отзыв про массаж',
      rating: 5,
      status: 'pending',
    });
  });

  it('createReview сохраняет имя автора и отклоняет несуществующую анкету (404)', async () => {
    let inserted: Record<string, unknown> | null = null;
    const ok = new ReviewsService(makeDb({ model: { id: 'm1' }, onInsert: (v) => { inserted = v; } }) as any);
    await ok.createReview({ modelId: 'm1', authorName: ' Гость ', rating: 4, text: 'Девушка соответствует фото' });
    expect(inserted).toMatchObject({ authorName: 'Гость', status: 'pending' });

    const missing = new ReviewsService(makeDb({ model: null }) as any);
    await expect(missing.createReview({ modelId: 'missing', rating: 3, text: 'Девушка соответствует фото' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('createReview отклоняет рейтинг вне диапазона 1–5 (400)', async () => {
    const service = new ReviewsService(makeDb({ model: { id: 'm1' } }) as any);
    const { BadRequestException } = await import('@nestjs/common');
    await expect(service.createReview({ modelId: 'm1', rating: 0, text: 'Достаточно длинный текст отзыва' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createReview({ modelId: 'm1', rating: 6, text: 'Достаточно длинный текст отзыва' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createReview({ modelId: 'm1', rating: 4.5, text: 'Достаточно длинный текст отзыва' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
