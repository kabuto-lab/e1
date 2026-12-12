'use client';

import { MessageSquare } from 'lucide-react';
import { RecoveryCodeCard, SessionCard } from '@/components/settings/AccountSecurityCards';
import { openSupportChat } from '@/lib/support-chat-api';

export default function ModelSettingsPage() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Настройки</h1>
        <p className="mt-1 font-body text-sm text-white/35">Безопасность аккаунта и поддержка.</p>
      </div>

      <section className="rounded-2xl border border-white/[0.06] bg-[#141414]/80 p-6">
        <header className="mb-4 flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4af37]/10 text-[#d4af37]">
            <MessageSquare className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Поддержка My Muse</h2>
            <p className="font-body text-xs text-white/40">
              Вопросы по анкете, верификации или работе каталога — оператор ответит прямо в чате на сайте.
            </p>
          </div>
        </header>
        <button
          type="button"
          onClick={openSupportChat}
          className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 font-body text-sm font-medium text-black transition-colors hover:bg-[#c49a2b]"
        >
          <MessageSquare className="h-4 w-4" />
          Написать в поддержку
        </button>
      </section>

      <SessionCard />
      <RecoveryCodeCard />
    </div>
  );
}
