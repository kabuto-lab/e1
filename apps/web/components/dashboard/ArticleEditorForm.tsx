'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Check, ExternalLink, ImagePlus, Loader2, Plus, Trash2, X } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import { publicMediaUrl } from '@/lib/public-media-url';
import {
  deriveContentFromBlocks,
  emptyParagraph,
  normalizeArticleBlocks,
  renderBlocks,
  type ArticleBlock,
} from '@/lib/article-blocks';
import { ArticleBody } from '@/components/ArticleBody';
import { ImageCropDialog } from '@/components/ImageCropDialog';
import api, { resolveUploadMimeType, type AdminArticle, type SaveArticlePayload } from '@/lib/api-client';

/** Транслитерация кириллицы в латиницу для slug'ов. */
const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y',
  ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function transliterateCyrillic(text: string): string {
  return text.replace(/[а-яё]/gi, (ch) => CYRILLIC_TO_LATIN[ch.toLowerCase()] ?? '');
}

/** Slug из заголовка: транслит с кириллицы, строчные буквы, пробелы → дефис, без спецсимволов. */
export function slugFromTitle(title: string): string {
  return transliterateCyrillic(title)
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]+/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 255);
}

const BLOCK_LABEL: Record<ArticleBlock['type'], string> = {
  paragraph: 'Абзац',
  heading: 'Подзаголовок',
  quote: 'Цитата',
  image: 'Фотография',
};

const BLOCK_ADDERS: Array<{ type: ArticleBlock['type']; label: string }> = [
  { type: 'paragraph', label: '+ Абзац' },
  { type: 'heading', label: '+ Подзаголовок' },
  { type: 'quote', label: '+ Цитата' },
  { type: 'image', label: '+ Фотография' },
];

/** Старую статью (content без blocks) открываем в блочном редакторе с распарсенным текстом. */
/** ISO-дата статьи → YYYY-MM-DD для input[type=date] (по московской дате, чтобы не «прыгала» из-за TZ). */
function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function initialBlocks(article?: AdminArticle): ArticleBlock[] {
  const fromApi = normalizeArticleBlocks(article?.blocks);
  if (fromApi) return fromApi;
  if (article?.content) {
    return renderBlocks(article.content).map((b) =>
      b.type === 'h' ? { type: 'heading', text: b.text } : { type: 'paragraph', text: b.text },
    );
  }
  return [emptyParagraph()];
}

type CropTarget =
  | { kind: 'cover'; file: File | string }
  | { kind: 'block'; index: number; file: File | string }
  | null;

/** Общая форма создания и редактирования статьи (/dashboard/articles/create и /[id]). Блочная модель. */
export function ArticleEditorForm({ article }: { article?: AdminArticle }) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const router = useRouter();
  const [title, setTitle] = useState(article?.title ?? '');
  const [slug, setSlug] = useState(article?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(Boolean(article));
  const [subtitle, setSubtitle] = useState(article?.subtitle ?? '');
  const [blocks, setBlocks] = useState<ArticleBlock[]>(() => initialBlocks(article));
  const [imageUrl, setImageUrl] = useState(article?.imageUrl ?? '');
  const [imageUploading, setImageUploading] = useState(false);
  const [blockUploading, setBlockUploading] = useState<number | null>(null);
  const coverPreviewUrl = publicMediaUrl(imageUrl);
  const [isPublished, setIsPublished] = useState(article?.isPublished ?? false);
  const [publishedAtDate, setPublishedAtDate] = useState(() => toDateInputValue(article?.publishedAt));
  const [preview, setPreview] = useState(false);
  const [crop, setCrop] = useState<CropTarget>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const onTitleChange = (value: string) => {
    setTitle(value);
    if (!slugTouched) setSlug(slugFromTitle(value));
  };

  const patchBlock = (index: number, patch: Partial<ArticleBlock>) => {
    setBlocks((bs) => bs.map((b, i) => (i === index ? ({ ...b, ...patch } as ArticleBlock) : b)));
  };

  const moveBlock = (index: number, direction: -1 | 1) => {
    setBlocks((bs) => {
      const next = [...bs];
      const j = index + direction;
      if (j < 0 || j >= next.length) return bs;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  };

  const removeBlock = (index: number) => setBlocks((bs) => bs.filter((_, i) => i !== index));

  const addBlock = (type: ArticleBlock['type']) => {
    setBlocks((bs) => [
      ...bs,
      type === 'image' ? { type, imageUrl: '', alt: '', caption: '' } : { type, text: '' },
    ]);
  };

  const buildPayload = (): SaveArticlePayload | null => {
    const trimmedSlug = slug.trim();
    if (title.trim().length < 2) {
      setError('Укажите заголовок статьи');
      return null;
    }
    if (!trimmedSlug) {
      setError('Укажите slug (адрес) статьи');
      return null;
    }
    const imageBlocks = blocks.filter((b) => b.type === 'image');
    if (imageBlocks.some((b) => b.type === 'image' && !b.imageUrl.trim())) {
      setError('В каждом блоке «Фотография» должна быть загружена картинка (или уберите блок)');
      return null;
    }
    const derived = deriveContentFromBlocks(blocks);
    const content = derived.length >= 10 ? derived : subtitle.trim() || title.trim();
    return {
      slug: trimmedSlug,
      title: title.trim(),
      ...(subtitle.trim() ? { subtitle: subtitle.trim() } : {}),
      content,
      blocks: blocks.map((b) =>
        b.type === 'image'
          ? {
              type: 'image',
              imageUrl: b.imageUrl.trim(),
              ...(b.alt?.trim() ? { alt: b.alt.trim() } : {}),
              ...(b.caption?.trim() ? { caption: b.caption.trim() } : {}),
            }
          : { type: b.type, text: b.text },
      ),
      ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : {}),
      // Дата, под которой статья показывается на сайте. Пусто — сервер проставит автоматически при публикации.
      ...(publishedAtDate ? { publishedAt: publishedAtDate } : {}),
      isPublished,
    };
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = buildPayload();
    if (!payload) return;
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      if (article) {
        const updated = await api.updateArticle(article.id, payload);
        setSuccess(updated.isPublished ? 'Статья обновлена и опубликована' : 'Черновик сохранён');
      } else {
        const created = await api.createArticle(payload);
        router.push(`/dashboard/articles/${created.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить статью');
    } finally {
      setSaving(false);
    }
  };

  /** Presigned-загрузка произвольной картинки статьи (обложка или фото в блоке). */
  const uploadImage = async (file: File): Promise<string> => {
    const mimeType = resolveUploadMimeType(file);
    const { uploadUrl, cdnUrl } = await api.presignArticleImage({
      fileName: file.name,
      mimeType,
      fileSize: file.size,
    });
    await api.uploadToMinIO(uploadUrl, file, mimeType);
    return cdnUrl;
  };

  const uploadCover = async (file: File) => {
    setImageUploading(true);
    setError(null);
    setSuccess(null);
    try {
      setImageUrl(await uploadImage(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить картинку');
    } finally {
      setImageUploading(false);
    }
  };

  const uploadBlockImage = async (index: number, file: File) => {
    setBlockUploading(index);
    setError(null);
    try {
      const cdnUrl = await uploadImage(file);
      patchBlock(index, { imageUrl: cdnUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить фотографию');
    } finally {
      setBlockUploading(null);
    }
  };

  const remove = async () => {
    if (!article || !window.confirm(`Удалить статью «${article.title}» без возможности восстановления?`)) return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteArticle(article.id);
      router.push('/dashboard/articles');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить статью');
      setDeleting(false);
    }
  };

  return (
    <form onSubmit={save} className={`${t.card} ${t.cardPad} flex flex-col gap-4`} data-qa="article-editor-form">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setPreview((p) => !p)}
          className={t.btnSecondary}
          data-qa="article-preview-toggle"
        >
          {preview ? 'К редактированию' : 'Предпросмотр'}
        </button>
        <span className={`text-[11px] ${t.muted}`}>
          {preview ? 'Статья показана так, как её увидят читатели' : 'Содержание — блоки: абзацы, подзаголовки, цитаты и фотографии'}
        </span>
      </div>

      {preview ? (
        <div className="pub-page pub-border overflow-hidden rounded-xl border" data-qa="article-preview">
          <div className="mx-auto max-w-[720px] px-5 py-8">
            <h1 className="pub-text font-body text-[26px] font-semibold leading-tight">{title || 'Заголовок статьи'}</h1>
            {subtitle ? <p className="pub-text-muted mt-3 font-body text-[15px] leading-relaxed">{subtitle}</p> : null}
            {coverPreviewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- предпросмотр внешнего CDN-URL
              <img src={coverPreviewUrl} alt={title} className="pub-border mt-6 w-full rounded-2xl border object-cover" />
            ) : null}
            <div className="mt-7">
              <ArticleBody blocks={blocks} content={deriveContentFromBlocks(blocks)} />
            </div>
          </div>
        </div>
      ) : (
        <>
          <div>
            <label className={t.label}>Заголовок *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              maxLength={255}
              placeholder="Подготовка к сеансу: 5 пунктов для подтверждения перед встречей"
              className={t.input}
              required
              data-qa="article-title-input"
            />
          </div>

          <div>
            <label className={t.label}>Подзаголовок</label>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              maxLength={500}
              placeholder="Короткое описание, которое видно на карточке статьи…"
              className={t.input}
              data-qa="article-subtitle-input"
            />
          </div>

          <div>
            <label className={t.label}>Адрес (slug) *</label>
            <input
              type="text"
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugTouched(true);
              }}
              maxLength={255}
              placeholder="podgotovka-k-seansu"
              className={`${t.input} font-mono`}
              required
              data-qa="article-slug-input"
            />
            <p className={`mt-1 text-[11px] ${t.muted}`}>Публичный адрес: /articles/{slug.trim() || '…'}</p>
          </div>

          <div>
            <label className={t.label}>Дата на сайте</label>
            <input
              type="date"
              value={publishedAtDate}
              onChange={(e) => setPublishedAtDate(e.target.value)}
              min="2000-01-01"
              max="2100-12-31"
              className={`${t.input} w-auto [color-scheme:dark]`}
              data-qa="article-date-input"
            />
            <p className={`mt-1 text-[11px] ${t.muted}`}>
              Под этой датой статья показывается в Журнале и на странице статьи. Пусто — проставится автоматически при публикации.
            </p>
          </div>

          <div>
            <label className={t.label}>Обложка статьи</label>
            <p className={`mb-2 text-[11px] ${t.muted}`}>
              Рекомендуемое соотношение сторон: 16:9 (например, 1600×900). Загрузите картинку — её можно будет
              докадрировать прямо здесь.
            </p>
            {coverPreviewUrl ? (
              <div className={`relative mb-2 aspect-[16/9] w-full max-w-md overflow-hidden rounded-lg border ${t.borderRow}`}>
                <Image src={coverPreviewUrl} alt="Обложка статьи" fill unoptimized={coverPreviewUrl.startsWith('/media/')} className="object-cover" />
                <button
                  type="button"
                  onClick={() => setImageUrl('')}
                  className="absolute right-1.5 top-1.5 rounded-full bg-black/75 p-1 text-white transition-colors hover:bg-red-600/90"
                  title="Убрать картинку"
                  aria-label="Убрать картинку"
                  data-qa="article-image-remove"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {coverPreviewUrl ? (
                <button
                  type="button"
                  className={`${t.btnSecondary} !px-3 !py-2 !text-xs`}
                  disabled={imageUploading}
                  onClick={() => setCrop({ kind: 'cover', file: imageUrl })}
                  data-qa="article-image-crop"
                >
                  Кадрировать обложку
                </button>
              ) : null}
              <label className={`${t.btnSecondary} cursor-pointer !px-3 !py-2 !text-xs`} data-qa="article-image-upload">
                {imageUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                {imageUploading ? 'Загрузка…' : coverPreviewUrl ? 'Заменить картинку' : 'Загрузить картинку'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={imageUploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) setCrop({ kind: 'cover', file });
                  }}
                  data-qa="article-image-file"
                />
              </label>
              {coverPreviewUrl ? null : (
                <span className={`text-[11px] ${t.muted}`}>Если картинки нет — используется фирменная обложка MY MUSE.</span>
              )}
            </div>
            <input
              type="text"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              maxLength={1000}
              placeholder="или вставьте URL картинки…"
              className={`${t.input} mt-2 font-mono !text-xs`}
              data-qa="article-image-input"
            />
          </div>

          <div>
            <label className={t.label}>Содержание статьи *</label>
            <div className="flex flex-col gap-3">
              {blocks.map((block, i) => (
                <div key={i} className={`rounded-lg border p-3 ${t.borderRow}`} data-qa="article-block">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <strong className={`text-xs uppercase tracking-wide ${L ? 'text-[#78716c]' : 'text-[#8a8272]'}`}>
                      {i + 1}. {BLOCK_LABEL[block.type]}
                    </strong>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Поднять блок ${i + 1}`}
                        disabled={i === 0}
                        onClick={() => moveBlock(i, -1)}
                        className={`rounded px-2 py-1 text-xs disabled:opacity-40 ${t.btnSecondary}`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={`Опустить блок ${i + 1}`}
                        disabled={i === blocks.length - 1}
                        onClick={() => moveBlock(i, 1)}
                        className={`rounded px-2 py-1 text-xs disabled:opacity-40 ${t.btnSecondary}`}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        aria-label={`Удалить блок ${i + 1}`}
                        onClick={() => removeBlock(i)}
                        className={`rounded px-2 py-1 text-xs ${t.btnDanger}`}
                      >
                        Убрать
                      </button>
                    </div>
                  </div>

                  {block.type === 'image' ? (
                    <div className="flex flex-col gap-2">
                      {block.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- внешние CDN-URL из админки
                        <img
                          src={publicMediaUrl(block.imageUrl)}
                          alt={block.alt || ''}
                          className={`max-h-56 w-auto rounded-lg border object-cover ${t.borderRow}`}
                        />
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2">
                        <label className={`${t.btnSecondary} cursor-pointer !px-3 !py-2 !text-xs`}>
                          {blockUploading === i ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                          {blockUploading === i ? 'Загрузка…' : block.imageUrl ? 'Заменить фото' : 'Загрузить фото'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            disabled={blockUploading !== null}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) setCrop({ kind: 'block', index: i, file });
                            }}
                          />
                        </label>
                        {block.imageUrl ? (
                          <button
                            type="button"
                            className={`${t.btnSecondary} !px-3 !py-2 !text-xs`}
                            disabled={blockUploading !== null}
                            onClick={() => setCrop({ kind: 'block', index: i, file: block.imageUrl })}
                          >
                            Кадрировать
                          </button>
                        ) : null}
                        <span className={`text-[11px] ${t.muted}`}>JPEG, PNG или WebP до 15 МБ.</span>
                      </div>
                      <input
                        type="text"
                        value={block.alt ?? ''}
                        onChange={(e) => patchBlock(i, { alt: e.target.value })}
                        maxLength={240}
                        placeholder="Описание фотографии (alt)…"
                        className={`${t.input} !text-xs`}
                        aria-label={`Описание фотографии блока ${i + 1}`}
                      />
                      <input
                        type="text"
                        value={block.caption ?? ''}
                        onChange={(e) => patchBlock(i, { caption: e.target.value })}
                        maxLength={240}
                        placeholder="Подпись и автор фотографии (необязательно)…"
                        className={`${t.input} !text-xs`}
                        aria-label={`Подпись фотографии блока ${i + 1}`}
                      />
                    </div>
                  ) : (
                    <textarea
                      value={block.text}
                      onChange={(e) => patchBlock(i, { text: e.target.value })}
                      rows={block.type === 'heading' ? 2 : 5}
                      maxLength={5000}
                      placeholder={
                        block.type === 'heading'
                          ? 'Подзаголовок раздела…'
                          : block.type === 'quote'
                            ? 'Короткая цитата…'
                            : 'Текст абзаца…'
                      }
                      className={`${t.textarea} !text-[13px] leading-relaxed`}
                      aria-label={`Текст блока ${i + 1}`}
                      data-qa="article-block-text"
                    />
                  )}
                </div>
              ))}

              <div className="flex flex-wrap gap-2" role="group" aria-label="Добавить блок">
                {BLOCK_ADDERS.map(({ type, label }) => (
                  <button
                    key={type}
                    type="button"
                    disabled={blocks.length >= 100}
                    onClick={() => addBlock(type)}
                    className={`${t.btnSecondary} !px-3 !py-2 !text-xs`}
                    data-qa={`article-block-add-${type}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      <label className={`flex cursor-pointer items-center gap-2.5 text-sm ${L ? 'text-[#292524]' : 'text-[#e0dcd5]'}`}>
        <input
          type="checkbox"
          checked={isPublished}
          onChange={(e) => setIsPublished(e.target.checked)}
          className="h-4 w-4 accent-[#d4af37]"
          data-qa="article-published-input"
        />
        Опубликована (видна в разделе «Статьи» на сайте)
      </label>

      {error ? <div className={t.noticeErr}>{error}</div> : null}
      {success ? <div className={t.noticeOk}>{success}</div> : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving} className={t.btnPrimary} data-qa="article-save-button">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {article ? 'Сохранить изменения' : 'Создать статью'}
        </button>
        {article?.isPublished ? (
          <Link href={`/articles/${article.slug}`} target="_blank" rel="noopener noreferrer" className={t.btnSecondary}>
            <ExternalLink className="h-4 w-4" />
            Открыть на сайте
          </Link>
        ) : null}
        {article ? (
          <button
            type="button"
            onClick={remove}
            disabled={deleting}
            className={`${t.btnDanger} ml-auto`}
            data-qa="article-delete-button"
          >
            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            Удалить
          </button>
        ) : null}
      </div>

      {crop ? (
        <ImageCropDialog
          file={crop.file}
          ratio={crop.kind === 'cover' ? 16 / 9 : 3 / 2}
          onCancel={() => setCrop(null)}
          onApply={(file) => {
            const target = crop;
            setCrop(null);
            if (target.kind === 'cover') void uploadCover(file);
            else void uploadBlockImage(target.index, file);
          }}
        />
      ) : null}
    </form>
  );
}
