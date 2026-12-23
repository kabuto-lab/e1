import assert from 'node:assert/strict';
import test from 'node:test';
import {
  articleExcerpt,
  deriveContentFromBlocks,
  emptyParagraph,
  normalizeArticleBlocks,
  renderBlocks,
  type ArticleBlock,
} from './article-blocks.ts';

test('normalizeArticleBlocks: канонические блоки проходят, мусор отбрасывается', () => {
  assert.deepEqual(
    normalizeArticleBlocks([
      { type: 'heading', text: ' Раздел ' },
      { type: 'paragraph', text: 'Абзац' },
      { type: 'quote', text: 'Цитата' },
      { type: 'image', imageUrl: ' /media/a.webp ', alt: ' Фото ', caption: ' Автор ' },
      { type: 'paragraph', text: '   ' },
      { type: 'image', imageUrl: '' },
      { type: 'hack', payload: 'x' },
      null,
      'строка',
    ]),
    [
      { type: 'heading', text: 'Раздел' },
      { type: 'paragraph', text: 'Абзац' },
      { type: 'quote', text: 'Цитата' },
      { type: 'image', imageUrl: '/media/a.webp', alt: 'Фото', caption: 'Автор' },
    ] satisfies ArticleBlock[],
  );
});

test('normalizeArticleBlocks: пустой или невалидный вход → null', () => {
  assert.equal(normalizeArticleBlocks([]), null);
  assert.equal(normalizeArticleBlocks([{ type: 'paragraph', text: '' }]), null);
  assert.equal(normalizeArticleBlocks('не массив'), null);
  assert.equal(normalizeArticleBlocks(undefined), null);
  assert.equal(normalizeArticleBlocks(null), null);
});

test('deriveContentFromBlocks: только текстовые блоки через пустую строку', () => {
  const blocks = normalizeArticleBlocks([
    { type: 'heading', text: 'Заголовок' },
    { type: 'paragraph', text: 'Текст' },
    { type: 'image', imageUrl: '/media/a.webp' },
  ])!;
  assert.equal(deriveContentFromBlocks(blocks), 'Заголовок\n\nТекст');
});

test('renderBlocks: строки «1. …» — подзаголовки, остальное — абзацы', () => {
  assert.deepEqual(renderBlocks('Вводный абзац\nпродолжение\n\n1. Первый пункт\nТекст пункта'), [
    { type: 'p', text: 'Вводный абзац продолжение' },
    { type: 'h', text: '1. Первый пункт' },
    { type: 'p', text: 'Текст пункта' },
  ]);
});

test('articleExcerpt: из блоков, иначе из content', () => {
  const blocks = normalizeArticleBlocks([{ type: 'paragraph', text: 'Привет мир статьи' }]);
  assert.equal(articleExcerpt(blocks, '', 5), 'Приве');
  assert.equal(articleExcerpt(null, '  Длинный\n текст ', 100), 'Длинный текст');
});

test('emptyParagraph: пустой абзац для новой статьи', () => {
  assert.deepEqual(emptyParagraph(), { type: 'paragraph', text: '' });
});
