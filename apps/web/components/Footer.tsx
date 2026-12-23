'use client';

import Link from 'next/link';
import Logo from '@/components/Logo';
import { useAuthOrGuest } from '@/components/AuthProvider';
import { useMassageMode } from '@/hooks/useMassageMode';
import { openSupportChat } from '@/lib/support-chat-api';
import { mskCurrentYear } from '@/lib/format-date';

interface FooterProps {
  variant?: 'default' | 'home';
}

export function Footer({ variant = 'default' }: FooterProps) {
  const isMassageMode = useMassageMode();
  const { privateAreaHref, privateAreaLabel } = useAuthOrGuest();
  const isMainHome = variant === 'home' && !isMassageMode.enabled;

  if (isMainHome) {
    return (
      <footer className="pub-border border-t py-10 md:py-12">
        <div className="mx-auto max-w-[1200px] px-6 md:px-10">
          <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
            <div>
              <Logo className="text-xl" />
              <p className="pub-text-muted mt-2 font-body text-sm">Проверенные анкеты моделей в Москве, Петербурге и Сочи</p>
              <div className="pub-text-muted mt-4 flex flex-col gap-1.5 font-body text-sm">
                <button type="button" onClick={openSupportChat} className="w-fit text-left transition-colors hover:text-[#d4af37]">
                  Написать в поддержку в чате на сайте
                </button>
              </div>
            </div>

            <div className="flex gap-8 sm:gap-12 md:gap-16">
              <nav aria-label="Навигация в подвале" className="pub-text-2 flex flex-col items-start gap-2.5 font-body text-sm">
                <Link href="/#catalog" className="transition-colors hover:text-[#d4af37]">Каталог</Link>
                <Link href="/for-models" className="transition-colors hover:text-[#d4af37]">Для моделей</Link>
                <Link href="/articles" className="transition-colors hover:text-[#d4af37]">Статьи</Link>
                <Link href="/help" className="transition-colors hover:text-[#d4af37]">FAQ</Link>
                <button type="button" onClick={openSupportChat} className="transition-colors hover:text-[#d4af37]">Поддержка</button>
              </nav>
              {/* Документы открываются для чтения в браузере: без download и в новой вкладке,
                  сервер отдаёт их с Content-Disposition: inline (см. next.config.js). */}
              <nav aria-label="Юридические документы" className="pub-text-2 flex flex-col items-start gap-2.5 font-body text-sm">
                <a href="/legal/oferta.pdf" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-[#d4af37]">Публичная оферта</a>
                <a href="/legal/privacy-policy.pdf" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-[#d4af37]">Политика конфиденциальности</a>
                <a href="/legal/pd-consent.pdf" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-[#d4af37]">Согласие на обработку данных</a>
              </nav>
            </div>
          </div>

          <div className="pub-border pub-text-faint mt-10 border-t pt-5 font-body text-xs">
            © {mskCurrentYear()} My Muse
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className="pub-border border-t py-6">
      <div className="mx-auto max-w-[1200px] px-6 md:px-10">
        <div className="grid justify-items-center gap-6 text-center md:grid-cols-[1fr_auto_1fr] md:items-end md:justify-items-stretch md:text-left">
          <div>
            <Logo className="text-xl" />
            <p className="pub-text-muted mt-1 font-body text-xs">
              Каталог проверенных анкет моделей
            </p>
          </div>
          <nav className="pub-text-muted flex items-center gap-6 font-body text-xs">
            <Link href="/#catalog" className="transition-colors hover:text-[#d4af37]">
                {isMassageMode.enabled ? "Мастера" : "Каталог"}
            </Link>
            <Link href="/articles" className="transition-colors hover:text-[#d4af37]">Статьи</Link>
            <button type="button" onClick={openSupportChat} className="transition-colors hover:text-[#d4af37]">Поддержка</button>
            <Link href={privateAreaHref} className="transition-colors hover:text-[#d4af37]">
              {privateAreaLabel}
            </Link>
          </nav>
          <p className="pub-text-faint font-body text-xs md:text-right">
            &copy; {mskCurrentYear()} My Muse
          </p>
        </div>
        <div className="pub-border pub-text-faint mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t pt-6 font-body text-[11px]">
          <a href="/legal/oferta.pdf" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-[#d4af37]">
            Публичная оферта
          </a>
          <a href="/legal/privacy-policy.pdf" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-[#d4af37]">
            Политика обработки персональных данных
          </a>
          <a href="/legal/pd-consent.pdf" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-[#d4af37]">
            Согласие на обработку персональных данных
          </a>
        </div>
        <div className="pub-text-faint mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 font-body text-[11px]">
          <button type="button" onClick={openSupportChat} className="transition-colors hover:text-[#d4af37]">
            Написать в поддержку в чате на сайте
          </button>
        </div>
      </div>
    </footer>
  );
}
