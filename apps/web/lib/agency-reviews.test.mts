import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENCY_REVIEW_SIGNATURE, isConfirmedBookingReview, loadProfileReviewCatalog, stripAgencySuffix,
} from './agency-reviews.ts';

test('agency review never claims a confirmed booking, client confirmation remains', () => {
  assert.equal(isConfirmedBookingReview({ isVerified: true, isAgent: true }), false);
  assert.equal(isConfirmedBookingReview({ isVerified: true, isAgent: false }), true);
  assert.equal(isConfirmedBookingReview({ isVerified: false, isAgent: false }), false);
});

test('edit form strips only the enforced agency suffix without duplicating it on resave', () => {
  assert.equal(stripAgencySuffix(` Анна · ${AGENCY_REVIEW_SIGNATURE} · ${AGENCY_REVIEW_SIGNATURE} `), 'Анна');
  assert.equal(stripAgencySuffix('Анна'), 'Анна');
  assert.equal(stripAgencySuffix(undefined), '');
  assert.equal(stripAgencySuffix(` · ${AGENCY_REVIEW_SIGNATURE}`), '');
});

const publicCatalog = { averageRating: '4.00', totalReviews: 1, reviews: [{ id: 'approved', rating: 4, createdAt: '2026-11-01' }] };
const staffCatalog = { ...publicCatalog, reviews: [...publicCatalog.reviews, { id: 'pending', rating: 5, createdAt: '2026-11-01', isAgent: true, moderationStatus: 'pending' as const }], canManageAgencyReviews: true };

for (const role of ['admin', 'moderator', 'manager', 'employee']) {
  test(`${role} sees pending agency review after server confirms this profile scope`, async () => {
    const calls: string[] = [];
    const result = await loadProfileReviewCatalog('model-1', role, {
      getStaffModelReviews: async () => { calls.push('staff'); return staffCatalog; },
      getPublicModelReviews: async () => { calls.push('public'); return publicCatalog; },
    });
    assert.equal(result.canManageAgencyReviews, true);
    assert.equal(result.reviews[1].id, 'pending');
    assert.deepEqual(calls, ['staff']);
  });
}

test('foreign staff scope falls back to public approved reviews and hides management controls', async () => {
  const result = await loadProfileReviewCatalog('foreign-model', 'manager', {
    getStaffModelReviews: async () => null,
    getPublicModelReviews: async () => publicCatalog,
  });
  assert.equal(result.canManageAgencyReviews, false);
  assert.deepEqual(result.reviews.map(r => r.id), ['approved']);
});

for (const role of [null, 'client', 'model']) {
  test(`${role ?? 'guest'} never requests staff review data or enables management`, async () => {
    const result = await loadProfileReviewCatalog('model-1', role, {
      getStaffModelReviews: async () => { throw new Error('staff data must not be requested'); },
      getPublicModelReviews: async () => publicCatalog,
    });
    assert.equal(result.canManageAgencyReviews, false);
    assert.deepEqual(result.reviews.map(r => r.id), ['approved']);
  });
}
