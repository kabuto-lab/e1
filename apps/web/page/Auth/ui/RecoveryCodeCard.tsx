interface IProps {
    recoveryCode: string;
    recoveryCopied: boolean;
    setRecoveryCopied: (copied: boolean) => void;
    handleRecoveryContinue: () => void;
}

export const RecoveryCodeCard = ({ recoveryCode, recoveryCopied, setRecoveryCopied, handleRecoveryContinue }: IProps) => (
    <div className="pub-card w-full rounded-[24px] p-6 text-center shadow-[0_24px_60px_-28px_rgba(60,44,12,0.28)] sm:p-8">
        <h1 className="pub-text mb-3 font-display text-xl font-semibold">Сохраните код восстановления</h1>
        <p className="pub-text-muted mb-6 font-body text-sm leading-relaxed">
            Это единственный раз, когда мы его показываем. Если вы забудете пароль или логин —
            назовите этот код в поддержке, чтобы подтвердить, что аккаунт ваш.
        </p>
        <div className="pub-surface-2 pub-border-gold pub-gold mb-6 rounded-xl border py-4 font-mono text-2xl tracking-[0.15em]">
            {recoveryCode}
        </div>
        <button
            type="button"
            onClick={async () => {
                await navigator.clipboard.writeText(recoveryCode).catch(() => { });
                setRecoveryCopied(true);
            }}
            className="pub-btn-secondary mb-3 w-full py-3 text-sm"
        >
            {recoveryCopied ? 'Скопировано' : 'Скопировать код'}
        </button>
        <button
            type="button"
            onClick={handleRecoveryContinue}
            className="pub-btn-primary w-full px-6 py-3.5 text-sm"
        >
            Я сохранил(а) код, продолжить
        </button>
    </div>
)
