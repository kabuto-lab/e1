import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ArticlesService, normalizeArticleBlocks, parseArticlePublishedAt } from './articles.service';

function makeDb(options: {
  rows?: unknown[];
  bySlug?: unknown[] | ((slug: string) => unknown[]);
  byId?: Record<string, unknown> | null;
  onInsert?: (values: Record<string, unknown>) => void;
  onUpdate?: (patch: Record<string, unknown>) => void;
  onDelete?: () => void;
}) {
  // Из условия drizzle (eq) достаём имя колонки и значение параметра: queryChunks = [Column, ' = ', Param].
  const extract = (cond: unknown): { name?: string; value?: unknown } => {
    const chunks = (cond as { queryChunks?: unknown[] })?.queryChunks ?? [];
    let name: string | undefined;
    for (const chunk of chunks) {
      const colName = (chunk as { name?: string })?.name;
      if (typeof colName === 'string') name = colName;
      const value = (chunk as { value?: unknown })?.value;
      if (name && value !== undefined) return { name, value };
    }
    return {};
  };
  const select = jest.fn(() => {
    const chain: any = {
      from: (table: any) => {
        const tableName = table?.[Symbol.for('drizzle:Name')] ?? '';
        chain.where = (...args: unknown[]) => {
          if (tableName === 'articles') {
            const { name, value } = extract(args[0]);
            if (name === 'slug') {
              chain._rows = typeof options.bySlug === 'function' ? options.bySlug(value as string) : (options.bySlug ?? []);
            }
            if (name === 'id') {
              chain._rows = options.byId ? [options.byId] : [];
            }
          }
          return chain;
        };
        chain.orderBy = () => chain;
        chain.limit = () => chain;
        chain.then = (resolve: (rows: unknown[]) => unknown) => Promise.resolve(chain._rows ?? options.rows ?? []).then(resolve);
        return chain;
      },
    };
    return chain;
  });
  const insert = jest.fn(() => ({
    values: (values: Record<string, unknown>) => {
      options.onInsert?.(values);
      return { returning: async () => [{ id: 'a1', ...values }] };
    },
  }));
  const update = jest.fn(() => ({
    set: (patch: Record<string, unknown>) => {
      options.onUpdate?.(patch);
      return { where: () => ({ returning: async () => [{ id: 'a1', ...patch }] }) };
    },
  }));
  const del = jest.fn(() => ({ where: async () => { options.onDelete?.(); } }));
  return { select, insert, update, delete: del };
}

describe('ArticlesService', () => {
  it('listPublished отдаёт карточки без полного текста', async () => {
    const rows = [{ id: 'a1', slug: 's1', title: 'Тест', subtitle: null, imageUrl: null, publishedAt: new Date() }];
    const service = new ArticlesService(makeDb({ rows }) as any);
    await expect(service.listPublished()).resolves.toEqual(rows);
  });

  it('findPublishedBySlug скрывает черновики и отдаёт null для отсутствующих', async () => {
    const service = new ArticlesService(makeDb({ bySlug: [{ slug: 's1', isPublished: false }] }) as any);
    await expect(service.findPublishedBySlug('s1')).resolves.toBeNull();

    const pub = new ArticlesService(makeDb({ bySlug: [{ slug: 's2', isPublished: true, content: 'x' }] }) as any);
    await expect(pub.findPublishedBySlug('s2')).resolves.toMatchObject({ slug: 's2' });
  });

  it('create публикует с датой и отклоняет дублирующий slug (409)', async () => {
    const holder: { values?: Record<string, unknown> } = {};
    const service = new ArticlesService(
      makeDb({ bySlug: [], onInsert: (v) => { holder.values = v; } }) as any,
    );
    const row = await service.create(
      { slug: 'novaya', title: 'Новая', content: 'Текст статьи достаточной длины', isPublished: true },
      'adm-1',
    );
    expect(holder.values).toMatchObject({ slug: 'novaya', isPublished: true, authorId: 'adm-1' });
    expect(holder.values?.publishedAt).toBeInstanceOf(Date);
    expect(row.slug).toBe('novaya');

    const dup = new ArticlesService(makeDb({ bySlug: [{ id: 'other' }] }) as any);
    await expect(
      dup.create({ slug: 'novaya', title: 'Дубль', content: 'Текст статьи достаточной длины' }, 'adm-1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('update сохраняет дату первой публикации и удаление отдаёт 404 для отсутствующей', async () => {
    const holder: { values?: Record<string, unknown> } = {};
    const db = makeDb({
      bySlug: [],
      byId: { id: 'a1', slug: 'old', isPublished: true, publishedAt: new Date('2026-12-01T00:00:00Z') },
      onUpdate: (p) => { holder.values = p; },
    });
    const service = new ArticlesService(db as any);
    await service.update('a1', { slug: 'old', title: 'Новый заголовок', content: 'Текст статьи достаточной длины', isPublished: true });
    expect(holder.values).toMatchObject({ title: 'Новый заголовок', isPublished: true });
    expect(holder.values?.publishedAt).toEqual(new Date('2026-12-01T00:00:00Z'));

    const missing = new ArticlesService(makeDb({ byId: null }) as any);
    await expect(
      missing.update('missing', { slug: 'x', title: 'Y', content: 'Текст статьи достаточной длины' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(missing.remove('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('create/update принимают явную дату показа статьи (YYYY-MM-DD = полдень по Москве)', async () => {
    const holder: { values?: Record<string, unknown> } = {};
    const created = new ArticlesService(
      makeDb({ bySlug: [], onInsert: (v) => { holder.values = v; } }) as any,
    );
    await created.create(
      { slug: 'd', title: 'Дата', content: 'Текст статьи достаточной длины', isPublished: true, publishedAt: '2026-11-07' },
      'adm-1',
    );
    expect(holder.values?.publishedAt).toEqual(new Date('2026-11-07T12:00:00+03:00'));

    const updated = new ArticlesService(
      makeDb({
        bySlug: [],
        byId: { id: 'a1', slug: 'd', isPublished: true, publishedAt: new Date('2026-11-07T09:00:00.000Z') },
        onUpdate: (p) => { holder.values = p; },
      }) as any,
    );
    await updated.update('a1', {
      slug: 'd', title: 'Дата', content: 'Текст статьи достаточной длины', isPublished: true, publishedAt: '2026-12-24T00:00:00Z',
    });
    expect(holder.values?.publishedAt).toEqual(new Date('2026-12-24T00:00:00Z'));
    // Без явной даты — существующая сохраняется
    await updated.update('a1', { slug: 'd', title: 'Дата', content: 'Текст статьи достаточной длины', isPublished: true });
    expect(holder.values?.publishedAt).toEqual(new Date('2026-11-07T09:00:00.000Z'));
    // Снятие публикации очищает дату
    await updated.update('a1', { slug: 'd', title: 'Дата', content: 'Текст статьи достаточной длины', isPublished: false });
    expect(holder.values?.publishedAt).toBeNull();
  });

  it('parseArticlePublishedAt отбрасывает мусор и валидирует диапазон', () => {
    expect(parseArticlePublishedAt(undefined)).toBeNull();
    expect(parseArticlePublishedAt('')).toBeNull();
    expect(parseArticlePublishedAt('2026-01-02')).toEqual(new Date('2026-01-02T12:00:00+03:00'));
    expect(parseArticlePublishedAt('2026-01-02T10:30:00Z')).toEqual(new Date('2026-01-02T10:30:00Z'));
    expect(() => parseArticlePublishedAt('не-дата')).toThrow(BadRequestException);
    expect(() => parseArticlePublishedAt('1850-01-01')).toThrow(BadRequestException);
  });

  it('create/update сохраняют нормализованные blocks', async () => {
    const holder: { values?: Record<string, unknown> } = {};
    const service = new ArticlesService(
      makeDb({ bySlug: [], onInsert: (v) => { holder.values = v; } }) as any,
    );
    await service.create(
      {
        slug: 'blocks',
        title: 'Блоки',
        content: 'Фолбэк-текст достаточной длины',
        blocks: [
          { type: 'heading', text: 'Раздел' },
          { type: 'paragraph', text: 'Абзац текста' },
          { type: 'quote', text: 'Цитата' },
          { type: 'image', imageUrl: '/media/x.webp', alt: ' Фото ', caption: 'Автор' },
          { type: 'image', imageUrl: '' },
          { type: 'unknown' },
          'мусор',
        ],
      },
      'adm-1',
    );
    expect(holder.values?.blocks).toEqual([
      { type: 'heading', text: 'Раздел' },
      { type: 'paragraph', text: 'Абзац текста' },
      { type: 'quote', text: 'Цитата' },
      { type: 'image', imageUrl: '/media/x.webp', alt: 'Фото', caption: 'Автор' },
    ]);
  });
});

describe('normalizeArticleBlocks', () => {
  it('отбрасывает мусор и пустые блоки', () => {
    expect(
      normalizeArticleBlocks([
        { type: 'paragraph', text: '  Текст  ' },
        { type: 'paragraph', text: '   ' },
        { type: 'image', imageUrl: '  /media/a.webp  ' },
        { type: 'image' },
        { type: 'hack', script: 'x' },
        null,
      ]),
    ).toEqual([
      { type: 'paragraph', text: 'Текст' },
      { type: 'image', imageUrl: '/media/a.webp' },
    ]);
  });

  it('пустой или невалидный вход даёт null (рендер из content)', () => {
    expect(normalizeArticleBlocks([])).toBeNull();
    expect(normalizeArticleBlocks([{ type: 'paragraph', text: '' }])).toBeNull();
    expect(normalizeArticleBlocks('не массив')).toBeNull();
    expect(normalizeArticleBlocks(undefined)).toBeNull();
  });
});
