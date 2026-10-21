-- ═══════════════════════════════════════════════════════════
-- AI RATE LIMITS: Protect Groq API against abuse & spam
-- ═══════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.ai_rate_limits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    identifier TEXT NOT NULL, -- user_id (if authenticated) or IP address (if guest)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index for high-performance lookup in sliding window
CREATE INDEX IF NOT EXISTS idx_ai_rate_limits_lookup 
ON public.ai_rate_limits (identifier, created_at DESC);

-- Enable RLS — no direct public access allowed
ALTER TABLE public.ai_rate_limits ENABLE ROW LEVEL SECURITY;

-- RPC for atomic rate limit evaluation & logging
CREATE OR REPLACE FUNCTION public.check_ai_rate_limit(
    p_identifier TEXT,
    p_max_requests INT,
    p_window_minutes INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cutoff TIMESTAMPTZ := now() - (p_window_minutes || ' minutes')::INTERVAL;
    v_count INT;
    v_last_request TIMESTAMPTZ;
BEGIN
    -- 1. Count requests in the sliding time window
    SELECT count(*), max(created_at)
    INTO v_count, v_last_request
    FROM public.ai_rate_limits
    WHERE identifier = p_identifier AND created_at > v_cutoff;

    -- 2. Anti-spam rapid-fire cooldown (minimum 2 seconds between any requests)
    IF v_last_request IS NOT NULL AND now() - v_last_request < INTERVAL '2 seconds' THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'COOLDOWN',
            'current_count', v_count,
            'max_allowed', p_max_requests
        );
    END IF;

    -- 3. Check sliding window limit
    IF v_count >= p_max_requests THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'LIMIT_EXCEEDED',
            'current_count', v_count,
            'max_allowed', p_max_requests
        );
    END IF;

    -- 4. Record the request
    INSERT INTO public.ai_rate_limits (identifier) VALUES (p_identifier);

    -- 5. Opportunistic cleanup (5% chance per call to purge records older than 2 days)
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
