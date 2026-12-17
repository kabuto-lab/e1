import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTelegramUrl, normalizeWhatsappUrl, normalizeMaxUrl, buildContactGreeting, withGreetingParam } from './model-contacts.ts';

test('normalizeTelegramUrl — @username, t.me, полный URL и телефон', () => {
  assert.equal(normalizeTelegramUrl('@anna_model'), 'https://t.me/anna_model');
  assert.equal(normalizeTelegramUrl('anna_model'), 'https://t.me/anna_model');
  assert.equal(normalizeTelegramUrl('t.me/anna_model'), 'https://t.me/anna_model');
  assert.equal(normalizeTelegramUrl('https://t.me/anna_model'), 'https://t.me/anna_model');
  assert.equal(normalizeTelegramUrl('telegram.me/anna_model'), 'https://t.me/anna_model');
  assert.equal(normalizeTelegramUrl('+79001234567'), 'https://t.me/+79001234567');
});

test('normalizeTelegramUrl — пустое и мусор → null', () => {
  for (const bad of ['', '  ', null, undefined, '@ab', 'https://evil.com/t.me/x', 'hello world!']) {
    assert.equal(normalizeTelegramUrl(bad), null, String(bad));
  }
});

test('normalizeWhatsappUrl — телефон РФ (8 → 7), wa.me и полный URL', () => {
  assert.equal(normalizeWhatsappUrl('+7 (900) 123-45-67'), 'https://wa.me/79001234567');
  assert.equal(normalizeWhatsappUrl('89001234567'), 'https://wa.me/79001234567');
  assert.equal(normalizeWhatsappUrl('wa.me/79001234567'), 'https://wa.me/79001234567');
  assert.equal(normalizeWhatsappUrl('https://wa.me/79001234567'), 'https://wa.me/79001234567');
});

test('normalizeWhatsappUrl — короткие и пустые номера → null', () => {
  for (const bad of ['', '12345', null, undefined, '@nick']) {
    assert.equal(normalizeWhatsappUrl(bad), null, String(bad));
  }
});

test('normalizeMaxUrl — username, max.ru и полный URL', () => {
  assert.equal(normalizeMaxUrl('@anna.max'), 'https://max.ru/anna.max');
  assert.equal(normalizeMaxUrl('id123456789'), 'https://max.ru/id123456789');
  assert.equal(normalizeMaxUrl('max.ru/id123456789'), 'https://max.ru/id123456789');
  assert.equal(normalizeMaxUrl('https://max.ru/id123456789'), 'https://max.ru/id123456789');
});

test('normalizeMaxUrl — пустое и мусор → null', () => {
  for (const bad of ['', '  ', null, undefined, 'https://evil.com/max.ru/x', 'a b c']) {
    assert.equal(normalizeMaxUrl(bad), null, String(bad));
  }
});

test('withGreetingParam — добавляет ?text=Здравствуйте {name}, нашел вас на MyMuse', () => {
  const tg = withGreetingParam(normalizeTelegramUrl('@anna_model'), 'Анна')!;
  const wa = withGreetingParam(normalizeWhatsappUrl('+7 (900) 123-45-67'), 'Анна')!;
  const expectedText = encodeURIComponent('Здравствуйте Анна, нашел вас на MyMuse');
  assert.equal(tg, `https://t.me/anna_model?text=${expectedText}`);
  assert.equal(wa, `https://wa.me/79001234567?text=${expectedText}`);
  assert.equal(new URL(tg).searchParams.get('text'), 'Здравствуйте Анна, нашел вас на MyMuse');
});

test('withGreetingParam — без имени, без url и с уже существующим query', () => {
  assert.equal(
    withGreetingParam('https://t.me/anna?text=old', '  '),
    `https://t.me/anna?text=${encodeURIComponent('Здравствуйте, нашел вас на MyMuse')}`,
  );
  assert.equal(withGreetingParam(null, 'Анна'), null);
  assert.equal(buildContactGreeting('Юлианна'), 'Здравствуйте Юлианна, нашел вас на MyMuse');
});
