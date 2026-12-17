import { Check } from 'lucide-react';
import { MAIN_SECTION_BODY_CLASS, MAIN_SECTION_CLASS, MAIN_SECTION_TITLE_CLASS } from './mainSectionClasses';

/** Основной режим: блок «Понятные условия» — размещение и прямая связь без посредников. */
const TERMS = [
    'Оплата только за выбранные дни: пакеты 3, 7 или 30 дней',
    'Без комиссии со встречи и абонентской платы',
    'Будущие оплаченные дни можно бесплатно перенести до их начала',
    'Проверка личности и фотографий перед публикацией',
    'Прямая связь с клиентами — Telegram, MAX и WhatsApp',
    'В день показа анкета получает статус «В смене» и поднимается в каталоге',
];

export const MainTerms = () => (
    <section className={MAIN_SECTION_CLASS}>
        <h2 className={MAIN_SECTION_TITLE_CLASS}>Понятные условия</h2>

        <div className={MAIN_SECTION_BODY_CLASS}>
            <div className="pub-card rounded-[24px] p-6 sm:p-8 md:p-10">
                <div className="flex flex-wrap gap-2.5">
                    <span className="pub-note inline-flex items-center gap-2 rounded-full px-4 py-1.5 font-display text-sm font-bold">
                        Пакеты от 225 ₽ / 3 дня
                    </span>
                    <span className="pub-note inline-flex items-center gap-2 rounded-full px-4 py-1.5 font-display text-sm font-bold">
                        30 дней — 1 650 ₽
                    </span>
                </div>

                <ul className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2 md:mt-8">
                    {TERMS.map((item) => (
                        <li key={item} className="pub-text-2 flex items-start gap-3 font-body text-base md:text-lg">
                            <span className="pub-note mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                                <Check className="h-3 w-3" strokeWidth={3} />
                            </span>
                            {item}
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    </section>
);
