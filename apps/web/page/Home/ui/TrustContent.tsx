'use client';

import Link from 'next/link';
import { BadgeCheck, Camera, IdCard, type LucideIcon } from 'lucide-react';
import { FaqItem } from '@/components/FaqItem';

/** Что входит в проверку профиля — формулировки совпадают с ТЗ блока и с тем, как отметка выглядит в каталоге. */
const VERIFICATION_CHECKS: { Icon: LucideIcon; title: string; text: string }[] = [
  {
    Icon: IdCard,
    title: 'Личность модели',
    text: 'До публикации профиля проверяем личность модели.',
  },
  {
    Icon: Camera,
    title: 'Фотографии',
    text: 'Сверяем фотографии в профиле.',
  },
];

const STEPS = [
  {
    number: '01',
    title: 'Выберите город и модель',
    body: 'Откройте каталог Москвы, Петербурга или Сочи и посмотрите проверенные анкеты.',
  },
  {
    number: '02',
    title: 'Изучите программы и цены',
    body: 'В анкете — фотографии, параметры, стоимость часа и состав программ.',
  },
  {
    number: '03',
    title: 'Свяжитесь напрямую',
    body: 'Нажмите «Показать телефон» или напишите модели в Telegram либо в чат на сайте.',
  },
];

/** Блок «Как это работает» — выбор анкеты и прямая связь с моделью без бронирования на сайте. */
export function HowItWorks() {
  return (
    <section id="steps" className="pub-border scroll-mt-24 border-t py-12 md:py-16">
      <div className="mx-auto max-w-[1200px] px-6 md:px-10">
        <div className="mx-auto mb-10 max-w-2xl text-center md:mb-14">
          <p className="pub-gold font-body text-xs font-semibold uppercase tracking-[0.18em]">Как это работает</p>
          <h2 className="pub-text mt-3 font-display text-3xl font-bold leading-tight md:text-4xl">От выбора анкеты до связи — три простых шага</h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <article className="pub-card rounded-xl p-6 md:p-8">
            <p className="pub-gold font-body text-xs font-semibold uppercase tracking-[0.14em]">Для клиента</p>
            <h3 className="pub-text mt-3 font-display text-xl font-semibold">Проверенные анкеты и открытые контакты</h3>
            <p className="pub-text-2 mt-3 font-body text-sm leading-relaxed">
              Мы проверяем личность модели и фотографии до публикации. Телефон и Telegram указаны в анкете — вы связываетесь с моделью напрямую, без посредников и предоплаты на сайте.
            </p>
          </article>
          <article className="pub-card rounded-xl p-6 md:p-8">
            <p className="pub-gold font-body text-xs font-semibold uppercase tracking-[0.14em]">Для модели</p>
            <h3 className="pub-text mt-3 font-display text-xl font-semibold">Размещение анкеты в каталоге</h3>
            <p className="pub-text-2 mt-3 font-body text-sm leading-relaxed">
              Зарегистрируйтесь как модель, заполните анкету по шагам и пройдите верификацию. Выберите дни или часы показа — и анкета появится в каталоге вашего города.
            </p>
            <Link href="/for-models" className="pub-gold mt-5 inline-flex font-body text-sm font-medium transition-opacity hover:opacity-80">Условия для моделей</Link>
          </article>
        </div>

        <div className="mx-auto mb-10 mt-14 max-w-2xl text-center md:mb-14 md:mt-20">
          <h3 className="pub-text font-display text-2xl font-bold leading-tight md:text-3xl">Как найти модель</h3>
        </div>

        <ol className="grid gap-8 lg:grid-cols-3 lg:gap-6">
          {STEPS.map((step, index) => {
            const isLast = index === STEPS.length - 1;
            return (
              <li key={step.number} className="relative flex items-start gap-4 lg:flex-col lg:items-center lg:gap-0">
                {!isLast && (
                  <>
                    <span
                      aria-hidden
                      className="absolute -bottom-8 left-6 top-12 w-px -translate-x-1/2 bg-gradient-to-b from-[#d4af37]/35 to-[#d4af37]/15 lg:hidden"
                    />
                    <span
                      aria-hidden
                      className="absolute left-[calc(50%_+_24px)] top-6 hidden h-px w-[calc(100%_-_24px)] bg-gradient-to-r from-[#d4af37]/35 to-[#d4af37]/15 lg:block"
                    />
                  </>
                )}
                <span className="pub-surface relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#d4af37]/30 font-display text-sm font-bold tabular-nums text-[#d4af37]">
                  {step.number}
                </span>
                <div className="pt-1 lg:mt-6 lg:w-full lg:pt-0 lg:text-center">
                  <h3 className="pub-text font-display text-base font-semibold leading-snug">{step.title}</h3>
                  <p className="pub-text-2 mt-2 font-body text-sm leading-relaxed lg:text-balance">{step.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

export function Verification() {
  return (
    <section className="pub-border border-t py-12 md:py-16">
      <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-6 md:grid-cols-2 md:gap-16 md:px-10">
        <div>
          <p className="pub-gold font-body text-xs font-semibold uppercase tracking-[0.18em]">Подтверждённые профили</p>
          <h2 className="pub-text mt-3 font-display text-2xl font-bold leading-tight md:text-3xl">Важно знать, с кем вы встречаетесь</h2>
          <p className="pub-text-2 mt-4 font-body text-base leading-relaxed">Мы проверяем личность модели и соответствие фотографий перед публикацией профиля.</p>
          <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 font-body text-[11px] font-medium text-emerald-600 dark:text-emerald-200"
              title="Личность модели и соответствие фотографий проверены My Muse"
            >
              <BadgeCheck className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              Профиль подтверждён
            </span>
          </div>
        </div>

        <div>
          <p className="pub-text-faint font-body text-xs font-semibold uppercase tracking-[0.18em]">Что проверяем</p>
          <ul className="mt-5 flex flex-col gap-5">
            {VERIFICATION_CHECKS.map(({ Icon, title, text }) => (
              <li key={title} className="flex items-start gap-4">
                <span
                  className="pub-border pub-tile pub-gold mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border"
                  aria-hidden
                >
                  <Icon className="h-5 w-5" strokeWidth={1.6} />
                </span>
                <div>
                  <p className="pub-text font-display text-sm font-semibold">{title}</p>
                  <p className="pub-text-muted mt-1 font-body text-sm leading-relaxed">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function Support() {
  return (
    <section id="support" className="pub-border scroll-mt-24 border-t py-12 md:py-16">
      <div className="mx-auto max-w-[1200px] px-6 md:px-10">
        <div className="pub-card flex flex-col gap-6 rounded-xl p-6 md:flex-row md:items-center md:justify-between md:p-8">
          <div className="max-w-2xl">
            <p className="pub-gold font-body text-xs font-semibold uppercase tracking-[0.18em]">Поддержка My Muse</p>
            <h2 className="pub-text mt-3 font-display text-2xl font-bold leading-tight md:text-3xl">Остались вопросы?</h2>
            <p className="pub-text-2 mt-3 font-body text-sm leading-relaxed">Обратитесь в поддержку — поможем с выбором модели, верификацией или размещением анкеты.</p>
          </div>
          <Link href="/contacts" className="btn-primary shrink-0 justify-center self-start md:self-auto">Связаться с поддержкой</Link>
        </div>
      </div>
    </section>
  );
}

const FAQ_ITEMS = [
  {
    question: 'Нужно ли регистрироваться, чтобы посмотреть моделей?',
    answer: 'Нет, каталог, анкеты и контакты моделей доступны без регистрации. Авторизация нужна только для переписки в чате на сайте.',
  },
  {
    question: 'Как связаться с выбранной моделью?',
    answer: 'Откройте анкету и нажмите «Показать телефон», чтобы позвонить, или напишите модели в Telegram. Также доступен чат на сайте после входа в аккаунт.',
  },
  {
    question: 'Как модели разместить свою анкету?',
    answer: 'Нажмите «Разместить анкету» на главной или откройте регистрацию на странице входа, заполните анкету по шагам и пройдите верификацию. После проверки модератором анкета станет видна в каталоге.',
  },
  {
    question: 'Что означает «Профиль подтверждён»?',
    answer: 'Это значит, что проверка профиля и материалов модели пройдена перед публикацией.',
  },
  {
    question: 'Что делать, если возникло разногласие?',
    answer: 'Обратитесь в поддержку My Muse через чат на сайте или форму обращения — мы проверим анкету и поможем разобраться в ситуации.',
  },
];

export function HomeFAQ() {
  return (
    <section id="faq" className="pub-border scroll-mt-24 border-t py-12 md:py-16">
      <div className="mx-auto max-w-[900px] px-6 md:px-10">
        <div className="mb-8 text-center md:mb-10">
          <p className="pub-gold font-body text-xs font-semibold uppercase tracking-[0.18em]">Вопросы и ответы</p>
          <h2 className="pub-text mt-3 font-display text-3xl font-bold leading-tight md:text-4xl">Часто задаваемые вопросы</h2>
        </div>
        <div className="pub-border divide-y divide-[var(--pub-border)] border-y">
          {FAQ_ITEMS.map((item) => (
            <FaqItem key={item.question} question={item.question} answer={item.answer} />
          ))}
        </div>
      </div>
    </section>
  );
}
