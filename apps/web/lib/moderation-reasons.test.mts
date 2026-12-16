import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVerificationChecklist,
  isVerificationMedia,
  latestVerificationPhoto,
  latestVerificationVideo,
  relativeTimeRu,
  VERIFICATION_REJECT_REASONS,
  type ModerationMediaItem,
} from './moderation-reasons.ts';

const media = (over: Partial<ModerationMediaItem>): ModerationMediaItem => ({
  id: over.id ?? 'm1',
  modelId: 'p1',
  cdnUrl: 'https://cdn.example/m1.jpg',
  fileType: 'photo',
  createdAt: '2026-12-16T12:00:00Z',
  ...over,
});

test('isVerificationMedia отличает верификационные материалы от портфолио', () => {
  assert.equal(isVerificationMedia({ albumCategory: 'verified' }), true);
  assert.equal(isVerificationMedia({ albumCategory: 'verification_video' }), true);
  assert.equal(isVerificationMedia({ albumCategory: null }), false);
});

test('buildVerificationChecklist собирает комплект анкеты и считает портфолио', () => {
  const list = [
    media({ id: 'v1', albumCategory: 'verified' }),
    media({ id: 'v2', albumCategory: 'verification_video', fileType: 'video', cdnUrl: 'https://cdn.example/v.mp4', metadata: { gesture: 'Покажите 3 пальца' } }),
    media({ id: 'p1', albumCategory: null }),
    media({ id: 'other', modelId: 'p2', albumCategory: 'verified' }),
  ];
  const c = buildVerificationChecklist('p1', list);
  assert.deepEqual(c, { hasPhoto: true, hasVideo: true, portfolioCount: 1, ready: true });
  assert.equal(latestVerificationPhoto(list)?.id, 'v1');
  assert.equal(latestVerificationVideo(list)?.metadata?.gesture, 'Покажите 3 пальца');
});

test('buildVerificationChecklist не считает готовым неполный комплект или файл без cdnUrl', () => {
  assert.equal(buildVerificationChecklist('p1', [media({ albumCategory: 'verified' })]).ready, false);
  assert.equal(
    buildVerificationChecklist('p1', [
      media({ albumCategory: 'verified', cdnUrl: null }),
      media({ id: 'v2', albumCategory: 'verification_video', fileType: 'video' }),
    ]).ready,
    false,
  );
});

test('relativeTimeRu форматирует минуты, часы и дни', () => {
  const now = new Date('2026-12-16T12:00:00Z').getTime();
  assert.equal(relativeTimeRu('2026-12-16T11:59:40Z', now), 'только что');
  assert.equal(relativeTimeRu('2026-12-16T11:48:00Z', now), '12 мин назад');
  assert.equal(relativeTimeRu('2026-12-16T09:00:00Z', now), '3 ч назад');
  assert.equal(relativeTimeRu('2026-12-14T12:00:00Z', now), '2 дн назад');
});

test('VERIFICATION_REJECT_REASONS содержит непустые причины', () => {
  assert.ok(VERIFICATION_REJECT_REASONS.length >= 4);
  assert.ok(VERIFICATION_REJECT_REASONS.every((r) => r.trim().length > 0));
});
