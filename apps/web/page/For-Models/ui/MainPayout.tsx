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
        text: 'Оплатите пакет на 3, 7 или 30 дней напрямую через Т-Банк — в эти дни анкета будет «В смене» и клиенты свяжутся с вами напрямую',
    },
];

export const MainPayout = () => (
    <section className={MAIN_SECTION_CLASS}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
            <h2 className={MAIN_SECTION_TITLE_CLASS}>Как начать работу</h2>
            <p className="pub-text-muted font-body text-sm lg:pb-2">Проверенные анкеты · Прямая связь · Гибкие тарифы</p>
        </div>

        <div className={`grid w-full gap-4 md:grid-cols-3 md:gap-6 ${MAIN_SECTION_BODY_CLASS}`}>
            {STEPS.map(({ step, title, text }) => (
                <div
                    key={step}
                    className="pub-card pub-hover-gold flex items-start gap-4 rounded-[20px] p-5 transition-colors md:flex-col md:gap-5 md:p-7"
                >
                    <div className="pub-note flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-display text-base font-bold">
                        {step}
                    </div>
                    <div className="flex flex-col gap-2">
                        <h3 className="pub-text font-display text-lg font-bold md:text-xl">{title}</h3>
                        <p className="pub-text-2 font-body text-sm leading-relaxed md:text-base">{text}</p>
                    </div>
                </div>
            ))}
        </div>
    </section>
);
