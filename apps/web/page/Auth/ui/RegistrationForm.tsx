import { ContactMethod } from "@/enums";
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from "react";
import { CONTACT_METHOD_ICONS, CONTACT_METHOD_LABELS, CONTACT_METHOD_PLACEHOLDERS } from "./constants";

function RequirementItem({ met, children }: { met: boolean; children: React.ReactNode }) {
    return (
        <div className={`flex items-center gap-1.5 font-body text-[11px] transition-colors ${met ? 'text-[var(--pub-success)]' : 'pub-text-faint'}`}>
            {met ? (
                <Check className="h-3 w-3 flex-shrink-0" />
            ) : (
                <span className="h-3 w-3 flex-shrink-0 rounded-full border border-current/40" />
            )}
            {children}
        </div>
    );
}

interface IProps {
    password: string;
    onChangePassword: (password: string) => void;
    contactMethod: ContactMethod;
    onChangeContactMethod: (contactMethod: ContactMethod) => void;
    contactValue: string;
    onChangeContactValue: (contactValue: string) => void;
    regLogin: string;
    onChangeRegLogin: (regLogin: string) => void;
}

export const RegfistrationForm = ({ password, onChangePassword, contactMethod, onChangeContactMethod, contactValue, onChangeContactValue, regLogin, onChangeRegLogin }: IProps) => {
    const [contactMethodOpen, setContactMethodOpen] = useState(false);
    const contactMethodRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!contactMethodOpen) return;

        const handlePointerDown = (e: MouseEvent) => {
            if (contactMethodRef.current && !contactMethodRef.current.contains(e.target as Node)) {
                setContactMethodOpen(false);
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setContactMethodOpen(false);
        };

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [contactMethodOpen]);

    return (
        <>
            <div className="pub-note mb-4 rounded-xl px-3.5 py-2.5">
                <p className="font-body text-sm font-semibold">Регистрация модели</p>
                <p className="pub-text-2 mt-0.5 font-body text-xs leading-relaxed">
                    Создайте аккаунт, чтобы заполнить анкету, загрузить фотографии и пройти верификацию.
                </p>
            </div>

            <div className="mb-4">
                <label className="pub-text-muted mb-2 block font-body text-xs font-medium uppercase tracking-[0.08em]">
                    Логин <span className="pub-gold">*</span>
                </label>
                <input
                    type="text"
                    value={regLogin}
                    onChange={(e) => onChangeRegLogin(e.target.value)}
                    required
                    minLength={3}
                    maxLength={32}
                    pattern="[a-zA-Z0-9_.]{3,32}"
                    placeholder="ivan_petrov"
                    className="pub-input"
                />
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                    <RequirementItem met={regLogin.length >= 3 && regLogin.length <= 32}>
                        3–32 символа
                    </RequirementItem>
                    <RequirementItem met={regLogin.length > 0 && /^[a-zA-Z0-9_.]+$/.test(regLogin)}>
                        Латиница, цифры, «_» или «.»
                    </RequirementItem>
                </div>
            </div>

            <div className="mb-4">
                <label className="pub-text-muted mb-2 block font-body text-xs font-medium uppercase tracking-[0.08em]">
                    Пароль <span className="pub-gold">*</span>
                </label>
                <input
                    type="password"
                    value={password}
                    onChange={(e) => onChangePassword(e.target.value)}
                    required
                    minLength={8}
                    pattern="(?=.*[a-zA-Z])(?=.*\d).{8,}"
                    title="Минимум 8 символов, хотя бы одна буква и одна цифра"
                    placeholder="••••••••"
                    className="pub-input"
                />
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                    <RequirementItem met={password.length >= 8}>
                        Минимум 8 символов
                    </RequirementItem>
                    <RequirementItem met={/[a-zA-Z]/.test(password) && /\d/.test(password)}>
                        Буква и цифра
                    </RequirementItem>
                </div>
            </div>

            {(
                <div className="mb-4 space-y-3">
                    <div>
                        <label className="pub-text-muted mb-2 block font-body text-xs font-medium uppercase tracking-[0.08em]">
                            Способ связи <span className="pub-gold">*</span>
                        </label>
                        <div ref={contactMethodRef} className="relative">
                            <button
                                type="button"
                                onClick={() => setContactMethodOpen((v) => !v)}
                                aria-expanded={contactMethodOpen}
                                className={`pub-input flex w-full cursor-pointer items-center justify-between gap-2 text-left transition-colors ${contactMethodOpen ? '!border-[var(--pub-gold-border)]' : ''
                                    }`}
                            >
                                <span className="flex items-center gap-2.5">
                                    {(() => {
                                        const Icon = CONTACT_METHOD_ICONS[contactMethod];
                                        return <Icon className="pub-gold h-4 w-4" />;
                                    })()}
                                    {CONTACT_METHOD_LABELS[contactMethod]}
                                </span>
                                <ChevronDown
                                    className={`pub-gold h-4 w-4 transition-transform duration-200 ${contactMethodOpen ? 'rotate-180' : ''
                                        }`}
                                />
                            </button>

                            {contactMethodOpen && (
                                <div className="pub-surface pub-border absolute z-20 mt-2 w-full overflow-hidden rounded-xl border p-1 shadow-[0_16px_40px_rgba(0,0,0,0.35)]">
                                    {(['phone', 'telegram', 'email', 'whatsapp', 'max'] as ContactMethod[]).map((m) => {
                                        const Icon = CONTACT_METHOD_ICONS[m];
                                        const active = contactMethod === m;
                                        return (
                                            <button
                                                key={m}
                                                type="button"
                                                onClick={() => {
                                                    onChangeContactMethod(m);
                                                    setContactMethodOpen(false);
                                                }}
                                                className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 font-body text-sm transition-colors ${active
                                                    ? 'bg-[var(--pub-gold-soft)] pub-gold'
                                                    : 'pub-text-2 mc-hover-gold-text hover:bg-[var(--pub-pill-bg)]'
                                                    }`}
                                            >
                                                <span className="flex items-center gap-2.5">
                                                    <Icon className="h-4 w-4" />
                                                    {CONTACT_METHOD_LABELS[m]}
                                                </span>
                                                {active && <Check className="h-3.5 w-3.5" />}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                    <div>
                        <label className="pub-text-muted mb-2 block font-body text-xs font-medium uppercase tracking-[0.08em]">
                            Контакт <span className="pub-gold">*</span>
                        </label>
                        <input
                            type="text"
                            value={contactValue}
                            onChange={(e) => onChangeContactValue(e.target.value)}
                            required
                            placeholder={CONTACT_METHOD_PLACEHOLDERS[contactMethod]}
                            className="pub-input"
                        />
                    </div>
                </div>
            )}

            <div className="pub-border mt-4 border-t pt-3">
                <p className="pub-text-muted font-body text-[11px] leading-relaxed">
                    Нажимая «Создать аккаунт модели», вы подтверждаете, что вам исполнилось 18 лет.
                    Размещение анкеты в каталоге оплачивается из личного баланса после модерации.
                </p>
            </div>

        </>
    )
}
