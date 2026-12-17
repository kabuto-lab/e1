'use client';

import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { AuthCard } from '@/page/Auth/ui/AuthCard';
import { MAIN_FULL_BLEED_GUTTER_CLASS, MAIN_SECTION_CLASS } from './mainSectionClasses';

/** Основной режим: финальный блок с формой регистрации/входа модели прямо на странице. */
export const MainFinalCta = () => (
    <section
        id="register"
        className={`pub-status-strip relative w-full scroll-mt-24 overflow-hidden ${MAIN_SECTION_CLASS}`}
    >
        <div className={`relative mx-auto grid w-full max-w-[1080px] items-center gap-8 lg:grid-cols-[1fr_1.05fr] lg:gap-12 ${MAIN_FULL_BLEED_GUTTER_CLASS}`}>
            <div>
                <p className="pub-gold font-body text-[11px] font-semibold uppercase tracking-[0.18em]">
                    Регистрация модели · 18+
                </p>
                <h2 className="pub-text mt-3 font-display text-3xl font-bold leading-tight md:text-4xl">
                    Разместите анкету в <span className="pub-gold">My Muse</span>
                </h2>
                <p className="pub-text-2 mt-3 font-body text-base leading-relaxed">
                    Заполните короткую форму — после регистрации откроется пошаговый мастер анкеты.
                    Уже есть аккаунт? Переключитесь на вкладку «Вход».
                </p>
                <ul className="mt-6 space-y-3">
                    {[
                        'Регистрация и проверка анкеты бесплатны',
                        'Оплачивается только выбранный показ: пакеты 3, 7 или 30 дней напрямую через Т-Банк',
                        'Будущие оплаченные дни можно бесплатно перенести до их начала',
                    ].map((text) => (
                        <li key={text} className="pub-text-2 flex items-start gap-3 font-body text-sm">
                            <span className="pub-note mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                                <Check className="h-3 w-3" strokeWidth={2.5} aria-hidden />
                            </span>
                            {text}
                        </li>
                    ))}
                </ul>
                <Link
                    href="/#catalog"
                    className="pub-gold pub-hover-text-gold mt-6 inline-flex items-center gap-2 font-body text-sm font-medium underline-offset-4 transition-colors hover:underline"
                >
                    Посмотреть каталог
                    <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden />
                </Link>
            </div>

            <div className="order-first lg:order-last">
                <AuthCard initialTab="register" />
            </div>
        </div>
    </section>
);
