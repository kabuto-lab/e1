'use client';

import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { FaqItem } from '@/components/FaqItem';
import { openSupportChat } from '@/lib/support-chat-api';

const TRUST_COLUMNS = [
  {
    title: 'Проверка до публикации',
    body: 'Проверяем личность модели и соответствие фотографий. Без подтверждения анкета не попадает в каталог.',
  },
  {
    title: 'Прямая связь без предоплаты',
    body: 'Телефон и личные мессенджеры указаны в анкете. Вы договариваетесь с моделью напрямую, без комиссии сайта.',
  },
] as const;

/** Компактный редакционный блок доверия: одна секция вместо трёх повторяющихся карточек. */
export function TrustStrip() {
  return (
    <section className="pub-border border-t py-10 md:py-14" aria-labelledby="trust-title">
      <div className="mx-auto max-w-[1080px] px-4 md:px-8">
        <div className="grid gap-6 md:grid-cols-[1.15fr_1fr_1fr_1fr] md:gap-0 md:divide-x md:divide-[var(--pub-border)]">
          <div className="md:pr-8">
            <h2 id="trust-title" className="pub-text max-w-xs font-display text-xl font-semibold leading-snug md:text-2xl">
              Проверенные анкеты. Прямой контакт с моделью.
            </h2>
            <button
              type="button"
              onClick={openSupportChat}
              className="pub-text-muted mt-4 inline-flex items-center gap-1.5 whitespace-nowrap font-body text-sm transition-colors hover:text-[#d4af37]"
            >
              Написать в поддержку
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            </button>
          </div>

          {TRUST_COLUMNS.map((col) => (
            <div key={col.title} className="pub-border border-t pt-5 md:border-t-0 md:px-8 md:pt-0 last:md:pr-0">
              <h3 className="pub-text font-display text-[15px] font-semibold leading-snug md:text-base">{col.title}</h3>
              <p className="pub-text-2 mt-2.5 font-body text-sm leading-relaxed">{col.body}</p>
            </div>
          ))}

          <div className="pub-border border-t pt-5 md:border-t-0 md:pl-8 md:pt-0">
            <h3 className="pub-text font-display text-[15px] font-semibold leading-snug md:text-base">Для моделей</h3>
            <p className="pub-text-2 mt-2.5 font-body text-sm leading-relaxed">
              Заполните анкету по шагам, пройдите проверку и выберите пакет размещения на 3, 7 или 30 дней в своём городе.
            </p>
            <Link href="/for-models" className="pub-gold mt-3 inline-flex items-center gap-1.5 font-body text-sm font-medium transition-opacity hover:opacity-80">
              Условия и тарифы
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

const FAQ_ITEMS = [
  {
    question: 'Нужно ли регистрироваться, чтобы посмотреть моделей?',
    answer: 'Нет. Каталог, анкеты и контакты моделей открыты без регистрации. Вход на сайт нужен только моделям для управления анкетой.',
  },
  {
    question: 'Как связаться с выбранной моделью?',
    answer: 'В оплаченный день в анкете открываются кнопки личных Telegram, MAX и WhatsApp модели — нажмите на нужную, чтобы написать напрямую.',
  },
  {
    question: 'Как модели разместить свою анкету?',
    answer: 'Нажмите «Разместить анкету» в шапке сайта или откройте регистрацию на странице входа. Заполните анкету по шагам и пройдите верификацию. После проверки модератором анкета станет доступна для показа в каталоге.',
  },
  {
    question: 'Что означает «Профиль подтверждён»?',
    answer: 'Модератор проверил личность модели и соответствие загруженных фотографий до публикации анкеты.',
  },
  {
    question: 'Что делать, если возникло разногласие?',
    answer: 'Напишите в поддержку My Muse через чат на сайте. Мы проверим анкету и поможем разобраться в ситуации.',
  },
];

export function HomeFAQ() {
  return (
    <section id="faq" className="pub-border scroll-mt-24 border-t py-10 md:py-14">
      <div className="mx-auto max-w-[1080px] px-4 md:px-8">
        <h2 className="pub-text mb-6 font-display text-xl font-semibold md:text-2xl">Часто задаваемые вопросы</h2>
        <div className="pub-border divide-y divide-[var(--pub-border)] border-y">
          {FAQ_ITEMS.map((item) => (
            <FaqItem key={item.question} question={item.question} answer={item.answer} />
          ))}
        </div>
      </div>
    </section>
  );
}
