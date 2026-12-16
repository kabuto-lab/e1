interface IProps {
    identifier: string;
    onChangeIdentifier: (identifier: string) => void;
    password: string;
    onChangePassword: (password: string) => void;
}

export const LoginForm = ({ identifier, onChangeIdentifier, password, onChangePassword }: IProps) => {
    return (
        <>
            <div className="mb-4">
                <label className="pub-text-muted mb-2 block font-body text-xs font-medium uppercase tracking-[0.08em]">
                    Логин
                </label>
                <input
                    type="text"
                    value={identifier}
                    onChange={(e) => onChangeIdentifier(e.target.value)}
                    required
                    placeholder="ivan_petrov"
                    className="pub-input"
                />
            </div>
            <div className="mb-5">
                <label className="pub-text-muted mb-2 block font-body text-xs font-medium uppercase tracking-[0.08em]">
                    Пароль
                </label>
                <input
                    type="password"
                    value={password}
                    onChange={(e) => onChangePassword(e.target.value)}
                    required
                    placeholder="••••••••"
                    className="pub-input"
                />
            </div>
        </>
    )
}
