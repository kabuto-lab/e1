import { sql } from 'drizzle-orm';
import { modelPlacementSlots } from '@escort/db';

export const STARTER_PLACEMENT_DAYS = 7;

type StarterProfile = {
  id: string;
  userId: string;
  verificationStatus?: string | null;
  isPublished?: boolean | null;
};

/**
 * Выдаёт анкете 7 бесплатных суток показа с 00:00 МСК текущего дня,
 * если она верифицирована, опубликована и у неё нет активного окна прямо сейчас.
 * Идемпотентно: уже существующие слоты не перезаписываются (ON CONFLICT DO NOTHING).
 * Возвращает true, если анкета получила стартовое размещение.
 */
export async function ensureStarterPlacement(db: any, profile: StarterProfile): Promise<boolean> {
  if (profile.verificationStatus !== 'verified' || profile.isPublished !== true) return false;
  const rows = await db.execute(sql`
    INSERT INTO ${modelPlacementSlots} (
      "model_profile_id", "user_id", "kind", "starts_at", "ends_at", "price_kopecks", "created_at"
    )
    SELECT
      ${profile.id},
      ${profile.userId},
      'day',
      (date_trunc('day', NOW() AT TIME ZONE 'Europe/Moscow') + (d.day_offset || ' days')::interval) AT TIME ZONE 'Europe/Moscow',
      (date_trunc('day', NOW() AT TIME ZONE 'Europe/Moscow') + ((d.day_offset + 1) || ' days')::interval) AT TIME ZONE 'Europe/Moscow',
      0,
      NOW()
    FROM generate_series(0, ${STARTER_PLACEMENT_DAYS - 1}) AS d(day_offset)
    WHERE NOT EXISTS (
      SELECT 1 FROM ${modelPlacementSlots} s
      WHERE s."model_profile_id" = ${profile.id}
        AND s."starts_at" <= NOW()
        AND s."ends_at" > NOW()
    )
    ON CONFLICT ("model_profile_id", "starts_at") DO NOTHING
    RETURNING "id"
  `);
  const list = Array.isArray(rows) ? rows : ((rows as any)?.rows ?? []);
  return list.length > 0;
}
