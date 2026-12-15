'use client';

import { useState, useRef, useCallback } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { useOutsideClose } from '@/hooks/useOutsideClose';

interface Option {
  value: string;
  label: string;
  /** Рисует разделительную линию НАД этим пунктом — для визуальной группировки опций. */
  dividerBefore?: boolean;
}

interface IProps {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  placeholder?: string;
  /** true — светлая тема wp-admin (дашборд), по умолчанию тёмная золотая тема проекта. */
  light?: boolean;
  /** Неактивный селект: не открывается, текст приглушён (например, «Город» до выбора страны). */
  disabled?: boolean;
  /**
   * Размер тёмной темы: sm — плотные панели (фильтры каталога), md — по умолчанию,
   * lg — в высоту полей форм с px-4 py-3 (форма поддержки).
   */
  size?: 'sm' | 'md' | 'lg';
  /** id кнопки — чтобы <label htmlFor> по-прежнему фокусировал поле. */
  id?: string;
  /** Публичная тема (следует за светлой/тёмной темой ОС через pub-* переменные). */
  pub?: boolean;
  /** Тема кабинета модели/клиента (.mc-*). */
  mc?: boolean;
}

const SIZE_CLS = {
  sm: { button: 'px-2.5 py-1.5 font-body text-xs', option: 'px-3 py-2 font-body text-xs', icon: 'h-3.5 w-3.5' },
  md: { button: 'px-3 py-2 text-sm', option: 'px-3.5 py-2.5 text-sm', icon: 'h-4 w-4' },
  lg: { button: 'px-4 py-3 font-body text-sm', option: 'px-4 py-2.5 font-body text-sm', icon: 'h-4 w-4' },
} as const;

/** Кастомный select — тот же паттерн/размер, что «Способ связи» на странице логина. */
export function SelectDropdown({ value, onChange, options, placeholder = '-', light = false, disabled = false, size = 'md', id, pub = false, mc = false }: IProps) {
  const L = light;
  const S = SIZE_CLS[size];
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useOutsideClose(open, ref, useCallback(() => setOpen(false), []));

  const current = options.find((o) => o.value === value);
  const currentLabel = current?.label ?? placeholder;

  // Тёмная тема — тот же фон/бордер, что канонический .input (globals.css) и остальные
  // кастомные dropdown'ы проекта (DatePickerDropdown, TimePickerDropdown, «Способ связи» на
  // логине): border-white/[0.08] + bg-white/[0.04], а не сплошной bg-[#0a0a0a]/[0.06] — раньше
  // этот селект визуально отличался от них более тёмным и контрастным фоном.
  const buttonBase = mc
    ? `mc-input w-full rounded-lg outline-none focus-visible:border-[#d4af37]/50 ${S.button}`
    : pub
      ? `pub-border pub-surface-2 pub-text w-full rounded-lg border outline-none focus-visible:border-[#d4af37]/50 ${S.button}`
    : L
      ? 'w-full rounded border border-[#a8a29e] bg-white px-2 py-1.5 text-sm text-[#292524] shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] outline-none focus:border-[#94700f] focus:shadow-[0_0_0_1px_#94700f]'
      : `w-full rounded-lg border border-white/[0.08] bg-white/[0.04] text-white outline-none focus-visible:border-[#d4af37]/40 ${S.button}`;

  const handleToggle = () => {
    if (disabled) return;
    if (!open) {
      // Если снизу не хватает места под панель (~14rem = 224px) — открываем вверх,
      // иначе на мобилке список внизу экрана уезжает за пределы видимой области.
      const rect = buttonRef.current?.getBoundingClientRect();
      if (rect) {
        const spaceBelow = window.innerHeight - rect.bottom;
        setOpenUpward(spaceBelow < 224 && rect.top > spaceBelow);
      }
    }
    setOpen((v) => !v);
  };

  return (
    <div ref={ref} className="relative">
      <button
        ref={buttonRef}
        id={id}
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        disabled={disabled}
        className={`${buttonBase} flex w-full items-center justify-between gap-2 text-left transition-colors ${
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-[#d4af37]/25'
        } ${open ? (L ? 'border-[#94700f]' : 'border-[#d4af37]/40') : ''}`}
      >
        {/* Ничего не выбрано (показан placeholder) или селект неактивен — текст приглушён, как placeholder у полей. */}
        <span className={`truncate ${!L && !pub && !mc && (disabled || !current) ? 'text-white/60' : ''} ${(pub || mc) && (disabled || !current) ? (mc ? 'mc-text-faint' : 'pub-text-faint') : ''}`}>{currentLabel}</span>
        <ChevronDown
          className={`${S.icon} shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''} ${
            L ? 'text-[#94700f]/60' : 'text-[#d4af37]/60'
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute z-20 max-h-56 w-full overflow-y-auto overscroll-contain rounded-lg border shadow-[0_16px_40px_rgba(0,0,0,0.5)] max-[640px]:max-h-48 ${
            openUpward ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${mc ? 'mc-border mc-surface' : pub ? 'pub-border pub-drawer' : L ? 'border-[#d6d3d1] bg-white' : 'border-white/[0.08] bg-[#141414]'}`}
        >
          {options.map((opt) => {
            const active = value === opt.value;
            return (
              <div key={opt.value || '_empty'}>
                {opt.dividerBefore && (
                  <div className={`my-1 border-t ${mc ? 'mc-border' : pub ? 'pub-border' : L ? 'border-[#d6d3d1]' : 'border-white/[0.08]'}`} />
                )}
                <button
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2.5 text-left transition-colors ${S.option} ${
                    active
                      ? mc ? 'mc-gold bg-[#d4af37]/10' : pub ? 'pub-gold bg-[#d4af37]/10' : L ? 'bg-[#fdfaf2] text-[#94700f]' : 'bg-[#d4af37]/10 text-[#d4af37]'
                      : mc ? 'mc-text-2 mc-hover-row' : pub ? 'pub-text-2 hover:opacity-80' : L ? 'text-[#292524] hover:bg-[#f6f2eb]' : 'text-white/60 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  {opt.label}
                  {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
