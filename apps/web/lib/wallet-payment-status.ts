export type WalletPaymentStatus = 'waiting' | 'confirmed' | 'failed' | 'refunded' | 'refund_review';

/** A bank return URL is navigation, never proof of a successful credit. */
export function walletPaymentStatus(
  topupId: string | null,
  topups: ReadonlyArray<{ id: string; status: string }>,
): WalletPaymentStatus {
  if (!topupId || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(topupId)) return 'waiting';
  const topup = topups.find((item) => item.id === topupId);
  switch (topup?.status) {
    case 'succeeded': return 'confirmed';
    case 'failed': return 'failed';
    case 'refunded': return 'refunded';
    case 'refund_pending': return 'refund_review';
    default: return 'waiting';
  }
}
