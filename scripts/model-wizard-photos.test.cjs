const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const web = path.resolve(__dirname, '../apps/web');

test('profile wizard has Photos as step 2 right after Contacts and renders ModelMediaManager', () => {
  const src = fs.readFileSync(path.join(web, 'app/model/profile/page.tsx'), 'utf8');
  const stepsMatch = src.match(/const STEPS = \[([\s\S]*?)\] as const;/);
  assert.ok(stepsMatch, 'STEPS array not found in model profile wizard');
  const ids = [...stepsMatch[1].matchAll(/id:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['contacts', 'photos', 'main', 'params', 'rates', 'programs', 'verification']);
  assert.match(src, /\{step === 1 \?\s*\(\s*<Section title="Фото и видео">[\s\S]*?<ModelMediaManager compactHeader \/>/);
  assert.match(src, /<ModelVerificationCard profile=\{profile\} \/>/);
});

test('ModelMediaManager allows photo and video upload before verification (informational banner only)', () => {
  const src = fs.readFileSync(path.join(web, 'components/model/ModelMediaManager.tsx'), 'utf8');
  assert.doesNotMatch(src, /disabled=\{[^}]*isUnverified/, 'Upload controls must not be disabled when unverified');
  assert.doesNotMatch(src, /Загрузка фото и видео будет доступна после верификации/);
  assert.match(src, /Фото и видео можно загрузить уже сейчас/);
  assert.match(src, /aspect-\[3\/4\]/);
});

test('/model/photos page reuses ModelMediaManager', () => {
  const src = fs.readFileSync(path.join(web, 'app/model/photos/page.tsx'), 'utf8');
  assert.match(src, /<ModelMediaManager \/>/);
});
