import {
    MAIN_SECTION_BODY_CLASS,
    MAIN_SECTION_CLASS,
    MAIN_SECTION_TITLE_CLASS,
} from './mainSectionClasses';

/** Основной режим: три шага от регистрации до первых обращений клиентов. */
const STEPS = [
    {
        step: 1,
        title: 'Создайте анкету',
        text: 'Зарегистрируйтесь как модель и заполните профиль по шагам: фото, параметры, город и программы',
    },
    {
        step: 2,
        title: 'Пройдите верификацию',
        text: 'Подтвердите личность и фотографии — после проверки анкета появится в каталоге вашего города',
    },
    {
        step: 3,
        title: 'Выберите показ и получайте обращения',
        text: 'Оплатите дни или часы показа с баланса — клиенты увидят анкету и свяжутся с вами напрямую',
    },
];

export const MainPayout = () => (
    <section className={MAIN_SECTION_CLASS}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
            <h2 className={MAIN_SECTION_TITLE_CLASS}>Как начать работу</h2>
            <p className="font-body text-sm text-white/45 lg:pb-2">Проверенные анкеты · Прямая связь · Гибкие тарифы</p>
        </div>

        <div className={`relative grid w-full gap-10 md:grid-cols-3 md:gap-8 ${MAIN_SECTION_BODY_CLASS}`}>
            {STEPS.map(({ step, title, text }, index) => {
                const isLast = index === STEPS.length - 1;
                return (
                    <div
                        key={step}
                        className="relative z-[1] flex items-start gap-4 md:flex-col md:items-center md:gap-6 md:text-center"
                    >
                        {!isLast ? (
                            <>
                                <span
                                    aria-hidden
                                    className="absolute bottom-[-40px] left-[23px] top-[46px] w-px bg-[#d4af37]/20 md:hidden"
                                />
                                <span
                                    aria-hidden
                                    className="absolute left-[calc(50%_+_23px)] right-[calc(-50%_-_9px)] top-[23px] hidden h-px bg-[#d4af37]/20 md:block"
                                />
                            </>
                        ) : null}

                        <div className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full border border-[#d4af37]/30 bg-[#141414] font-display text-base font-bold text-[#d4af37]">
                            {step}
                        </div>
                        <div className="flex flex-col gap-2">
                            <h3 className="font-display text-lg font-bold text-white md:text-xl">{title}</h3>
                            <p className="max-w-[320px] font-body text-base leading-relaxed text-white/60 md:mx-auto">{text}</p>
                        </div>
                    </div>
                );
            })}
        </div>
    </section>
);
