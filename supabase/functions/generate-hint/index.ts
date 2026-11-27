import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { getCorsHeaders } from "../_shared/cors.ts";

const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

const ALLOWED_MODEL = "openai/gpt-oss-20b";
const ALLOWED_LANGUAGES = new Set(["pl", "en"]);
const MAX_MEMORY_ENTRIES = 5000;

// Bounded in-memory fallback rate limiter (per isolate) in case DB is temporarily unreachable
const memoryRateLimits = new Map<string, { count: number; windowStart: number; lastRequest: number }>();

function checkMemoryRateLimit(identifier: string, maxRequests: number, windowMinutes: number, cooldownSeconds: number) {
  const now = Date.now();
  const windowMs = windowMinutes * 60 * 1000;
  const cooldownMs = cooldownSeconds * 1000;

  if (memoryRateLimits.size >= MAX_MEMORY_ENTRIES && !memoryRateLimits.has(identifier)) {
    // Evict expired entries first, then oldest entry if still at capacity
    for (const [key, val] of memoryRateLimits.entries()) {
      if (now - val.windowStart > windowMs) {
        memoryRateLimits.delete(key);
      }
      if (memoryRateLimits.size < MAX_MEMORY_ENTRIES) break;
    }
    if (memoryRateLimits.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = memoryRateLimits.keys().next().value;
      if (oldestKey) memoryRateLimits.delete(oldestKey);
    }
  }

  let record = memoryRateLimits.get(identifier);
  if (!record || now - record.windowStart > windowMs) {
    record = { count: 1, windowStart: now, lastRequest: now };
    memoryRateLimits.set(identifier, record);
    return { allowed: true, reason: "" };
  }

  if (now - record.lastRequest < cooldownMs) {
    return { allowed: false, reason: "COOLDOWN" };
  }

  if (record.count >= maxRequests) {
    return { allowed: false, reason: "LIMIT_EXCEEDED" };
  }

  record.count += 1;
  record.lastRequest = now;
  return { allowed: true, reason: "" };
}

function resolveClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  // Use the rightmost entry added by the trusted edge proxy, not caller-spoofable leftmost (NV-14)
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }

  return "guest_client";
}

serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();

    let { question, options, language = "pl" } = body;

    if (!question || typeof question !== "string" || question.trim().length === 0) {
      return new Response(JSON.stringify({ error: "Missing or invalid question" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!GROQ_API_KEY) {
      return new Response(JSON.stringify({ error: "AI service not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1. Sanitize & clamp input sizes to protect tokens and prevent prompt injection
    question = question.slice(0, 2000).trim();
    if (!Array.isArray(options)) {
      options = [];
    }
    options = options.slice(0, 10).map((opt: unknown) => String(opt || "").slice(0, 500));
    const rawLang = String(language || "pl").toLowerCase().slice(0, 2);
    const safeLanguage = ALLOWED_LANGUAGES.has(rawLang) ? rawLang : "pl";

    // 2. Identify caller (Non-anonymous registered user vs Guest / Anonymous)
    const authHeader = req.headers.get("Authorization") || "";
    let userId: string | null = null;
    let isRegisteredUser = false;

    const supabaseAdmin = createClient(
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY
    );

    if (authHeader.startsWith("Bearer ")) {
      const token = authHeader.replace("Bearer ", "").trim();
      if (token && token !== SUPABASE_ANON_KEY) {
        try {
          const { data: { user }, error: userErr } = await supabaseAdmin.auth.getUser(token);
          // Anonymous Supabase sessions remain in the guest rate-limit bucket (NV-16)
          if (user && !userErr && !user.is_anonymous) {
            userId = user.id;
            isRegisteredUser = true;
          }
        } catch (err) {
          console.warn("Token verification failed, treating as guest:", err);
        }
      }
    }

    // 3. Determine Rate Limits:
    // Registered users: 20 hints per 15 min, 2s cooldown
    // Guests & anonymous sessions: 5 hints per 15 min, 3s cooldown
    const clientIp = resolveClientIp(req);
    const identifier = isRegisteredUser && userId ? `user:${userId}` : `ip:${clientIp}`;
    const maxRequests = isRegisteredUser ? 20 : 5;
    const windowMinutes = 15;
    const cooldownSeconds = isRegisteredUser ? 2 : 3;

    // 4. Check Rate Limits (Atomic RPC with bounded Memory Fallback, fail-closed default - NV-18)
    let isAllowed = false;
    let rejectReason = "";

    if (SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const { data: rateData, error: rateErr } = await supabaseAdmin.rpc("check_ai_rate_limit", {
          p_identifier: identifier,
          p_max_requests: maxRequests,
          p_window_minutes: windowMinutes,
        });

        if (rateErr || !rateData || typeof rateData.allowed !== "boolean") {
          console.warn("DB rate limit check failed or returned empty, falling back to memory:", rateErr);
          const memCheck = checkMemoryRateLimit(identifier, maxRequests, windowMinutes, cooldownSeconds);
          isAllowed = memCheck.allowed;
          rejectReason = memCheck.reason;
        } else {
          isAllowed = rateData.allowed;
          rejectReason = rateData.reason || "";
        }
      } catch (dbErr) {
        console.warn("DB rate check threw error, using memory fallback:", dbErr);
        const memCheck = checkMemoryRateLimit(identifier, maxRequests, windowMinutes, cooldownSeconds);
        isAllowed = memCheck.allowed;
        rejectReason = memCheck.reason;
      }
    } else {
      const memCheck = checkMemoryRateLimit(identifier, maxRequests, windowMinutes, cooldownSeconds);
      isAllowed = memCheck.allowed;
      rejectReason = memCheck.reason;
    }

    if (!isAllowed) {
      let userFriendlyMsg = "Zbyt wiele zapytań. Odczekaj chwilę przed kolejną podpowiedzią.";
      if (rejectReason === "COOLDOWN") {
        userFriendlyMsg = "Zwolnij! Odczekaj chwilę przed kolejną podpowiedzią.";
      } else if (rejectReason === "LIMIT_EXCEEDED") {
        if (isRegisteredUser) {
          userFriendlyMsg = `Wykorzystano limit podpowiedzi AI (${maxRequests} na ${windowMinutes} min). Odpocznij chwilę i spróbuj ponownie za kilka minut.`;
        } else {
          userFriendlyMsg = `Wykorzystano limit podpowiedzi AI dla gości (${maxRequests} na ${windowMinutes} min). Zaloguj się, aby zwiększyć limit.`;
        }
      }

      return new Response(
        JSON.stringify({
          error: "RATE_LIMIT_EXCEEDED",
          reason: rejectReason,
          message: userFriendlyMsg,
        }),
        {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 5. Call Groq API with pinned model (NV-15)
    const systemPrompt = `Jesteś przyjaznym tutorem pomagającym w nauce. Uczeń próbuje rozwiązać poniższe pytanie testowe.
Podaj krótki fakt teoretyczny potrzebny do rozwiązania problemu, a następnie zadaj naprowadzające pytanie (tzw. metoda sokratyczna).
Bądź zwięzły (Maksymalnie 2-3 krótkie zdania), przyjacielski i pod żadnym pozorem nie podawaj poprawnej odpowiedzi bezpośrednio. Nie powielaj opcji odpowiedzi, jedynie naprowadź ucznia na właściwy trop.
WAŻNE: Odpowiedz w języku (kod języka): ${safeLanguage}`;

    const userPrompt = `Pytanie: ${question}\nMożliwe odpowiedzi: ${options.join(" | ")}`;

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: ALLOWED_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.6,
        max_tokens: 500,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Groq API error:", response.status, errText);
      return new Response(JSON.stringify({ error: "AI provider temporarily unavailable" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await response.json();
    const hint = data.choices?.[0]?.message?.content?.trim() || "Nie potrafię teraz wygenerować podpowiedzi. Spróbuj pomyśleć nieszablonowo!";

    return new Response(JSON.stringify({ hint }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    console.error("Error in generate-hint function:", error);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
