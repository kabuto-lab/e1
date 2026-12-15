'use client';

import { ArrowRight } from 'lucide-react';
import { FaqItem } from '@/components/FaqItem';
import { openSupportChat } from '@/lib/support-chat-api';
import { MAIN_SECTION_BODY_CLASS, MAIN_SECTION_CLASS, MAIN_SECTION_TITLE_CLASS } from './mainSectionClasses';

/** Основной режим: частые вопросы моделей о размещении и верификации. */
const FAQ_ITEMS = [
    {
        question: 'Кто видит мой номер телефона?',
        answer:
            'Номер не отображается в открытом коде страницы и каталоге. Посетитель видит его только после нажатия кнопки «Показать телефон» в вашей анкете. Если вы не хотите показывать телефон, оставьте поле пустым — клиенты смогут написать в Telegram или чат на сайте.',
    },
    {
        question: 'Сколько занимает проверка анкеты?',
        answer:
            'После загрузки фотографий и материалов верификации модератор проверяет анкету. Пока проверка не пройдена, анкета сохраняется как черновик и не видна в каталоге. Статус проверки всегда виден вверху раздела «Профиль».',
    },
    {
        question: 'Как изменить город, цены или программы?',
        answer:
            'Все разделы анкеты редактируются в кабинете модели по шагам: город и параметры — на шаге «Параметры», стоимость — на шаге «Расценки», состав программ — на шаге «Программы».',
    },
    {
        question: 'Что делать при разногласиях с клиентом?',
        answer:
            'Напишите в поддержку My Muse и опишите ситуацию. Мы проверим обстоятельства и при необходимости ограничим доступ нарушителя к платформе.',
    },
];

export const MainFaq = () => (
    <section className={MAIN_SECTION_CLASS}>
        <h2 className={MAIN_SECTION_TITLE_CLASS}>Частые вопросы моделей</h2>

        <div className={`grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-14 ${MAIN_SECTION_BODY_CLASS}`}>
            <div className="divide-y divide-[var(--pub-border)] border-y border-[var(--pub-border)]">
                {FAQ_ITEMS.map((item) => (
                    <FaqItem key={item.question} question={item.question} answer={item.answer} />
                ))}
            </div>

            <div className="lg:border-l lg:border-[var(--pub-border)] lg:pl-10">
                <p className="pub-text-2 font-body text-base">Остались вопросы?</p>
                <button
                    type="button"
                    onClick={openSupportChat}
                    className="pub-gold pub-hover-text-gold mt-3 inline-flex items-center gap-2 font-body text-sm font-medium underline-offset-4 transition-colors hover:underline"
                >
                    Связаться с поддержкой
                    <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden />
                </button>
            </div>
        </div>
    </section>
);
