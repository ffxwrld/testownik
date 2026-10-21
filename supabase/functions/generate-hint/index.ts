import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { corsHeaders } from "../_shared/cors.ts";

const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// In-memory fallback rate limiter (per instance) in case DB is temporarily unreachable
const memoryRateLimits = new Map<string, { count: number; windowStart: number; lastRequest: number }>();

function checkMemoryRateLimit(identifier: string, maxRequests: number, windowMinutes: number, cooldownSeconds: number) {
  const now = Date.now();
  const windowMs = windowMinutes * 60 * 1000;
  const cooldownMs = cooldownSeconds * 1000;
  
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

serve(async (req: Request) => {
  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    
    if (body.list_models) {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { "Authorization": `Bearer ${GROQ_API_KEY}` }
      });
      const data = await res.json();
      return new Response(JSON.stringify(data), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let { question, options, language = 'pl' } = body;

    if (!question || typeof question !== 'string' || question.trim().length === 0) {
      return new Response(JSON.stringify({ error: "Missing or invalid question" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!GROQ_API_KEY) {
      return new Response(JSON.stringify({ error: "API Key not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1. Sanitize & clamp input sizes to protect tokens and prevent prompt injection
    question = question.slice(0, 2000).trim();
    if (!Array.isArray(options)) {
      options = [];
    }
    options = options.slice(0, 10).map((opt: unknown) => String(opt || '').slice(0, 500));
    language = String(language || 'pl').slice(0, 10);

    // 2. Identify caller (Authenticated user vs Guest)
    const authHeader = req.headers.get("Authorization") || "";
    let userId: string | null = null;
    let isUserAuthenticated = false;

    const supabaseAdmin = createClient(
      SUPABASE_URL, 
      SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY
    );

    if (authHeader.startsWith("Bearer ")) {
      const token = authHeader.replace("Bearer ", "").trim();
      if (token && token !== SUPABASE_ANON_KEY) {
        try {
          const { data: { user }, error: userErr } = await supabaseAdmin.auth.getUser(token);
          if (user && !userErr) {
            userId = user.id;
            isUserAuthenticated = true;
          }
        } catch (err) {
          console.warn("Token verification failed, treating as guest:", err);
        }
      }
    }

    // 3. Determine Rate Limits:
    // Registered / Authenticated users: 20 hints per 15 min, 2s cooldown
    // Unauthenticated guests: 5 hints per 15 min, 3s cooldown
    const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || 
                     req.headers.get("cf-connecting-ip") || 
                     req.headers.get("x-real-ip") || 
                     "guest_client";
    
    const identifier = isUserAuthenticated && userId ? `user:${userId}` : `ip:${clientIp}`;
    const maxRequests = isUserAuthenticated ? 20 : 5;
    const windowMinutes = 15;
    const cooldownSeconds = isUserAuthenticated ? 2 : 3;

    // 4. Check Rate Limits (Atomic RPC with Memory Fallback)
    let isAllowed = true;
    let rejectReason = "";

    if (SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const { data: rateData, error: rateErr } = await supabaseAdmin.rpc("check_ai_rate_limit", {
          p_identifier: identifier,
          p_max_requests: maxRequests,
          p_window_minutes: windowMinutes,
        });

        if (rateErr) {
          console.warn("DB rate limit check failed, falling back to memory:", rateErr);
          const memCheck = checkMemoryRateLimit(identifier, maxRequests, windowMinutes, cooldownSeconds);
          isAllowed = memCheck.allowed;
          rejectReason = memCheck.reason;
        } else if (rateData) {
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
        if (isUserAuthenticated) {
          userFriendlyMsg = `Wykorzystano limit podpowiedzi AI (${maxRequests} na ${windowMinutes} min). Odpocznij chwilę i spróbuj ponownie za kilka minut.`;
        } else {
          userFriendlyMsg = `Wykorzystano limit podpowiedzi AI dla gości (${maxRequests} na ${windowMinutes} min). Zaloguj się, aby zwiększyć limit.`;
        }
      }

      return new Response(
        JSON.stringify({ 
          error: "RATE_LIMIT_EXCEEDED", 
          reason: rejectReason,
          message: userFriendlyMsg 
        }),
        {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 5. Call Groq API
    const systemPrompt = `Jesteś przyjaznym tutorem pomagającym w nauce. Uczeń próbuje rozwiązać poniższe pytanie testowe.
Podaj krótki fakt teoretyczny potrzebny do rozwiązania problemu, a następnie zadaj naprowadzające pytanie (tzw. metoda sokratyczna).
Bądź zwięzły (Maksymalnie 2-3 krótkie zdania), przyjacielski i pod żadnym pozorem nie podawaj poprawnej odpowiedzi bezpośrednio. Nie powielaj opcji odpowiedzi, jedynie naprowadź ucznia na właściwy trop.
WAŻNE: Odpowiedz w języku (kod języka): ${language}`;

    const userPrompt = `Pytanie: ${question}\nMożliwe odpowiedzi: ${options.join(" | ")}`;

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: body.model || "openai/gpt-oss-20b",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature: 0.6,
        max_tokens: 500,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Groq API error:", errText);
      return new Response(JSON.stringify({ error: `Groq API Error: ${errText}` }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await response.json();
    const hint = data.choices?.[0]?.message?.content?.trim() || "Nie potrafię teraz wygenerować podpowiedzi. Spróbuj pomyśleć nieszablonowo!";

    return new Response(JSON.stringify({ hint }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("Error in generate-hint function:", error);
    return new Response(JSON.stringify({ error: `Function Error: ${error.message}` }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
