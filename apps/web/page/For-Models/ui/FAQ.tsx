import { FC } from "react";

interface IFaqItemProps {
    question: string;
    answer: string;
    last?: boolean;
}

const FaqItem = ({ question, answer, last }: IFaqItemProps) => (
    <div className={`py-6 flex flex-col gap-2 ${last ? "" : "border-b border-white/[0.06]"}`}>
        <p className="font-body text-lg font-semibold text-white">{question}</p>
        <p className="font-body text-base text-white/50">{answer}</p>
    </div>
)

interface IProps {
    mode: 'main' | 'massage';
}

export const FAQ: FC<IProps> = ({ mode }) => {
    const isMassageMode = mode === 'massage';

    return (
        <div className="flex flex-col gap-12 py-24">
            <div className="w-full text-center flex flex-col gap-3">
                <span className="text-[#d4af37] font-body text-xs font-semibold uppercase tracking-[0.2em]">
                    Вопросы
                </span>

                <h2 className="font-display text-3xl md:text-5xl font-extrabold mt-3 mb-5">
                    Коротко о главном
                </h2>
            </div>

            <div className="mx-auto flex w-full max-w-[760px] flex-col">
                <FaqItem
                    question="Сколько стоит размещение?"
                    answer={isMassageMode
                        ? 'Зависит от выбранных дней или часов показа — точная стоимость видна в кабинете перед оплатой.'
                        : 'Пакеты прямой оплаты: 3 дня — 225 ₽, 7 дней — 450 ₽ или 30 дней — 1 650 ₽.'}
                />
                <FaqItem question="Есть ли комиссия с встреч или обращений?" answer="Нет, комиссии с обращений и встреч нет." />
                <FaqItem
                    question={isMassageMode ? 'Можно ли студии/администратору добавить несколько мастеров?' : 'Можно ли менеджеру добавить несколько моделей?'}
                    answer="Да."
                />
                <FaqItem
                    question="Как клиенты связываются со мной?"
                    answer="Напрямую через личные Telegram, MAX или WhatsApp: в оплаченный день в анкете открываются кнопки мессенджеров с готовым приветствием."
                    last
                />
            </div>
        </div>
    )
}
