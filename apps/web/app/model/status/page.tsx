'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api-client';
import { AlertCircle, Loader2, WifiOff, Zap, Radio, Clock } from 'lucide-react';
import { DatePickerDropdown } from '@/components/DatePickerDropdown';
import { TimePickerDropdown } from '@/components/TimePickerDropdown';
import { ModelProfile } from '@/types/model';
import { AVAILABILITY_LABEL, AvailabilityStatus } from '@/lib/availability';

const STATUSES: {
  value: AvailabilityStatus;
  label: string;
  desc: string;
  Icon: React.ElementType;
  color: string;
  ring: string;
  bg: string;
  iconColor: string;
}[] = [
  {
    value: 'online',
    label: AVAILABILITY_LABEL.online,
    desc: 'Готова к встречам, принимаю заявки',
    Icon: Zap,
    color: 'mc-ok',
    ring: 'ring-emerald-400/50',
    bg: 'border-emerald-400/25 bg-emerald-400/[0.06]',
    iconColor: 'text-emerald-400 bg-emerald-400/10',
  },
  {
    value: 'in_shift',
    label: AVAILABILITY_LABEL.in_shift,
    desc: 'Работаю, но могу ответить',
    Icon: Radio,
    color: 'mc-info',
    ring: 'ring-sky-400/50',
    bg: 'border-sky-400/25 bg-sky-400/[0.06]',
    iconColor: 'text-sky-400 bg-sky-400/10',
  },
  {
    value: 'busy',
    label: AVAILABILITY_LABEL.busy,
    desc: 'Сейчас недоступна, не беспокоить',
    Icon: Clock,
    color: 'mc-warn',
    ring: 'ring-amber-400/50',
    bg: 'border-amber-400/25 bg-amber-400/[0.06]',
    iconColor: 'text-amber-400 bg-amber-400/10',
  },
  {
    value: 'offline',
    label: AVAILABILITY_LABEL.offline,
    desc: 'Не принимаю заявки',
    Icon: WifiOff,
    color: 'mc-text-muted',
    ring: 'ring-white/20',
    bg: 'mc-border mc-pill',
    iconColor: 'mc-text-faint mc-pill',
  },
];

/** Date → { date: 'YYYY-MM-DD', time: 'HH:MM' } в локальном времени браузера. */
function splitIsoToLocalParts(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

export default function ModelStatusPage() {
  const [profile, setProfile] = useState<ModelProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<AvailabilityStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nextDate, setNextDate] = useState('');
  const [nextTime, setNextTime] = useState('');
  const [savingNextAvailable, setSavingNextAvailable] = useState(false);

  useEffect(() => {
    api.getMyModelProfile()
      .then((p) => {
        setProfile(p);
        if (p?.nextAvailableAt) {
          const { date, time } = splitIsoToLocalParts(p.nextAvailableAt);
          setNextDate(date);
          setNextTime(time);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSelect = async (status: AvailabilityStatus) => {
    if (!profile || status === profile.availabilityStatus || updating) return;
    if (profile.verificationStatus !== 'verified' && status !== 'offline') return;
    setUpdating(status);
    setError(null);
    try {
      const updated = await api.updateMyAvailability(profile.id, status);
      setProfile(updated);
      if (updated.nextAvailableAt) {
        const { date, time } = splitIsoToLocalParts(updated.nextAvailableAt);
        setNextDate(date);
        setNextTime(time);
      } else {
        setNextDate('');
        setNextTime('');
      }
    } catch (err: any) {
      setError(err.message ?? 'Не удалось обновить статус');
    } finally {
      setUpdating(null);
    }
  };

  const saveNextAvailable = async () => {
    if (!profile || savingNextAvailable || !nextDate || !nextTime) return;
    setSavingNextAvailable(true);
    setError(null);
    try {
      const iso = new Date(`${nextDate}T${nextTime}:00`).toISOString();
      const updated = await api.updateMyAvailability(profile.id, 'offline', iso);
      setProfile(updated);
    } catch (err: any) {
      setError(err.message ?? 'Не удалось сохранить время');
    } finally {
      setSavingNextAvailable(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 font-body text-sm mc-text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        Загрузка…
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex items-start gap-3 rounded-xl border mc-warn-badge p-4">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div className="font-body text-sm mc-warn">
          <p className="font-medium">Анкета не привязана к аккаунту</p>
          <p className="mt-0.5 mc-warn">Обратитесь к менеджеру.</p>
        </div>
      </div>
    );
  }

  const current = STATUSES.find((s) => s.value === profile.availabilityStatus);
  const isUnverified = profile.verificationStatus !== 'verified';

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold mc-text">Статус доступности</h1>
        <p className="mt-1 font-body text-sm mc-text-faint">
          Выберите статус — он сразу обновится в каталоге.
        </p>
      </div>

      {isUnverified && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border mc-warn-badge p-4">
          <div className="flex items-start gap-3 font-body text-sm">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 mc-warn" />
            <div>
              <p className="font-medium mc-warn">Анкета ещё не верифицирована</p>
              <p className="mt-0.5 mc-text-2">
                До прохождения верификации доступен только статус «Офлайн».
              </p>
            </div>
          </div>
          <Link href="/model#verification" className="mc-warn shrink-0 font-body text-sm font-semibold underline underline-offset-4">
            Пройти верификацию →
          </Link>
        </div>
      )}

      {/* Current status */}
      {current && (
        <div className="flex items-center gap-3">
          <span className="font-body text-sm mc-text-muted">Сейчас:</span>
          <span className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-body text-sm font-medium ${current.bg} ${current.color}`}>
            <current.Icon className="h-3.5 w-3.5" />
            {current.label}
          </span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 font-body text-sm mc-err">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Status cards */}
      <div className="grid gap-3 sm:grid-cols-2">
        {STATUSES.map((s) => {
          const isActive = profile.availabilityStatus === s.value;
          const isLoading = updating === s.value;
          const isLocked = isUnverified && s.value !== 'offline';

          return (
            <button
              key={s.value}
              type="button"
              onClick={() => handleSelect(s.value)}
              disabled={!!updating || isLocked}
              title={isLocked ? 'Доступно после верификации' : undefined}
              className={`group relative flex items-start gap-4 rounded-2xl border p-5 text-left transition-all disabled:cursor-wait ${
                isLocked ? 'opacity-35 cursor-not-allowed' : ''
              } ${
                isActive
                  ? `${s.bg} ring-2 ${s.ring}`
                  : 'mc-border mc-surface hover:mc-border-strong'
              }`}
            >
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors ${
                isActive ? s.iconColor : 'mc-pill mc-text-faint group-hover:bg-white/[0.08] group-hover:mc-text-2'
              }`}>
                {isLoading
                  ? <Loader2 className="h-5 w-5 animate-spin" />
                  : <s.Icon className="h-5 w-5" />
                }
              </div>
              <div className="min-w-0 flex-1">
                <p className={`font-display text-base font-semibold transition-colors ${
                  isActive ? s.color : 'mc-text-muted group-hover:mc-text-2'
                }`}>
                  {s.label}
                </p>
                <p className="mt-0.5 font-body text-sm mc-text-faint">{s.desc}</p>
              </div>
              {isActive && (
                <div className={`absolute right-4 top-4 h-2 w-2 rounded-full ${
                  s.value === 'online' ? 'bg-emerald-400'
                  : s.value === 'in_shift' ? 'bg-sky-400'
                  : s.value === 'busy' ? 'bg-amber-400'
                  : 'bg-white/20'
                }`} />
              )}
            </button>
          );
        })}
      </div>

      {profile.availabilityStatus === 'offline' && (
        <div className="rounded-2xl mc-card p-5">
          <p className="font-body text-sm font-medium mc-text-2">Свободна с</p>
          <p className="mt-1 font-body text-xs mc-text-faint">
            Показывается клиентам на карточке анкеты вместо статуса «Офлайн».
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="w-48">
              <DatePickerDropdown value={nextDate} onChange={setNextDate} />
            </div>
            <div className="w-48">
              <TimePickerDropdown value={nextTime} onChange={setNextTime} />
            </div>
            <button
              type="button"
              onClick={saveNextAvailable}
              disabled={savingNextAvailable || !nextDate || !nextTime}
              className="flex items-center gap-2 rounded-lg border border-[#d4af37]/30 bg-[#d4af37]/10 px-4 py-2.5 font-body text-sm font-medium mc-gold transition-colors hover:bg-[#d4af37]/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {savingNextAvailable ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Сохранить
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
