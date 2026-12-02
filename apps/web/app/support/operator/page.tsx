import type { Metadata } from 'next';
import SupportOperatorInbox from '@/components/SupportOperatorInbox';

export const metadata: Metadata = { title: 'Диалоги MyMuse', robots: { index: false, follow: false } };
export default function SupportOperatorPage() { return <SupportOperatorInbox />; }
