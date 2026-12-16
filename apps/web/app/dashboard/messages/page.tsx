import { redirect } from 'next/navigation';

export default async function DashboardMessagesRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const qs = new URLSearchParams({ tab: 'users' });
  for (const key of ['with', 'conversation', 'modelId', 'support']) {
    const value = params[key];
    if (typeof value === 'string' && value) qs.set(key, value);
  }
  redirect(`/dashboard/dialogs?${qs.toString()}`);
}
