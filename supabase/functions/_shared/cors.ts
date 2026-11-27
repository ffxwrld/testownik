const DEFAULT_ALLOWED_ORIGINS = [
  'https://testownik.app',
  'https://www.testownik.app',
  'https://demo.testownik.app',
];

const LOCALHOST_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function getAllowedOrigins(): Set<string> {
  const extra = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);
}

function resolveAllowedOrigin(origin: string | null): string {
  if (!origin) return DEFAULT_ALLOWED_ORIGINS[0];
  // Packaged Electron app loads via file:// which sends Origin: null
  if (origin === 'null') return 'null';
  if (LOCALHOST_ORIGIN_RE.test(origin)) return origin;
  if (getAllowedOrigins().has(origin)) return origin;
  return DEFAULT_ALLOWED_ORIGINS[0];
}

export function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  return {
    'Access-Control-Allow-Origin': resolveAllowedOrigin(origin),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
