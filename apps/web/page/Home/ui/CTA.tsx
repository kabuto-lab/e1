'use client';

import { useMassageMode } from '@/hooks/useMassageMode';
import Link from 'next/link';

export const CTA = () => {
    const isMassage = useMassageMode();

    return (
        <section className="pub-border relative border-t py-12 md:py-16">
            <div className="mx-auto max-w-[800px] px-6 text-center md:px-10">
                <h2 className={`font-display text-3xl font-bold leading-tight md:text-4xl ${isMassage.enabled ? 'text-white' : 'pub-text'}`}>
                    {isMassage.enabled ? 'Готовы начать?' : 'Выберите модель в своём городе'}
                </h2>
                <p className={`mx-auto mb-8 mt-4 max-w-2xl font-body text-base leading-relaxed md:text-lg ${isMassage.enabled ? 'text-white/60' : 'pub-text-2'}`}>
                    {isMassage.enabled
                        ? 'Выберите мастера и забронируйте программу всего за несколько минут.'
                        : 'Каталог и контакты моделей открыты без регистрации. А если вы модель — создайте аккаунт и разместите свою анкету.'}
                </p>
                <div className="flex flex-wrap justify-center gap-4">
                    {isMassage.enabled ? (
                        <>
                            <Link href="/#catalog" className="site-header-cta-enter !px-8 !py-3.5">
                                <span className="site-header-cta-enter__label">Выбрать мастера</span>
                            </Link>
                            <Link href="/#catalog" className="btn-secondary btn-hero-frosted-secondary">Мастера</Link>
                        </>
                    ) : (
                        <>
                            <Link href="/#catalog" className="site-header-cta-enter !px-8 !py-3.5">
                                <span className="site-header-cta-enter__label">Открыть каталог</span>
                            </Link>
                            {/* Тот же .btn-secondary, что у кнопок в карточках и в финальном CTA страницы «Для моделей». */}
                            <Link href="/login?tab=register" className="btn-secondary">
                                <span className="site-header-cta-enter__label !text-[13px]">Разместить анкету</span>
                            </Link>
                        </>
                    )}
                </div>
            </div>
        </section>
    );
};
