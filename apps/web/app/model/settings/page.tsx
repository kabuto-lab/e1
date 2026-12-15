'use client';

import { useRouter } from 'next/navigation';
import { MessageSquare } from 'lucide-react';
import { RecoveryCodeCard, SessionCard } from '@/components/settings/AccountSecurityCards';

export default function ModelSettingsPage() {
  const router = useRouter();

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold mc-text">Настройки</h1>
        <p className="mt-1 font-body text-sm mc-text-faint">Безопасность аккаунта и поддержка.</p>
      </div>

      <section className="rounded-2xl mc-card p-6">
        <header className="mb-4 flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4af37]/10 mc-gold">
            <MessageSquare className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold mc-text">Поддержка My Muse</h2>
            <p className="font-body text-xs mc-text-muted">
              Вопросы по анкете, верификации или работе каталога — откроется диалог с администрацией в разделе «Сообщения».
            </p>
          </div>
        </header>
        <button
          type="button"
          onClick={() => router.push('/model/messages?support=admin')}
          className="inline-flex items-center gap-2 rounded-lg bg-[#d4af37] px-5 py-2.5 font-body text-sm font-medium text-black transition-colors hover:bg-[#c49a2b]"
        >
          <MessageSquare className="h-4 w-4" />
          Написать администрации
        </button>
      </section>

      <SessionCard />
      <RecoveryCodeCard />
    </div>
  );
}
