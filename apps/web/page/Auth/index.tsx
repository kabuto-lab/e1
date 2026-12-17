"use client";

import { useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { AuthCard } from "./ui/AuthCard";

export const Auth = () => {
    const searchParams = useSearchParams();
    const initialTab = searchParams.get('tab') === 'login' ? 'login' : 'register';
    const redirectTo = searchParams.get('redirect');

    return (
        <main className="flex flex-1 items-center justify-center px-4 py-6 sm:px-6 sm:py-8">
            <div className="grid w-full max-w-4xl items-center gap-8 lg:grid-cols-[1fr_1.05fr] lg:gap-12">
                {/* Брендовый блок — как на главной */}
                <div className="hidden lg:block">
                    <p className="font-body text-[11px] font-semibold uppercase tracking-[0.18em] pub-gold">
                        Для моделей · 18+
                    </p>
                    <h2 className="mt-3 font-display text-3xl font-semibold leading-tight pub-text">
                        Разместите анкету на <span className="pub-gold">My Muse</span>
                    </h2>
                    <p className="mt-3 font-body text-sm leading-relaxed pub-text-2">
                        Создайте личный кабинет, заполните анкету по шагам и пройдите проверку — после модерации вы сможете оплатить размещение и выйти в каталог.
                    </p>
                    <ul className="mt-6 space-y-3.5">
                        {[
                            'Бесплатная регистрация и модерация анкеты',
                            'Верификация фото и видео — защита от фейков',
                            'Показ в каталоге вашего города в оплаченные дни («В смене»)',
                        ].map((text) => (
                            <li key={text} className="flex items-start gap-3 font-body text-sm pub-text-2">
                                <span className="pub-note mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                                    <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden />
                                </span>
                                {text}
                            </li>
                        ))}
                    </ul>
                </div>

                <AuthCard initialTab={initialTab} redirectTo={redirectTo} />
            </div>
        </main>
    )
};
