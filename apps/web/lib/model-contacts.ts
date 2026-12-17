/**
 * Нормализация публичных контактов модели (Telegram / WhatsApp / MAX) в кликабельные ссылки.
 * В базе модель может указать «@nick», «t.me/nick», «https://t.me/nick», телефон или полный URL.
 */

export function normalizeTelegramUrl(raw?: string | null): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me)\//i.test(value)) return value.replace(/^(https?:\/\/)(?:www\.)?telegram\.me\//i, '$1t.me/');
  if (/^(?:www\.)?(?:t\.me|telegram\.me)\//i.test(value)) return `https://${value.replace(/^www\./i, '').replace(/^telegram\.me\//i, 't.me/')}`;
  const handle = value.replace(/^@+/, '').trim();
  if (/^\+?\d{7,15}$/.test(handle)) return `https://t.me/${handle}`;
  if (/^[a-zA-Z0-9_]{3,64}$/.test(handle)) return `https://t.me/${handle}`;
  return null;
}

export function normalizeWhatsappUrl(raw?: string | null): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^https?:\/\/(?:www\.)?(?:wa\.me|chat\.whatsapp\.com|api\.whatsapp\.com)\//i.test(value)) return value;
  if (/^(?:www\.)?(?:wa\.me|chat\.whatsapp\.com|api\.whatsapp\.com)\//i.test(value)) return `https://${value.replace(/^www\./i, '')}`;
  const digits = value.replace(/\D/g, '');
  if (digits.length >= 10 && digits.length <= 15) {
    const normalized = digits.length === 11 && digits.startsWith('8') ? `7${digits.slice(1)}` : digits;
    return `https://wa.me/${normalized}`;
  }
  return null;
}

export function normalizeMaxUrl(raw?: string | null): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (/^https?:\/\/(?:www\.)?max\.ru\//i.test(value)) return value;
  if (/^(?:www\.)?max\.ru\//i.test(value)) return `https://${value.replace(/^www\./i, '')}`;
  const handle = value.replace(/^@+/, '').trim();
  if (/^[a-zA-Z0-9_.-]{2,120}$/.test(handle)) return `https://max.ru/${handle}`;
  return null;
}

/** Текст первого сообщения при переходе в WhatsApp / Telegram из анкеты. */
export function buildContactGreeting(name?: string | null): string {
  const clean = name?.trim();
  return clean ? `Здравствуйте ${clean}, нашел вас на MyMuse` : 'Здравствуйте, нашел вас на MyMuse';
}

/** Добавляет ?text=Здравствуйте {name}, нашел вас на MyMuse к ссылке мессенджера. */
export function withGreetingParam(url: string | null, name?: string | null): string | null {
  if (!url) return null;
  const base = url.split('?')[0];
  return `${base}?text=${encodeURIComponent(buildContactGreeting(name))}`;
}
