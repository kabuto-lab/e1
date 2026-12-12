import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { FaqItem } from '@/components/FaqItem';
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
            <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
                {FAQ_ITEMS.map((item) => (
                    <FaqItem key={item.question} question={item.question} answer={item.answer} />
                ))}
            </div>

            <div className="lg:border-l lg:border-white/[0.08] lg:pl-10">
                <p className="font-body text-base text-white/70">Остались вопросы?</p>
                <Link
                    href="/contacts"
                    className="mt-3 inline-flex items-center gap-2 font-body text-sm font-medium text-[#d4af37] underline-offset-4 hover:underline"
                >
                    Связаться с поддержкой
                    <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden />
                </Link>
            </div>
        </div>
    </section>
);
