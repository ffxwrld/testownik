-- ═══════════════════════════════════════════════════════════════════════════
-- 010_cleanup_freeze_and_friendship_uniqueness.sql
-- 1. Removes unused streak_freezes column & buy_streak_freeze() RPC
-- 2. Enforces canonical bidirectional uniqueness on public.friendships
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Remove unused streak freeze feature ──────────────────────────────────
DROP FUNCTION IF EXISTS public.buy_streak_freeze();
ALTER TABLE public.user_stats DROP COLUMN IF EXISTS streak_freezes;

-- ── 2. Deduplicate any reversed friendship pairs before adding unique index ─
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id)
      ORDER BY
        CASE status
          WHEN 'accepted' THEN 1
          WHEN 'pending' THEN 2
          ELSE 3
        END,
        created_at ASC,
        id ASC
    ) AS rn
  FROM public.friendships
)
DELETE FROM public.friendships f
USING ranked r
WHERE f.id = r.id
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS idx_friendships_canonical_pair
  ON public.friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
