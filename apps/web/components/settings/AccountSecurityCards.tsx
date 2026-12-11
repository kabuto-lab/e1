'use client';

import { useState } from 'react';
import { Loader2, LogOut, KeyRound } from 'lucide-react';
import { api } from '@/lib/api-client';
import { useAuth } from '@/components/AuthProvider';

export function SessionCard() {
  const { logout } = useAuth();
  const [isLoading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleLogoutAll = async () => {
    setLoading(true);
    try {
      await api.logoutAllDevices();
      logout();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Не удалось выполнить выход');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-2xl border border-white/[0.06] bg-[#141414]/80 p-6">
      <header className="mb-5 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4af37]/10 text-[#d4af37]">
            <LogOut className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Сессии</h2>
            <p className="font-body text-xs text-white/40">
              Управление активными входами в аккаунт на этом и других устройствах.
            </p>
          </div>
        </div>
      </header>

      <div className="space-y-3 border-b border-white/[0.06] pb-4 flex justify-between max-[760px]:flex-col">
        <div className="flex flex-col">
          <p className="font-bold text-white">Выйти из этого устройства</p>
          <p className="font-body text-xs text-white/40">Завершает только текущий вход, остальные устройства не затронет.</p>
        </div>
        <button
          type="button"
          className="min-h-[42px] rounded-lg border border-white/[0.08] px-4 py-2.5 font-body text-sm text-white/50 transition-colors hover:border-[#d4af37]/30 hover:text-[#d4af37]"
          onClick={() => logout()}
        >
          Выйти из аккаунта
        </button>
      </div>

      <div className="space-y-3 pt-4 flex justify-between max-[760px]:flex-col">
        <div className="flex flex-col">
          <p className="font-bold text-white">Выйти на всех устройствах</p>
          <p className="font-body text-xs text-white/40">Завершит вход везде, включая это устройство. Понадобится войти заново.</p>
        </div>
        <button
          type="button"
          className="min-h-[42px] min-w-[207px] flex items-center justify-center rounded-lg border border-white/[0.08] px-4 py-2.5 font-body text-sm text-white/50 transition-colors hover:border-[#d4af37]/30 hover:text-[#d4af37]"
          onClick={() => handleLogoutAll()}
          disabled={isLoading}
        >
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Выйти со всех устройств'}
        </button>
      </div>

      {errorMessage ? (
        <p className="mt-2.5 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 font-body text-xs text-red-300">
          {errorMessage}
        </p>
      ) : null}
    </section>
  );
}

export function RecoveryCodeCard() {
  const [password, setPassword] = useState('');
  const [newCode, setNewCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [isLoading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleRegenerate = async () => {
    if (!password.trim() || isLoading) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const { recoveryCode } = await api.regenerateRecoveryCode(password.trim());
      setNewCode(recoveryCode);
      setPassword('');
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Не удалось перевыпустить код');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-2xl border border-white/[0.06] bg-[#141414]/80 p-6">
      <header className="mb-5 flex items-start gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4af37]/10 text-[#d4af37]">
          <KeyRound className="h-5 w-5" />
        </div>
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Код восстановления</h2>
          <p className="font-body text-xs text-white/40">
            Понадобится, если забудете пароль. Показывается только один раз при выпуске.
          </p>
        </div>
      </header>

      {newCode ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-[#d4af37]/20 bg-white/[0.03] py-3 text-center font-mono text-lg tracking-[0.1em] text-[#d4af37]">
            {newCode}
          </div>
          <div className="flex gap-2 max-[540px]:flex-col">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(newCode).catch(() => {});
                setCopied(true);
              }}
              className="min-h-[42px] flex-1 rounded-lg border border-white/[0.08] px-4 py-2.5 font-body text-sm text-white/70 transition-all hover:border-white/20"
            >
              {copied ? 'Скопировано' : 'Скопировать код'}
            </button>
            <button
              type="button"
              onClick={() => { setNewCode(null); setCopied(false); }}
              className="min-h-[42px] flex-1 rounded-lg border border-white/[0.08] px-4 py-2.5 font-body text-sm text-white/50 transition-all hover:border-[#d4af37]/30 hover:text-[#d4af37]"
            >
              Готово
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex gap-2 max-[540px]:flex-col">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Текущий пароль для подтверждения"
              className="input flex-1"
            />
            <button
              type="button"
              disabled={!password.trim() || isLoading}
              onClick={handleRegenerate}
              className="min-h-[42px] min-w-[180px] flex items-center justify-center rounded-lg border border-white/[0.08] px-4 py-2.5 font-body text-sm text-white/50 transition-colors hover:border-[#d4af37]/30 hover:text-[#d4af37] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Перевыпустить код'}
            </button>
          </div>
          <p className="font-body text-xs text-white/30">
            Старый код перестанет действовать сразу после перевыпуска нового.
          </p>
        </div>
      )}

      {errorMessage ? (
        <p className="mt-2.5 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 font-body text-xs text-red-300">
          {errorMessage}
        </p>
      ) : null}
    </section>
  );
}
