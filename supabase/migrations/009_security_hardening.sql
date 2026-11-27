-- ═══════════════════════════════════════════════════════════════════════════
-- 009_security_hardening.sql
-- Addresses NV-05, NV-06, NV-07, NV-08, NV-09, NV-10, NV-11, NV-12, NV-17
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. NV-05 & NV-11: Harden public.friendships RLS & identity immutability ─
DROP POLICY IF EXISTS "Users can send friend requests" ON public.friendships;
CREATE POLICY "Users can send friend requests"
  ON public.friendships FOR INSERT TO authenticated
  WITH CHECK (
    requester_id = auth.uid()
    AND requester_id <> addressee_id
    AND status = 'pending'
    AND COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) = false
  );

DROP POLICY IF EXISTS "Addressee can update friendship status" ON public.friendships;
CREATE POLICY "Addressee can update friendship status"
  ON public.friendships FOR UPDATE TO authenticated
  USING (
    addressee_id = auth.uid()
    AND COALESCE((auth.jwt()->>'is_anonymous')::boolean, false) = false
  )
  WITH CHECK (
    addressee_id = auth.uid()
    AND status IN ('accepted', 'declined')
  );

DROP POLICY IF EXISTS "Users can delete own friendships" ON public.friendships;
CREATE POLICY "Users can delete own friendships"
  ON public.friendships FOR DELETE TO authenticated
  USING (
    addressee_id = auth.uid()
    OR (requester_id = auth.uid() AND status <> 'declined')
  );

CREATE OR REPLACE FUNCTION public.prevent_friendship_identity_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.requester_id <> OLD.requester_id OR NEW.addressee_id <> OLD.addressee_id THEN
    RAISE EXCEPTION 'Cannot modify friendship participants';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_friendship_identity_mutation ON public.friendships;
CREATE TRIGGER trg_prevent_friendship_identity_mutation
  BEFORE UPDATE ON public.friendships
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_friendship_identity_mutation();

-- ── 2. NV-06 & NV-17: Atomic check_ai_rate_limit + restrict to service_role ─
CREATE OR REPLACE FUNCTION public.check_ai_rate_limit(
    p_identifier TEXT,
    p_max_requests INT,
    p_window_minutes INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_cutoff TIMESTAMPTZ := now() - (p_window_minutes || ' minutes')::INTERVAL;
    v_count INT;
    v_last_request TIMESTAMPTZ;
BEGIN
    -- Serialize concurrent requests for the same identifier to prevent check-then-act races (NV-17)
    PERFORM pg_advisory_xact_lock(hashtext(p_identifier));

    SELECT count(*), max(created_at)
    INTO v_count, v_last_request
    FROM public.ai_rate_limits
    WHERE identifier = p_identifier AND created_at > v_cutoff;

    IF v_last_request IS NOT NULL AND now() - v_last_request < INTERVAL '2 seconds' THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'COOLDOWN',
            'current_count', v_count,
            'max_allowed', p_max_requests
        );
    END IF;

    IF v_count >= p_max_requests THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'LIMIT_EXCEEDED',
            'current_count', v_count,
            'max_allowed', p_max_requests
        );
    END IF;

    INSERT INTO public.ai_rate_limits (identifier) VALUES (p_identifier);

    IF random() < 0.05 THEN
        DELETE FROM public.ai_rate_limits WHERE created_at < now() - INTERVAL '2 days';
    END IF;

    RETURN jsonb_build_object(
        'allowed', true,
        'current_count', v_count + 1,
        'max_allowed', p_max_requests
    );
END;
$$;

REVOKE ALL ON FUNCTION public.check_ai_rate_limit(TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_ai_rate_limit(TEXT, INT, INT) TO service_role;

-- ── 3. NV-07 & NV-12: Restrict user_activity_logs & read RPCs + add index ───
DROP POLICY IF EXISTS "Users can read all activity logs" ON public.user_activity_logs;
CREATE POLICY "Users can read own and friends activity logs"
  ON public.user_activity_logs FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.friendships f
      WHERE f.status = 'accepted'
        AND (
          (f.requester_id = auth.uid() AND f.addressee_id = user_activity_logs.user_id)
          OR (f.addressee_id = auth.uid() AND f.requester_id = user_activity_logs.user_id)
        )
    )
  );

CREATE INDEX IF NOT EXISTS idx_user_activity_logs_date_user
  ON public.user_activity_logs (log_date DESC, user_id)
  INCLUDE (xp_gained, study_seconds);

CREATE OR REPLACE FUNCTION public.get_user_activity_7d(p_user_id UUID)
RETURNS TABLE (
  log_date DATE,
  xp_gained INTEGER,
  study_seconds INTEGER,
  questions_answered INTEGER,
  correct_answers INTEGER,
  sessions_completed INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_caller UUID := auth.uid();
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_user_id <> v_caller AND NOT EXISTS (
    SELECT 1 FROM public.friendships f
    WHERE f.status = 'accepted'
      AND (
        (f.requester_id = v_caller AND f.addressee_id = p_user_id)
        OR (f.addressee_id = v_caller AND f.requester_id = p_user_id)
      )
  ) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN QUERY
  SELECT
    l.log_date, l.xp_gained, l.study_seconds, l.questions_answered, l.correct_answers, l.sessions_completed
  FROM public.user_activity_logs l
  WHERE l.user_id = p_user_id
    AND l.log_date >= CURRENT_DATE - INTERVAL '6 days'
  ORDER BY l.log_date ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_user_activity_7d(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_activity_7d(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_leaderboard_v2(p_time_range TEXT)
RETURNS TABLE (
  user_id UUID,
  username TEXT,
  avatar_url TEXT,
  total_xp BIGINT,
  total_study_seconds BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_time_range = 'all_time' THEN
    RETURN QUERY
    SELECT
      u.user_id, p.username, p.avatar_url,
      u.total_xp::BIGINT, u.total_study_seconds::BIGINT
    FROM public.user_stats u
    JOIN public.profiles p ON p.id = u.user_id
    ORDER BY u.total_xp DESC
    LIMIT 100;

  ELSIF p_time_range = '7_days' THEN
    RETURN QUERY
    SELECT
      l.user_id, p.username, p.avatar_url,
      COALESCE(SUM(l.xp_gained), 0)::BIGINT AS total_xp,
      COALESCE(SUM(l.study_seconds), 0)::BIGINT AS total_study_seconds
    FROM public.user_activity_logs l
    JOIN public.profiles p ON p.id = l.user_id
    WHERE l.log_date >= CURRENT_DATE - INTERVAL '7 days'
    GROUP BY l.user_id, p.username, p.avatar_url
    ORDER BY total_xp DESC
    LIMIT 100;

  ELSIF p_time_range = '30_days' THEN
    RETURN QUERY
    SELECT
      l.user_id, p.username, p.avatar_url,
      COALESCE(SUM(l.xp_gained), 0)::BIGINT AS total_xp,
      COALESCE(SUM(l.study_seconds), 0)::BIGINT AS total_study_seconds
    FROM public.user_activity_logs l
    JOIN public.profiles p ON p.id = l.user_id
    WHERE l.log_date >= CURRENT_DATE - INTERVAL '30 days'
    GROUP BY l.user_id, p.username, p.avatar_url
    ORDER BY total_xp DESC
    LIMIT 100;

  ELSE
    RAISE EXCEPTION 'Invalid time range. Use all_time, 7_days, or 30_days.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_leaderboard_v2(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_leaderboard_v2(TEXT) TO authenticated;

-- ── 4. NV-08: Harden delete_user() against replayed/deleted JWTs ────────────
CREATE OR REPLACE FUNCTION public.delete_user()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user_id UUID;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user_id) THEN
    RAISE EXCEPTION 'Account does not exist';
  END IF;

  DELETE FROM public.ai_rate_limits WHERE identifier = 'user:' || v_user_id::text;
  DELETE FROM public.user_activity_logs WHERE user_id = v_user_id;
  DELETE FROM public.friendships WHERE requester_id = v_user_id OR addressee_id = v_user_id;
  DELETE FROM public.user_stats WHERE user_id = v_user_id;
  DELETE FROM public.profiles WHERE id = v_user_id;
  DELETE FROM auth.users WHERE id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user() TO authenticated;

-- ── 5. NV-09 & NV-10: Drop legacy sync overloads + harden active RPC ────────
DROP FUNCTION IF EXISTS public.sync_user_session_stats(INTEGER, INTEGER, INTEGER, INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public.sync_user_session_stats(INTEGER, INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.sync_user_session_stats(
  p_xp_gained INTEGER,
  p_questions_answered INTEGER,
  p_correct_answers INTEGER,
  p_study_seconds INTEGER,
  p_sessions_completed INTEGER,
  p_pack_id TEXT DEFAULT NULL,
  p_pack_name TEXT DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_user_id UUID;
  v_today DATE := CURRENT_DATE;
  v_last_updated TIMESTAMPTZ;
  v_today_xp INTEGER := 0;
  v_daily_xp_cap CONSTANT INTEGER := 15000;
  v_allowed_xp INTEGER;

  clamped_xp INTEGER := LEAST(GREATEST(p_xp_gained, 0), 5000);
  clamped_q INTEGER := LEAST(GREATEST(p_questions_answered, 0), 2000);
  clamped_c INTEGER := LEAST(GREATEST(p_correct_answers, 0), clamped_q);
  clamped_s INTEGER := LEAST(GREATEST(p_study_seconds, 0), 28800);
  clamped_sess INTEGER := LEAST(GREATEST(p_sessions_completed, 0), 100);
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user_id) THEN
    RAISE EXCEPTION 'Account does not exist';
  END IF;

  -- Serialize concurrent sync calls per user (NV-10)
  PERFORM pg_advisory_xact_lock(hashtext('sync_stats:' || v_user_id::text));

  -- Server-side 3-second cooldown to mitigate tight replay loops
  SELECT updated_at INTO v_last_updated
  FROM public.user_stats
  WHERE user_id = v_user_id
  FOR UPDATE;

  IF v_last_updated IS NOT NULL AND now() - v_last_updated < INTERVAL '3 seconds' THEN
    RETURN;
  END IF;

  -- Enforce daily XP ceiling to cap replay inflation
  SELECT COALESCE(xp_gained, 0) INTO v_today_xp
  FROM public.user_activity_logs
  WHERE user_id = v_user_id AND log_date = v_today;

  v_allowed_xp := LEAST(clamped_xp, GREATEST(0, v_daily_xp_cap - COALESCE(v_today_xp, 0)));

  UPDATE public.user_stats
  SET
    total_xp = total_xp + v_allowed_xp,
    total_questions = total_questions + clamped_q,
    total_correct_first = total_correct_first + clamped_c,
    total_study_seconds = total_study_seconds + clamped_s,
    total_sessions = total_sessions + clamped_sess,
    updated_at = NOW()
  WHERE user_id = v_user_id;

  IF NOT FOUND THEN
    INSERT INTO public.user_stats (
      user_id, total_xp, total_questions, total_correct_first, total_study_seconds, total_sessions
    )
    VALUES (
      v_user_id, v_allowed_xp, clamped_q, clamped_c, clamped_s, clamped_sess
    );
  END IF;

  INSERT INTO public.user_activity_logs (
    user_id, log_date, xp_gained, study_seconds, questions_answered, correct_answers, sessions_completed
  )
  VALUES (
    v_user_id, v_today, v_allowed_xp, clamped_s, clamped_q, clamped_c, clamped_sess
  )
  ON CONFLICT (user_id, log_date) DO UPDATE SET
    xp_gained = public.user_activity_logs.xp_gained + EXCLUDED.xp_gained,
    study_seconds = public.user_activity_logs.study_seconds + EXCLUDED.study_seconds,
    questions_answered = public.user_activity_logs.questions_answered + EXCLUDED.questions_answered,
    correct_answers = public.user_activity_logs.correct_answers + EXCLUDED.correct_answers,
    sessions_completed = public.user_activity_logs.sessions_completed + EXCLUDED.sessions_completed;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_user_session_stats(INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_user_session_stats(INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, TEXT) TO authenticated;
