'use client';

import Image from 'next/image';
import Link from 'next/link';
import { ymGoal } from '@/lib/metrika';
import { MAIN_SECTION_CLASS } from './mainSectionClasses';

/** Основной режим: регистрация доступна только моделям. */
export const MainAccounts = () => (
    <section className={MAIN_SECTION_CLASS}>
        <article className="pub-card pub-hover-gold grid overflow-hidden rounded-[24px] transition-colors duration-300 md:grid-cols-2">
            <div className="pub-surface-2 relative aspect-[4/5] overflow-hidden sm:aspect-[4/3] md:aspect-auto md:min-h-[340px]">
                <Image
                    src="/images/models/magnific_generate-a-verification-s_rgJ2WL5xtc.jpg"
                    alt="Анкета модели в My Muse"
                    fill
                    sizes="(max-width: 767px) 100vw, 50vw"
                    className="object-cover object-top"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
            </div>

            <div className="flex flex-col justify-center gap-3 p-6 md:p-10">
                <span className="pub-gold font-body text-xs font-semibold uppercase tracking-[0.2em]">Аккаунт модели</span>
                <h3 className="pub-text font-display text-2xl font-bold">Своя анкета в проверенном каталоге</h3>
                <p className="pub-text-2 font-body text-base leading-relaxed">
                    Заполните профиль по шагам, пройдите верификацию и получайте сообщения и звонки напрямую от клиентов — без посредников.
                </p>

                <Link
                    href="#register"
                    onClick={() => ymGoal('register_cta_click', { role: 'model', section: 'accounts' })}
                    className="pub-btn-primary mt-4 inline-flex w-fit px-6 py-3 text-sm max-[610px]:w-full"
                >
                    Создать анкету
                </Link>
            </div>
        </article>
    </section>
);
