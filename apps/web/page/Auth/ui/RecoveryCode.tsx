import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { RecoveryCodeCard } from "./RecoveryCodeCard";

interface IProps {
    recoveryCode: string;
    recoveryCopied: boolean;
    setRecoveryCopied: (copied: boolean) => void;
    handleRecoveryContinue: () => void;
}

export const RecoveryCode = (props: IProps) => (
    <div className="pub-page pub-auth-bg flex min-h-screen flex-col pt-[var(--site-header-height)]">
        <Header variant="page" />
        <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
            <div className="w-full max-w-md">
                <RecoveryCodeCard {...props} />
            </div>
        </main>
        <Footer />
    </div>
)
