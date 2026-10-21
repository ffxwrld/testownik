-- ═══════════════════════════════════════════════════════════
-- DELETE USER RPC
-- Allows authenticated users to permanently delete their own account.
-- Explicitly cleans up public tables and auth.users.
-- ═══════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.delete_user()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id UUID;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- 1. Explicitly remove public records in case foreign keys lack cascade on remote DB
  DELETE FROM public.user_activity_logs WHERE user_id = v_user_id;
  DELETE FROM public.friendships WHERE requester_id = v_user_id OR addressee_id = v_user_id;
  DELETE FROM public.user_stats WHERE user_id = v_user_id;
  DELETE FROM public.profiles WHERE id = v_user_id;

  -- 2. Remove user from auth.users
  DELETE FROM auth.users WHERE id = v_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.delete_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_user() TO authenticated;
