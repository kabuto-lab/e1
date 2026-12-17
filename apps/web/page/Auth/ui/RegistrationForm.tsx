import { Check } from 'lucide-react';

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
    regLogin: string;
    onChangeRegLogin: (regLogin: string) => void;
}

export const RegfistrationForm = ({ password, onChangePassword, regLogin, onChangeRegLogin }: IProps) => {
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

            <div className="pub-border mt-4 border-t pt-3">
                <p className="pub-text-muted font-body text-[11px] leading-relaxed">
                    Нажимая «Создать аккаунт модели», вы подтверждаете, что вам исполнилось 18 лет.
                    После модерации анкета появится в каталоге, а контакты откроются в оплаченные дни показа.
                </p>
            </div>

        </>
    )
}
