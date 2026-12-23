'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ExternalLink, Loader2, Trash2 } from 'lucide-react';
import { useDashboardTheme } from '@/components/DashboardThemeContext';
import { dashboardTone } from '@/lib/dashboard-tone';
import api, { type AdminArticle, type SaveArticlePayload } from '@/lib/api-client';

/** Slug из заголовка: строчные буквы, пробелы → дефис, без спецсимволов (кириллица допустима). */
export function slugFromTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-zа-яё0-9-]+/gi, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 255);
}

/** Общая форма создания и редактирования статьи (/dashboard/articles/create и /[id]). */
export function ArticleEditorForm({ article }: { article?: AdminArticle }) {
  const { isWpAdmin: L } = useDashboardTheme();
  const t = dashboardTone(L);
  const router = useRouter();
  const [title, setTitle] = useState(article?.title ?? '');
  const [slug, setSlug] = useState(article?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(Boolean(article));
  const [subtitle, setSubtitle] = useState(article?.subtitle ?? '');
  const [content, setContent] = useState(article?.content ?? '');
  const [imageUrl, setImageUrl] = useState(article?.imageUrl ?? '');
  const [isPublished, setIsPublished] = useState(article?.isPublished ?? false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const onTitleChange = (value: string) => {
    setTitle(value);
    if (!slugTouched) setSlug(slugFromTitle(value));
  };

  const buildPayload = (): SaveArticlePayload | null => {
    const trimmedSlug = slug.trim();
    const trimmedContent = content.trim();
    if (title.trim().length < 2) {
      setError('Укажите заголовок статьи');
      return null;
    }
    if (!trimmedSlug) {
      setError('Укажите slug (адрес) статьи');
      return null;
    }
    if (trimmedContent.length < 10) {
      setError('Текст статьи должен быть не короче 10 символов');
      return null;
    }
    return {
      slug: trimmedSlug,
      title: title.trim(),
      ...(subtitle.trim() ? { subtitle: subtitle.trim() } : {}),
      content: trimmedContent,
      ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : {}),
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
        <p className={`mt-1 text-[11px] ${t.muted}`}>
          Публичный адрес: /articles/{slug.trim() || '…'}
        </p>
      </div>

      <div>
        <label className={t.label}>Картинка (URL)</label>
        <input
          type="text"
          value={imageUrl}
          onChange={(e) => setImageUrl(e.target.value)}
          maxLength={1000}
          placeholder="https://… — если пусто, используется фирменная обложка MY MUSE"
          className={`${t.input} font-mono`}
          data-qa="article-image-input"
        />
      </div>

      <div>
        <label className={t.label}>Текст статьи *</label>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={16}
          maxLength={20000}
          placeholder={'Абзацы отделяются пустой строкой.\n\nСтрока вида «1. Заголовок» станет подзаголовком раздела.\n\nТекст раздела идёт сразу под ней.'}
          className={`${t.textarea} !text-[13px] leading-relaxed`}
          required
          data-qa="article-content-input"
        />
        <p className={`mt-1 text-[11px] ${t.muted}`}>
          Пустая строка разделяет абзацы; строка «1. Название» оформляется подзаголовком.
        </p>
      </div>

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
          <Link
            href={`/articles/${article.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className={t.btnSecondary}
          >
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
    </form>
  );
}
