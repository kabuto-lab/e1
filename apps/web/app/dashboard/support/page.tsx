import { redirect } from 'next/navigation';

export default async function DashboardSupportRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const qs = new URLSearchParams({ tab: 'guests' });
  for (const key of ['thread']) {
    const value = params[key];
    if (typeof value === 'string' && value) qs.set(key, value);
  }
  redirect(`/dashboard/dialogs?${qs.toString()}`);
}
