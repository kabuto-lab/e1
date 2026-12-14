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
    <section className="rounded-2xl mc-card p-6">
      <header className="mb-5 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4af37]/10 mc-gold">
            <LogOut className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold mc-text">Сессии</h2>
            <p className="font-body text-xs mc-text-muted">
              Управление активными входами в аккаунт на этом и других устройствах.
            </p>
          </div>
        </div>
      </header>

      <div className="space-y-3 border-b mc-border pb-4 flex justify-between max-[760px]:flex-col">
        <div className="flex flex-col">
          <p className="font-bold mc-text">Выйти из этого устройства</p>
          <p className="font-body text-xs mc-text-muted">Завершает только текущий вход, остальные устройства не затронет.</p>
        </div>
        <button
          type="button"
          className="min-h-[42px] rounded-lg border mc-border px-4 py-2.5 font-body text-sm mc-text-muted transition-colors mc-hover-gold mc-hover-gold-text"
          onClick={() => logout()}
        >
          Выйти из аккаунта
        </button>
      </div>

      <div className="space-y-3 pt-4 flex justify-between max-[760px]:flex-col">
        <div className="flex flex-col">
          <p className="font-bold mc-text">Выйти на всех устройствах</p>
          <p className="font-body text-xs mc-text-muted">Завершит вход везде, включая это устройство. Понадобится войти заново.</p>
        </div>
        <button
          type="button"
          className="min-h-[42px] min-w-[207px] flex items-center justify-center rounded-lg border mc-border px-4 py-2.5 font-body text-sm mc-text-muted transition-colors mc-hover-gold mc-hover-gold-text"
          onClick={() => handleLogoutAll()}
          disabled={isLoading}
        >
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Выйти со всех устройств'}
        </button>
      </div>

      {errorMessage ? (
        <p className="mt-2.5 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 font-body text-xs mc-err">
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
    <section className="rounded-2xl mc-card p-6">
      <header className="mb-5 flex items-start gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4af37]/10 mc-gold">
          <KeyRound className="h-5 w-5" />
        </div>
        <div>
          <h2 className="font-display text-lg font-semibold mc-text">Код восстановления</h2>
          <p className="font-body text-xs mc-text-muted">
            Понадобится, если забудете пароль. Показывается только один раз при выпуске.
          </p>
        </div>
      </header>

      {newCode ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-[#d4af37]/20 mc-pill py-3 text-center font-mono text-lg tracking-[0.1em] mc-gold">
            {newCode}
          </div>
          <div className="flex gap-2 max-[540px]:flex-col">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(newCode).catch(() => {});
                setCopied(true);
              }}
              className="min-h-[42px] flex-1 rounded-lg border mc-border px-4 py-2.5 font-body text-sm mc-text-2 transition-all hover:mc-border-strong"
            >
              {copied ? 'Скопировано' : 'Скопировать код'}
            </button>
            <button
              type="button"
              onClick={() => { setNewCode(null); setCopied(false); }}
              className="min-h-[42px] flex-1 rounded-lg border mc-border px-4 py-2.5 font-body text-sm mc-text-muted transition-all mc-hover-gold mc-hover-gold-text"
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
              className="min-h-[42px] min-w-[180px] flex items-center justify-center rounded-lg border mc-border px-4 py-2.5 font-body text-sm mc-text-muted transition-colors mc-hover-gold mc-hover-gold-text disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Перевыпустить код'}
            </button>
          </div>
          <p className="font-body text-xs mc-text-faint">
            Старый код перестанет действовать сразу после перевыпуска нового.
          </p>
        </div>
      )}

      {errorMessage ? (
        <p className="mt-2.5 rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-2 font-body text-xs mc-err">
          {errorMessage}
        </p>
      ) : null}
    </section>
  );
}
