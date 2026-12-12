'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ymGoal } from '@/lib/metrika';
import { MAIN_SECTION_CLASS } from './mainSectionClasses';

/** Основной режим: регистрация доступна только моделям. */
export const MainAccounts = () => (
    <section className={MAIN_SECTION_CLASS}>
        <article className="grid overflow-hidden rounded-2xl border border-white/[0.06] bg-[#141414] transition-colors duration-300 hover:border-[#d4af37]/25 md:grid-cols-2">
            <div className="relative aspect-[4/3] overflow-hidden bg-[#0f0f0f] sm:aspect-[3/2] md:aspect-auto md:min-h-[320px]">
                <Image
                    src="/images/models/magnific_generate-a-verification-s_rgJ2WL5xtc.jpg"
                    alt="Анкета модели в My Muse"
                    fill
                    sizes="(max-width: 767px) 100vw, 50vw"
                    className="object-cover"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
            </div>

            <div className="flex flex-col justify-center gap-3 p-6 md:p-10">
                <span className="font-body text-xs font-semibold uppercase tracking-[0.2em] text-[#d4af37]">Аккаунт модели</span>
                <h3 className="font-display text-2xl font-bold text-white">Своя анкета в проверенном каталоге</h3>
                <p className="font-body text-base leading-relaxed text-white/55">
                    Заполните профиль по шагам, пройдите верификацию и получайте сообщения и звонки напрямую от клиентов — без посредников.
                </p>

                <Link
                    href="/login?tab=register"
                    onClick={() => ymGoal('register_cta_click', { role: 'model', section: 'accounts' })}
                    className="btn-primary mt-4 inline-flex w-fit justify-center max-[610px]:w-full"
                >
                    <span className="site-header-cta-enter__label !text-[13px]">Создать анкету</span>
                </Link>
            </div>
        </article>
    </section>
);
