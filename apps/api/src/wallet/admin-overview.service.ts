import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

export interface AdminOverview {
  generatedAt: string;
  balances: {
    cashTotalKopecks: number;
    bonusTotalKopecks: number;
    depositedTotalKopecks: number;
    spentTotalKopecks: number;
    hourBankTotal: number;
  };
  revenue: {
    todayKopecks: number;
    last7dKopecks: number;
    last30dKopecks: number;
    placementKopecks: number;
    hourPackagesKopecks: number;
    boostsKopecks: number;
  };
  topups: {
    succeededCount: number;
    pendingCount: number;
  };
  models: {
    total: number;
    verified: number;
    pendingVerification: number;
    published: number;
    liveNow: number;
    paidAhead: number;
    expiredPublished: number;
    homeBoosts: number;
    catalogBoosts: number;
  };
  pendingMedia: number;
  supportUnreadThreads: number;
  recentTransactions: Array<{
    id: string;
    type: string;
    amountKopecks: number;
    hourDelta: number;
    balanceAfterKopecks: number;
    description: string;
    createdAt: string;
    login: string | null;
    displayName: string | null;
  }>;
  attention: Array<{
    id: string;
    displayName: string;
    slug: string | null;
    verificationStatus: string;
    isPublished: boolean;
    mainPhotoUrl: string | null;
    reason: 'verification' | 'expired';
  }>;
}

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  const d = new Date(String(v ?? ''));
  return Number.isNaN(d.getTime()) ? new Date(0).toISOString() : d.toISOString();
}

@Injectable()
export class AdminOverviewService {
  constructor(@Inject('DRIZZLE') private readonly db: any) {}

  async getOverview(): Promise<AdminOverview> {
    const spendFilter = sql`t.type IN ('placement_charge', 'hour_package_purchase', 'boost_charge') AND t.amount_kopecks < 0`;

    const [accountsQ, topupsQ, revenueQ, directRevQ, modelsQ, liveQ, mediaQ, supportQ, recentQ, attentionQ] = await Promise.all([
      this.db.execute(sql`
        SELECT COALESCE(SUM(balance_kopecks), 0) AS cash,
               COALESCE(SUM(hour_balance), 0) AS hours
        FROM wallet_accounts
      `),
      this.db.execute(sql`
        SELECT COALESCE(SUM(amount_kopecks) FILTER (WHERE status = 'succeeded'), 0) AS deposited,
               COALESCE(SUM(bonus_kopecks) FILTER (WHERE status = 'succeeded'), 0) AS bonus,
               COUNT(*) FILTER (WHERE status = 'succeeded') AS succeeded,
               COUNT(*) FILTER (WHERE status = 'pending') AS pending
        FROM wallet_topups
        WHERE kind = 'topup'
      `),
      this.db.execute(sql`
        SELECT COALESCE(SUM(-amount_kopecks), 0) AS spent_total,
               COALESCE(SUM(-amount_kopecks) FILTER (WHERE created_at >= NOW() - INTERVAL '1 day'), 0) AS rev_today,
               COALESCE(SUM(-amount_kopecks) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days'), 0) AS rev_7d,
               COALESCE(SUM(-amount_kopecks) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days'), 0) AS rev_30d,
               COALESCE(SUM(-amount_kopecks) FILTER (WHERE t.type = 'placement_charge'), 0) AS placement,
               COALESCE(SUM(-amount_kopecks) FILTER (WHERE t.type = 'hour_package_purchase'), 0) AS hour_packages,
               COALESCE(SUM(-amount_kopecks) FILTER (WHERE t.type = 'boost_charge'), 0) AS boosts
        FROM wallet_transactions t
        WHERE ${spendFilter}
      `),
      // Прямые платежи за пакеты размещения (3/7/30 дней) минуют рублёвый баланс — считаем их отдельно.
      this.db.execute(sql`
        SELECT COALESCE(SUM(amount_kopecks) FILTER (WHERE confirmed_at >= NOW() - INTERVAL '1 day'), 0) AS rev_today,
               COALESCE(SUM(amount_kopecks) FILTER (WHERE confirmed_at >= NOW() - INTERVAL '7 days'), 0) AS rev_7d,
               COALESCE(SUM(amount_kopecks) FILTER (WHERE confirmed_at >= NOW() - INTERVAL '30 days'), 0) AS rev_30d,
               COALESCE(SUM(amount_kopecks), 0) AS total
        FROM wallet_topups
        WHERE kind = 'placement_package' AND status IN ('succeeded', 'refund_pending') AND confirmed_at IS NOT NULL
      `),
      this.db.execute(sql`
        SELECT COUNT(*) AS total,
               COUNT(*) FILTER (WHERE verification_status = 'verified') AS verified,
               COUNT(*) FILTER (WHERE verification_status IN ('pending', 'video_required', 'document_required')) AS pending_verification,
               COUNT(*) FILTER (WHERE is_published = true) AS published
        FROM model_profiles
      `),
      this.db.execute(sql`
        SELECT
          (SELECT COUNT(DISTINCT model_profile_id) FROM model_placement_slots
             WHERE starts_at <= NOW() AND ends_at > NOW()) AS live_now,
          (SELECT COUNT(DISTINCT model_profile_id) FROM model_placement_slots
             WHERE starts_at > NOW()) AS paid_ahead,
          (SELECT COUNT(DISTINCT model_profile_id) FROM model_boosts
             WHERE ends_at > NOW() AND tier = 'home') AS home_boosts,
          (SELECT COUNT(DISTINCT model_profile_id) FROM model_boosts
             WHERE ends_at > NOW() AND tier = 'catalog') AS catalog_boosts,
          (SELECT COUNT(*) FROM model_profiles p
             WHERE p.is_published = true AND p.verification_status = 'verified'
               AND NOT EXISTS (SELECT 1 FROM model_placement_slots s
                 WHERE s.model_profile_id = p.id AND s.starts_at <= NOW() AND s.ends_at > NOW())) AS expired_published
      `),
      this.db.execute(sql`
        SELECT COUNT(*) AS pending
        FROM media_files
        WHERE moderation_status = 'pending'
          AND (album_category IS NULL OR album_category NOT IN ('verified', 'verification_video'))
      `),
      this.db.execute(sql`
        SELECT COUNT(DISTINCT thread_id) AS unread
        FROM support_messages
        WHERE sender = 'visitor' AND operator_read_at IS NULL
      `),
      this.db.execute(sql`
        SELECT t.id, t.type, t.amount_kopecks, t.hour_delta, t.balance_after_kopecks,
               t.description, t.created_at, u.login, p.display_name
        FROM wallet_transactions t
        LEFT JOIN users u ON u.id = t.user_id
        LEFT JOIN model_profiles p ON p.user_id = t.user_id
        WHERE t.type IN ('topup', 'hour_package_purchase', 'placement_charge', 'boost_charge', 'adjustment')
        ORDER BY t.created_at DESC
        LIMIT 10
      `),
      this.db.execute(sql`
        SELECT p.id, p.display_name, p.slug, p.verification_status, p.is_published, p.main_photo_url
        FROM model_profiles p
        WHERE p.verification_status IN ('pending', 'video_required', 'document_required')
           OR (p.is_published = true AND p.verification_status = 'verified'
               AND NOT EXISTS (SELECT 1 FROM model_placement_slots s
                 WHERE s.model_profile_id = p.id AND s.starts_at <= NOW() AND s.ends_at > NOW()))
        ORDER BY p.updated_at DESC
        LIMIT 8
      `),
    ]);

    const rows = (q: any): any[] => (Array.isArray(q) ? q : q?.rows ?? []);
    const acc = rows(accountsQ)[0] ?? {};
    const top = rows(topupsQ)[0] ?? {};
    const rev = rows(revenueQ)[0] ?? {};
    const drev = rows(directRevQ)[0] ?? {};
    const mod = rows(modelsQ)[0] ?? {};
    const liv = rows(liveQ)[0] ?? {};
    const med = rows(mediaQ)[0] ?? {};
    const sup = rows(supportQ)[0] ?? {};

    return {
      generatedAt: new Date().toISOString(),
      balances: {
        cashTotalKopecks: num(acc.cash),
        bonusTotalKopecks: num(top.bonus),
        depositedTotalKopecks: num(top.deposited),
        spentTotalKopecks: num(rev.spent_total),
        hourBankTotal: num(acc.hours),
      },
      revenue: {
        todayKopecks: num(rev.rev_today) + num(drev.rev_today),
        last7dKopecks: num(rev.rev_7d) + num(drev.rev_7d),
        last30dKopecks: num(rev.rev_30d) + num(drev.rev_30d),
        placementKopecks: num(rev.placement) + num(drev.total),
        hourPackagesKopecks: num(rev.hour_packages),
        boostsKopecks: num(rev.boosts),
      },
      topups: {
        succeededCount: num(top.succeeded),
        pendingCount: num(top.pending),
      },
      models: {
        total: num(mod.total),
        verified: num(mod.verified),
        pendingVerification: num(mod.pending_verification),
        published: num(mod.published),
        liveNow: num(liv.live_now),
        paidAhead: num(liv.paid_ahead),
        expiredPublished: num(liv.expired_published),
        homeBoosts: num(liv.home_boosts),
        catalogBoosts: num(liv.catalog_boosts),
      },
      pendingMedia: num(med.pending),
      supportUnreadThreads: num(sup.unread),
      recentTransactions: rows(recentQ).map((r) => ({
        id: String(r.id),
        type: String(r.type),
        amountKopecks: num(r.amount_kopecks),
        hourDelta: num(r.hour_delta),
        balanceAfterKopecks: num(r.balance_after_kopecks),
        description: String(r.description ?? ''),
        createdAt: iso(r.created_at),
        login: r.login ? String(r.login) : null,
        displayName: r.display_name ? String(r.display_name) : null,
      })),
      attention: rows(attentionQ).map((r) => ({
        id: String(r.id),
        displayName: String(r.display_name),
        slug: r.slug ? String(r.slug) : null,
        verificationStatus: String(r.verification_status),
        isPublished: Boolean(r.is_published),
        mainPhotoUrl: r.main_photo_url ? String(r.main_photo_url) : null,
        reason: r.verification_status === 'verified' ? 'expired' : 'verification',
      })),
    };
  }
}
