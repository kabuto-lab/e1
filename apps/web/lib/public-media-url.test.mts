import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicMediaUrl } from './public-media-url.ts';

test('publicMediaUrl — loopback MinIO URL превращается в same-origin /media/*', () => {
  assert.equal(
    publicMediaUrl('http://127.0.0.1:19004/escort-media/uploads/placeholders/alina-1.webp'),
    '/media/uploads/placeholders/alina-1.webp',
  );
  assert.equal(
    publicMediaUrl('http://localhost:19004/escort-media/uploads/photo.jpg?X-Amz-Signature=abc%2F123'),
    '/media/uploads/photo.jpg?X-Amz-Signature=abc%2F123',
  );
  assert.equal(
    publicMediaUrl('http://127.0.0.1:19004/escort-media/uploads/new.webp?X-Amz-Signature=xyz'),
    '/media/uploads/new.webp?X-Amz-Signature=xyz',
  );
});

test('publicMediaUrl — пропускает относительные, data/blob, чужие бакеты и публичный CDN', () => {
  assert.equal(publicMediaUrl('/images/hero-escort.webp'), '/images/hero-escort.webp');
  assert.equal(publicMediaUrl('/media/uploads/a.webp'), '/media/uploads/a.webp');
  assert.equal(publicMediaUrl('data:image/png;base64,AAA'), 'data:image/png;base64,AAA');
  assert.equal(publicMediaUrl('https://cdn.example.com/escort-media/uploads/a.webp'), 'https://cdn.example.com/escort-media/uploads/a.webp');
  assert.equal(publicMediaUrl('http://127.0.0.1:19004/other-bucket/a.webp'), 'http://127.0.0.1:19004/other-bucket/a.webp');
  assert.equal(publicMediaUrl(null), '');
  assert.equal(publicMediaUrl(undefined), '');
  assert.equal(publicMediaUrl(''), '');
});
