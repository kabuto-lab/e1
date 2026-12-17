'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Clock, LifeBuoy, MessageSquare, ShieldCheck, X } from 'lucide-react';

const TOPICS = [
  {
    title: 'Верификация анкеты',
    text: 'Загрузите селфи с листом «My Muse» и сегодняшней датой и короткое видео с жестом. Модератор проверит материалы — без верификации размещение не оплачивается.',
  },
  {
    title: 'Размещение и банк часов',
    text: 'Размещение оплачивается напрямую через Т-Банк пакетами на 3 дня (225 ₽), 7 дней (450 ₽) или 30 дней (1 650 ₽). Выберите пакет и свободные дни в календаре на 30 дней вперёд.',
  },
  {
    title: 'Продвижение анкеты',
    text: 'Бусты на 3, 6 или 12 часов поднимают анкету в каталоге, а тариф «Главная + частные» дополнительно выводит её в блок «Топ анкеты» на главной.',
  },
  {
    title: 'Поддержка и контакты',
    text: 'Этот диалог — прямая связь с администрацией My Muse. Личные Telegram, MAX и WhatsApp из анкеты видны посетителям сайта.',
  },
] as const;

export function ChatHelpPanel({
  open,
  onClose,
  adminUserId,
  onContactAdmin,
  th,
  inline = false,
}: {
  open: boolean;
  onClose: () => void;
  adminUserId: string | null;
  onContactAdmin: (adminUserId: string) => void;
  th: (dark: string, light: string) => string;
  /** Встраивание сворачиваемым блоком в начало диалога (без оверлея и кнопки закрытия). */
  inline?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!open) return null;

  if (inline) {
    return (
      <div
        data-qa-chat-help-panel
        data-expanded={expanded}
        className={`shrink-0 border-b px-4 py-2 ${th('border-white/[0.06] bg-white/[0.02]', 'mc-border mc-surface-2 border-b')}`}
        aria-label="Справка и поддержка"
      >
        <button
          type="button"
          data-qa-chat-help-toggle
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-lg py-0.5 text-left"
        >
          <span className="flex items-center gap-2">
            <LifeBuoy className="h-4 w-4 shrink-0 text-[#D4AF37]" />
            <h2 className={`font-display text-xs font-semibold ${th('text-white', 'mc-text')}`}>Помощь по кабинету</h2>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className={`hidden items-center gap-1 font-body text-[10.5px] sm:flex ${th('text-white/50', 'mc-text-muted')}`}>
              <Clock className="h-3 w-3 text-[#D4AF37]/80" />
              Ежедневно 10:00–20:00 (МСК)
            </span>
            {expanded ? (
              <ChevronUp className={`h-4 w-4 ${th('text-white/50', 'mc-text-muted')}`} />
            ) : (
              <ChevronDown className={`h-4 w-4 ${th('text-white/50', 'mc-text-muted')}`} />
            )}
          </span>
        </button>
        {expanded ? (
          <div className="space-y-3 pb-1 pt-2">
            <p className={`font-body text-[11.5px] leading-relaxed ${th('text-white/65', 'mc-text-2')}`}>
              Это диалог с администрацией My Muse — напишите сюда, если что-то не работает или нужен совет. Коротко по темам:
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {TOPICS.map((topic) => (
                <section key={topic.title} className={`rounded-lg border p-2.5 ${th('border-white/[0.06] bg-white/[0.02]', 'mc-border mc-pill')}`}>
                  <h3 className={`font-body text-[11px] font-semibold ${th('text-[#f0dfae]', 'mc-gold')}`}>{topic.title}</h3>
                  <p className={`mt-0.5 font-body text-[11px] leading-relaxed ${th('text-white/60', 'mc-text-2')}`}>{topic.text}</p>
                </section>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label="Закрыть справку"
        onClick={onClose}
        className="absolute inset-0 z-20 bg-black/50 backdrop-blur-[1px] sm:hidden"
      />
      <aside
        data-qa-chat-help-panel
        className={`absolute inset-y-0 right-0 z-30 flex w-full max-w-[340px] flex-col border-l ${th('border-white/[0.08] bg-[#161616]', 'mc-border mc-surface border-l')} shadow-2xl sm:relative sm:z-auto sm:w-80 sm:shrink-0 sm:shadow-none`}
        aria-label="Справка и поддержка"
      >
        <div className={`flex items-center justify-between border-b px-4 py-3 ${th('border-white/[0.06]', 'mc-border border-b')}`}>
          <div className="flex items-center gap-2">
            <LifeBuoy className="h-4 w-4 text-[#D4AF37]" />
            <h2 className={`font-display text-sm font-semibold ${th('text-white', 'mc-text')}`}>Помощь</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className={`rounded-lg p-1.5 ${th('text-white/50 hover:bg-white/[0.06] hover:text-white', 'mc-text-muted mc-hover-row hover:mc-text')}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <p className={`font-body text-xs leading-relaxed ${th('text-white/65', 'mc-text-2')}`}>
            Коротко о работе кабинета и каталога. Если вопрос не решился — напишите администрации прямо в диалог.
          </p>

          <div className="space-y-3">
            {TOPICS.map((topic) => (
              <section key={topic.title} className={`rounded-xl border p-3 ${th('border-white/[0.06] bg-white/[0.02]', 'mc-border mc-pill')}`}>
                <h3 className={`font-body text-xs font-semibold ${th('text-[#f0dfae]', 'mc-gold')}`}>{topic.title}</h3>
                <p className={`mt-1 font-body text-[11.5px] leading-relaxed ${th('text-white/65', 'mc-text-2')}`}>{topic.text}</p>
              </section>
            ))}
          </div>

          <p className={`flex items-center gap-1.5 font-body text-[11px] ${th('text-white/50', 'mc-text-muted')}`}>
            <Clock className="h-3.5 w-3.5 text-[#D4AF37]/80" />
            Поддержка: ежедневно 10:00–20:00 (МСК)
          </p>
        </div>

        <div className={`border-t p-4 ${th('border-white/[0.06]', 'mc-border border-t')}`}>
          {adminUserId ? (
            <button
              type="button"
              data-qa-chat-help-admin
              onClick={() => {
                onContactAdmin(adminUserId);
                onClose();
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-4 py-2.5 font-body text-xs font-semibold text-black transition-colors hover:bg-[#c49a2b]"
            >
              <ShieldCheck className="h-4 w-4" />
              Написать администрации
            </button>
          ) : (
            <p className={`flex items-center gap-2 font-body text-xs ${th('text-white/50', 'mc-text-muted')}`}>
              <MessageSquare className="h-4 w-4" />
              Диалог с администрацией откроется после загрузки списка диалогов.
            </p>
          )}
        </div>
      </aside>
    </>
  );
}
