import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { employeeProfiles, modelProfiles, reviews } from '@escort/db';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  ReviewsService,
  buildAgencyAuthorName,
  AGENCY_REVIEW_SIGNATURE,
  parseReviewDate,
} from './reviews.service';

type Fixture = {
  model?: { managerId: string | null } | null;
  employee?: { managerId: string; canEditModels: boolean } | null;
  review?: Record<string, unknown> | null;
  publicRows?: Array<Record<string, unknown>>;
};

/** Мок drizzle-цепочек, которые использует ReviewsService в тестируемых методах. */
function setup(fx: Fixture) {
  const inserted: any[] = [];
  const updated: any[] = [];
  const catalogPredicates: any[] = [];

  const rowsFor = (table: unknown) => {
    if (table === modelProfiles) return fx.model === null ? [] : [fx.model ?? { managerId: 'manager-1' }];
    if (table === employeeProfiles) return fx.employee ? [fx.employee] : [];
    if (table === reviews) return fx.review ? [fx.review] : [];
    return [];
  };

  const db = {
    select: jest.fn().mockImplementation(() => ({
      from: jest.fn().mockImplementation((table: unknown) => ({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockImplementation(async () => rowsFor(table)),
        }),
        // listPublicCatalogReviews: from(reviews).innerJoin(users).where().orderBy().limit()
        innerJoin: jest.fn().mockReturnValue({
          where: jest.fn().mockImplementation((predicate) => {
            catalogPredicates.push(predicate);
            return { orderBy: jest.fn().mockReturnValue({
              limit: jest.fn().mockImplementation(async () => fx.publicRows ?? []),
            }) };
          }),
        }),
      })),
    })),
    insert: jest.fn().mockReturnValue({
      values: jest.fn().mockImplementation((v: any) => ({
        returning: async () => {
          inserted.push(v);
          return [{ id: 'review-new', ...v }];
        },
      })),
    }),
    update: jest.fn().mockReturnValue({
      set: jest.fn().mockImplementation((v: any) => ({
        where: jest.fn().mockReturnValue({
          returning: async () => {
            updated.push(v);
            return [{ ...(fx.review ?? {}), ...v }];
          },
        }),
      })),
    }),
  };

  const service = new ReviewsService(db);
  return { service, inserted, updated, catalogPredicates };
}

const base = {
  modelId: 'model-1',
  authorName: 'Анна',
  rating: 5,
  comment: '  Отличная  ',
  characteristics: ['polite'],
  reviewDate: '2026-11-01',
};

describe('buildAgencyAuthorName', () => {
  it('appends suffix to trimmed name', () => {
    expect(buildAgencyAuthorName(' Анна ')).toBe(`Анна · ${AGENCY_REVIEW_SIGNATURE}`);
  });
  it('does not duplicate suffix typed by the user', () => {
    expect(buildAgencyAuthorName(`Анна · ${AGENCY_REVIEW_SIGNATURE} · ${AGENCY_REVIEW_SIGNATURE}`))
      .toBe(`Анна · ${AGENCY_REVIEW_SIGNATURE}`);
  });
  it('rejects blank name and name that is only the suffix', () => {
    expect(() => buildAgencyAuthorName('   ')).toThrow(BadRequestException);
    expect(() => buildAgencyAuthorName(AGENCY_REVIEW_SIGNATURE)).toThrow(BadRequestException);
    expect(() => buildAgencyAuthorName(` · ${AGENCY_REVIEW_SIGNATURE}`)).toThrow(BadRequestException);
  });
  it('rejects names longer than 60 chars', () => {
    expect(() => buildAgencyAuthorName('a'.repeat(61))).toThrow(BadRequestException);
  });
});

describe('parseReviewDate', () => {
  const now = new Date('2026-11-30T22:30:00Z'); // в Москве уже 1 декабря

  it('accepts past dates and today', () => {
    expect(parseReviewDate('2026-11-01', now).toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(() => parseReviewDate('2026-11-30', now)).not.toThrow();
  });
  it('accepts the Moscow "today" while UTC is still yesterday', () => {
    expect(() => parseReviewDate('2026-12-01', now)).not.toThrow();
  });
  it('rejects dates after the latest "today" on Earth', () => {
    expect(() => parseReviewDate('2026-12-03', now)).toThrow(BadRequestException);
  });
  it('rejects invalid input', () => {
    expect(() => parseReviewDate('not-a-date', now)).toThrow(BadRequestException);
    expect(() => parseReviewDate('', now)).toThrow(BadRequestException);
  });
});

describe('ReviewsService.createStaffReview', () => {
  it('admin: published immediately, agency flags, date from picker', async () => {
    const { service, inserted } = setup({});
    await service.createStaffReview({ ...base, authorUserId: 'admin-1', authorRole: 'admin' });
    expect(inserted[0]).toMatchObject({
      clientId: 'admin-1',
      modelId: 'model-1',
      bookingId: null,
      isAgent: true,
      isVerified: true,
      isPublic: true,
      authorName: `Анна · ${AGENCY_REVIEW_SIGNATURE}`,
      comment: 'Отличная',
      characteristics: ['polite'],
      moderationStatus: 'approved',
      createdAt: new Date('2026-11-01'),
    });
  });

  it('moderator: published immediately for any model', async () => {
    const { service, inserted } = setup({ model: { managerId: 'someone-else' } });
    await service.createStaffReview({ ...base, authorUserId: 'mod-1', authorRole: 'moderator' });
    expect(inserted[0].moderationStatus).toBe('approved');
  });

  it('manager: pending on own model, 403 on foreign model', async () => {
    const own = setup({ model: { managerId: 'manager-1' } });
    await own.service.createStaffReview({ ...base, authorUserId: 'manager-1', authorRole: 'manager' });
    expect(own.inserted[0].moderationStatus).toBe('pending');

    const foreign = setup({ model: { managerId: 'manager-2' } });
    await expect(
      foreign.service.createStaffReview({ ...base, authorUserId: 'manager-1', authorRole: 'manager' }),
    ).rejects.toThrow(ForbiddenException);
    expect(foreign.inserted).toHaveLength(0);
  });

  it('employee with canEditModels of the model manager: pending', async () => {
    const { service, inserted } = setup({
      model: { managerId: 'manager-1' },
      employee: { managerId: 'manager-1', canEditModels: true },
    });
    await service.createStaffReview({ ...base, authorUserId: 'emp-1', authorRole: 'employee' });
    expect(inserted[0].moderationStatus).toBe('pending');
  });

  it('employee without canEditModels or of another manager: 403', async () => {
    const noRight = setup({ employee: { managerId: 'manager-1', canEditModels: false } });
    await expect(
      noRight.service.createStaffReview({ ...base, authorUserId: 'emp-1', authorRole: 'employee' }),
    ).rejects.toThrow(ForbiddenException);

    const otherTeam = setup({ employee: { managerId: 'manager-2', canEditModels: true } });
    await expect(
      otherTeam.service.createStaffReview({ ...base, authorUserId: 'emp-1', authorRole: 'employee' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('empty characteristics stored as null; unknown model → 404; future date → 400', async () => {
    const ok = setup({});
    await ok.service.createStaffReview({ ...base, characteristics: [], authorUserId: 'admin-1', authorRole: 'admin' });
    expect(ok.inserted[0].characteristics).toBeNull();

    const noModel = setup({ model: null });
    await expect(
      noModel.service.createStaffReview({ ...base, authorUserId: 'admin-1', authorRole: 'admin' }),
    ).rejects.toThrow(NotFoundException);

    const future = setup({});
    await expect(
      future.service.createStaffReview({ ...base, reviewDate: '2999-01-01', authorUserId: 'admin-1', authorRole: 'admin' }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('ReviewsService.updateStaffReview', () => {
  const agencyReview = {
    id: 'review-1',
    modelId: 'model-1',
    isAgent: true,
    authorName: 'Анна',
    moderationStatus: 'approved',
  };

  it('404 when review is missing', async () => {
    const { service } = setup({ review: null });
    await expect(
      service.updateStaffReview('x', { editorUserId: 'admin-1', editorRole: 'admin', rating: 4 }),
    ).rejects.toThrow(NotFoundException);
  });

  it('403 on a client review, nothing updated', async () => {
    const { service, updated } = setup({ review: { ...agencyReview, isAgent: false } });
    await expect(
      service.updateStaffReview('review-1', { editorUserId: 'admin-1', editorRole: 'admin', comment: 'x' }),
    ).rejects.toThrow(ForbiddenException);
    expect(updated).toHaveLength(0);
  });

  it('rebuilds suffix once when name changes; keeps name when not provided', async () => {
    const renamed = setup({ review: agencyReview });
    await renamed.service.updateStaffReview('review-1', {
      editorUserId: 'admin-1',
      editorRole: 'admin',
      authorName: 'Мария',
    });
    expect(renamed.updated[0].authorName).toBe(`Мария · ${AGENCY_REVIEW_SIGNATURE}`);

    const untouched = setup({ review: agencyReview });
    await untouched.service.updateStaffReview('review-1', { editorUserId: 'admin-1', editorRole: 'admin', rating: 4 });
    expect(untouched.updated[0].authorName).toBe(`Анна · ${AGENCY_REVIEW_SIGNATURE}`);
    expect(untouched.updated[0].rating).toBe(4);
    expect(untouched.updated[0].updatedAt).toBeInstanceOf(Date);
  });

  it('moderation status follows the editor role', async () => {
    const byManager = setup({ review: agencyReview, model: { managerId: 'manager-1' } });
    await byManager.service.updateStaffReview('review-1', {
      editorUserId: 'manager-1',
      editorRole: 'manager',
      comment: 'новый текст',
    });
    expect(byManager.updated[0].moderationStatus).toBe('pending');

    const byAdmin = setup({ review: { ...agencyReview, moderationStatus: 'pending' } });
    await byAdmin.service.updateStaffReview('review-1', { editorUserId: 'admin-1', editorRole: 'admin', comment: 'ok' });
    expect(byAdmin.updated[0].moderationStatus).toBe('approved');
  });

  it('employee without canEditModels: 403; future date: 400', async () => {
    const noRight = setup({ review: agencyReview, employee: { managerId: 'manager-1', canEditModels: false } });
    await expect(
      noRight.service.updateStaffReview('review-1', { editorUserId: 'emp-1', editorRole: 'employee', rating: 3 }),
    ).rejects.toThrow(ForbiddenException);

    const future = setup({ review: agencyReview });
    await expect(
      future.service.updateStaffReview('review-1', { editorUserId: 'admin-1', editorRole: 'admin', reviewDate: '2999-01-01' }),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('ReviewsService.listPublicCatalogReviews', () => {
  it('agency review shows full author name; client review stays masked', async () => {
    const { service } = setup({
      publicRows: [
        {
          id: 'a',
          rating: 5,
          comment: 'ok',
          isPublic: true,
          isVerified: true,
          isAgent: true,
          authorName: `Анна · ${AGENCY_REVIEW_SIGNATURE}`,
          characteristics: null,
          createdAt: new Date('2026-11-01'),
          clientFullName: 'Пётр Иванов',
        },
        {
          id: 'c',
          rating: 4,
          comment: 'норм',
          isPublic: true,
          isVerified: true,
          isAgent: false,
          authorName: null,
          characteristics: null,
          createdAt: new Date('2026-11-02'),
          clientFullName: 'Пётр Иванов',
        },
      ],
    });
    jest.spyOn(service, 'getApprovedSummary').mockResolvedValue({ averageRating: '4.50', totalReviews: 2 });

    const res = await service.listPublicCatalogReviews('model-1', 20);
    expect(res.reviews[0]).toMatchObject({ clientLabel: `Анна · ${AGENCY_REVIEW_SIGNATURE}`, isAgent: true });
    expect(res.reviews[1]).toMatchObject({ clientLabel: 'Пётр И.', isAgent: false });
  });
});

describe('ReviewsService.listStaffCatalogReviews', () => {
  const pendingAgency = {
    id: 'agency', rating: 5, comment: 'от агентства', isPublic: true,
    isVerified: true, isAgent: true, authorName: `Анна · ${AGENCY_REVIEW_SIGNATURE}`,
    characteristics: [], createdAt: new Date('2026-11-01'), moderationStatus: 'pending',
  };

  it.each(['admin', 'moderator', 'manager', 'employee'])('permits %s only through the write scope and returns pending agency reviews', async (role) => {
    const fixture = setup({
      model: { managerId: 'manager-1' },
      employee: { managerId: 'manager-1', canEditModels: true },
      publicRows: [pendingAgency],
    });
    jest.spyOn(fixture.service, 'getApprovedSummary').mockResolvedValue({ averageRating: '0.00', totalReviews: 0 });
    const result = await fixture.service.listStaffCatalogReviews('model-1', 50, role === 'manager' ? 'manager-1' : 'staff-1', role);
    expect(result).toMatchObject({ canManageAgencyReviews: true, totalReviews: 0, reviews: [{ id: 'agency', moderationStatus: 'pending', isAgent: true }] });
    const predicate = new PgDialect().sqlToQuery(fixture.catalogPredicates[0]);
    expect(predicate.params).toEqual(['model-1', 'approved', true]);
    expect(predicate.sql).toMatch(/"reviews"\."model_id" = .* and \(.*"moderation_status" = .* or .*"is_agent" = /);
  });

  it.each([
    ['manager', 'foreign', { managerId: 'manager-1' }, null],
    ['employee', 'employee-1', { managerId: 'manager-1' }, { managerId: 'manager-2', canEditModels: true }],
    ['employee', 'employee-1', { managerId: 'manager-1' }, { managerId: 'manager-1', canEditModels: false }],
    ['client', 'client-1', { managerId: 'manager-1' }, null],
    ['model', 'model-user-1', { managerId: 'manager-1' }, null],
  ])('denies %s outside allowed management scope before loading any review rows', async (role, userId, model, employee) => {
    const fixture = setup({ model: model as Fixture['model'], employee: employee as Fixture['employee'], publicRows: [pendingAgency] });
    const summary = jest.spyOn(fixture.service, 'getApprovedSummary');
    await expect(fixture.service.listStaffCatalogReviews('model-1', 50, userId as string, role as string)).rejects.toThrow(ForbiddenException);
    expect(fixture.catalogPredicates).toHaveLength(0);
    expect(summary).not.toHaveBeenCalled();
  });

  it('keeps client private text and identifiers out of the staff catalog projection', async () => {
    const fixture = setup({ publicRows: [{
      id: 'client-review', rating: 4, comment: 'private client text', isPublic: false,
      isVerified: true, isAgent: false, authorName: null, clientFullName: 'Пётр Иванов',
      clientId: 'secret-client-id', bookingId: 'secret-booking-id', complaintComment: 'private complaint',
      createdAt: new Date('2026-11-01'), moderationStatus: 'approved',
    }] });
    jest.spyOn(fixture.service, 'getApprovedSummary').mockResolvedValue({ averageRating: '4.00', totalReviews: 1 });
    const result = await fixture.service.listStaffCatalogReviews('model-1', 50, 'admin-1', 'admin');
    expect(result.reviews[0]).toMatchObject({ comment: null, clientLabel: 'Пётр И.', isAgent: false });
    for (const field of ['clientId', 'bookingId', 'complaintComment', 'clientFullName']) {
      expect(result.reviews[0]).not.toHaveProperty(field);
    }
  });

  it('preserves public approved-only filtering independently from staff pending access', async () => {
    const fixture = setup({ publicRows: [] });
    jest.spyOn(fixture.service, 'getApprovedSummary').mockResolvedValue({ averageRating: '0.00', totalReviews: 0 });
    const result = await fixture.service.listPublicCatalogReviews('model-1', 50);
    const predicate = new PgDialect().sqlToQuery(fixture.catalogPredicates[0]);
    expect(predicate.params).toEqual(['model-1', 'approved']);
    expect(predicate.sql).not.toContain(' or ');
    expect(result.canManageAgencyReviews).toBeUndefined();
  });
});
