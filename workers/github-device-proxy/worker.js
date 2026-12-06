/**
 * Stateless CORS proxy for GitHub OAuth Device Flow (Scheme A).
 * Stores ZERO secrets (no client_secret needed for Device Flow).
 * Strictly allowlists ONLY:
 *   - POST /login/device/code
 *   - POST /login/oauth/access_token
 *
 * Deploy free on Cloudflare Workers (100k req/day free tier):
 *   1. Create a GitHub OAuth App -> check "Enable Device Flow" -> copy Client ID.
 *   2. Deploy this file as a Cloudflare Worker (optionally set ALLOWED_ORIGINS env var).
 *   3. Paste your Client ID + Worker URL into coding-pages' Gist modal (or Vite env vars:
 *      VITE_GITHUB_DEVICE_CLIENT_ID & VITE_GITHUB_DEVICE_PROXY_URL).
 */

const ALLOWED_PATHS = new Set(['/login/device/code', '/login/oauth/access_token']);

function parseAllowedOrigins(env) {
  return (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function isOriginAllowed(origin, env) {
  const allowedList = parseAllowedOrigins(env);
  if (allowedList.length === 0) return false;
  if (!origin) return false;
  return allowedList.includes(origin);
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowOrigin = isOriginAllowed(origin, env) ? origin : 'null';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const headers = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    const origin = request.headers.get('Origin') || '';
    if (!isOriginAllowed(origin, env)) {
      return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
        status: 403,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    if (request.method !== 'POST' || !ALLOWED_PATHS.has(url.pathname)) {
      return new Response(JSON.stringify({ error: 'Not allowed' }), {
        status: 404,
        headers: { ...headers, 'Content-Type': 'application/json' },
      });
    }

    const upstream = await fetch(`https://github.com${url.pathname}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': request.headers.get('Content-Type') || 'application/x-www-form-urlencoded',
        'User-Agent': 'coding-pages-device-flow-proxy',
      },
      body: await request.text(),
    });

    const body = await upstream.text();
    return new Response(body, {
      status: upstream.status,
      headers: {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
      },
    });
  },
};
