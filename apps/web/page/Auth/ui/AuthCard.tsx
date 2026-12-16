"use client";

import { useAuth } from "@/components/AuthProvider";
import Logo from "@/components/Logo";
import { ContactMethod, Role } from "@/enums";
import { apiUrl } from "@/lib/api-url";
import { ymGoal } from "@/lib/metrika";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoginForm } from "./LoginForm";
import { RecoveryCodeCard } from "./RecoveryCodeCard";
import { RegfistrationForm } from "./RegistrationForm";

interface IProps {
    initialTab?: 'login' | 'register';
    redirectTo?: string | null;
}

/** Общая карточка входа/регистрации модели — используется на /login и внизу /for-models. */
export const AuthCard = ({ initialTab = 'register', redirectTo = null }: IProps) => {
    const { login } = useAuth();
    const router = useRouter();
    const [pendingRedirectUrl, setPendingRedirectUrl] = useState<string | null>(null);
    const redirectTarget = (role: string) => {
        const target = redirectTo || pendingRedirectUrl;
        if (!target || !target.startsWith('/')) return null;
        const normalizedRole = role === 'moderator' ? 'moderator'
            : role === 'admin' || role === 'manager' || role === 'employee' ? 'staff'
            : role === 'model' ? 'model'
            : 'client';
        if (normalizedRole === 'staff') {
            if (target.startsWith('/dashboard')) return target;
            return '/dashboard';
        }
        if (normalizedRole === 'model') {
            if (target.startsWith('/model')) return target;
            return '/model';
        }
        if (normalizedRole === 'client') {
            if (target.startsWith('/cabinet') || target.startsWith('/model') || target.startsWith('/dashboard')) return target;
            return '/cabinet';
        }
        return '/dashboard/moderation';
    };

    const [isLogin, setIsLogin] = useState(initialTab === 'login');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    // Самостоятельная регистрация доступна только моделям.
    const role = Role.Model;
    const [contactMethod, setContactMethod] = useState<ContactMethod>(ContactMethod.Telegram);
    const [contactValue, setContactValue] = useState('');

    const [identifier, setIdentifier] = useState('');
    const [password, setPassword] = useState('');

    const [regLogin, setRegLogin] = useState('');

    const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
    const [recoveryCopied, setRecoveryCopied] = useState(false);
    const [pendingRedirect, setPendingRedirect] = useState<{ role: string } | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        try {
            const endpoint = isLogin ? '/auth/login' : '/auth/register';
            const response = await fetch(apiUrl(endpoint), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(isLogin
                    ? { identifier, password }
                    : {
                        login: regLogin.trim(), password, role,
                        ...(contactValue.trim() ? { contactMethod, contactValue: contactValue.trim() } : {}),
                    }
                ),
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({} as { message?: string | string[] }));
                const msgRaw = errorData.message;
                const msg =
                    typeof msgRaw === 'string'
                        ? msgRaw
                        : Array.isArray(msgRaw)
                            ? msgRaw.join('; ')
                            : `HTTP ${response.status}: ${response.statusText}`;
                throw new Error(msg);
            }

            const data = await response.json();

            if (data.accessToken && data.user) {
                ymGoal(isLogin ? 'login' : 'register', { role: data.user.role });

                if (!isLogin && data.recoveryCode) {
                    setRecoveryCode(data.recoveryCode);
                    setPendingRedirect({ role: data.user.role });
                    setPendingRedirectUrl(redirectTarget(data.user.role));
                    login(data.accessToken, data.refreshToken, data.user);
                    return;
                }

                login(data.accessToken, data.refreshToken, data.user);
                const r = data.user.role as Role;

                const target = redirectTarget(r);
                if (target) {
                    router.push(target);
                } else if (r === Role.Moderator) router.push('/dashboard/moderation');
                else if (r === Role.Admin || r === Role.Manager) router.push('/dashboard');
                else if (r === Role.Model) router.push('/model');
                else router.push('/cabinet');
            } else {
                throw new Error('Неверный ответ сервера');
            }
        } catch (err: any) {
            const message = err.message || 'Failed to authenticate';
            if (!isLogin) ymGoal('register_failed', { reason: message });
            setError(message);
        } finally {
            setLoading(false);
        }
    };

    const handleRecoveryContinue = () => {
        if (!pendingRedirect) return;

        const target = pendingRedirectUrl || redirectTarget(pendingRedirect.role);
        if (target) {
            router.push(target);
            return;
        }

        const r = pendingRedirect.role;

        if (r === 'moderator') router.push('/dashboard/moderation');
        else if (r === 'admin' || r === 'manager' || r === 'employee') router.push('/dashboard');
        else if (r === 'model') router.push('/model');
        else router.push('/cabinet');
    };

    if (recoveryCode) {
        return (
            <RecoveryCodeCard
                recoveryCode={recoveryCode}
                recoveryCopied={recoveryCopied}
                setRecoveryCopied={setRecoveryCopied}
                handleRecoveryContinue={handleRecoveryContinue}
            />
        );
    }

    return (
        <div className="pub-card w-full rounded-[24px] p-5 shadow-[0_24px_60px_-28px_rgba(60,44,12,0.28)] sm:p-7">
            <div className="mb-4 text-center">
                <Link href="/" aria-label="На главную My Muse">
                    <h2 className="text-2xl"><Logo /></h2>
                </Link>
                <p className="mt-1.5 font-body text-xs pub-text-muted">Платформа частных массажисток · 18+</p>
            </div>

            {/* Tabs */}
            <div className="pub-surface-2 pub-border mb-4 flex rounded-xl border p-1">
                <button
                    type="button"
                    onClick={() => setIsLogin(true)}
                    className={`flex-1 rounded-lg py-2 font-body text-sm font-medium transition-all ${isLogin
                        ? 'pub-surface pub-gold shadow-sm'
                        : 'pub-text-muted mc-hover-gold-text'
                        }`}
                >
                    Вход
                </button>
                <button
                    type="button"
                    onClick={() => setIsLogin(false)}
                    className={`flex-1 rounded-lg py-2 font-body text-sm font-medium transition-all ${!isLogin
                        ? 'pub-surface pub-gold shadow-sm'
                        : 'pub-text-muted mc-hover-gold-text'
                        }`}
                >
                    Регистрация
                </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit}>
                {isLogin ? (
                    <LoginForm
                        identifier={identifier}
                        onChangeIdentifier={setIdentifier}
                        password={password}
                        onChangePassword={setPassword}
                    />
                ) : (
                    <RegfistrationForm
                        password={password}
                        onChangePassword={setPassword}
                        contactMethod={contactMethod}
                        onChangeContactMethod={setContactMethod}
                        contactValue={contactValue}
                        onChangeContactValue={setContactValue}
                        regLogin={regLogin}
                        onChangeRegLogin={setRegLogin}
                    />
                )}

                {error && (
                    <div className="mc-err-badge mb-5 rounded-xl border p-3 font-body text-sm">
                        {error}
                    </div>
                )}

                <button
                    type="submit"
                    disabled={loading}
                    className="pub-btn-primary w-full px-6 py-3 text-sm"
                >
                    {loading ? 'Загрузка...' : isLogin ? 'Войти' : 'Создать аккаунт модели'}
                </button>
            </form>

            <Link href="/recover" className="pub-hover-text-gold mt-4 block text-center font-body text-xs font-semibold pub-gold transition-colors">
                Забыли пароль?
            </Link>
        </div>
    );
};
