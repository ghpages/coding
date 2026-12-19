import type { Language } from '@/types';

/**
 * GitHub Gist URL parser, public/authenticated REST API client (`https://api.github.com/gists`),
 * and zero-backend GitHub auth helpers:
 *   - Scheme A: GitHub OAuth Device Flow (client_id + stateless CORS proxy worker, no client_secret)
 *   - Scheme B: Fine-grained / Gist-only Personal Access Token (direct browser -> api.github.com, zero proxy)
 */

export interface ParsedGistUrl {
  gistId: string;
  owner?: string;
  canonicalUrl: string;
  fileHint?: string;
}

export interface GistFileData {
  filename: string;
  language: string;
  content: string;
  size: number;
  rawUrl?: string;
  truncated?: boolean;
}

export interface GitHubGistData {
  id: string;
  htmlUrl: string;
  description: string;
  ownerLogin: string;
  updatedAt: string;
  isPublic?: boolean;
  files: GistFileData[];
}

export interface GitHubUserProfile {
  login: string;
  name?: string;
  avatarUrl?: string;
}

export interface StoredGitHubAuth {
  token: string;
  login: string;
  avatarUrl?: string;
  method: 'device-flow' | 'pat';
}

export interface GitHubDeviceFlowConfig {
  clientId: string;
  proxyUrl: string;
}

export interface GitHubDeviceCodeResponse {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export type GitHubDevicePollResult =
  | { status: 'ok'; accessToken: string }
  | { status: 'pending' }
  | { status: 'slow_down'; interval: number }
  | { status: 'expired' | 'denied' | 'error'; message: string };

const GIST_ID_RE = /^(?:[a-f0-9]{8,40}|\d{1,12})$/i;
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GITHUB_AUTH_STORAGE_KEY = 'coding-pages:github-auth';
const GITHUB_DEVICE_CONFIG_KEY = 'coding-pages:github-device-config';

export const DEFAULT_GITHUB_DEVICE_CLIENT_ID = 'Ov23li87FFRMcfmK5WHM';
export const DEFAULT_GITHUB_DEVICE_PROXY_URL = 'https://coding.ghpages.workers.dev';
export const DEFAULT_GITHUB_OAUTH_REDIRECT_URI = 'https://ghpages.github.io/coding/auth';
export const FINE_GRAINED_PAT_URL =
  'https://github.com/settings/personal-access-tokens/new?name=coding-pages&description=Publish+and+update+Gists+from+coding-pages&gist=write';
export const CLASSIC_GIST_PAT_URL =
  'https://github.com/settings/tokens/new?description=coding-pages+(gist+only)&scopes=gist';

const gistCache = new Map<string, GitHubGistData>();

function normalizeProxyBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function extractGistFileHint(hash: string): string | undefined {
  const clean = hash.startsWith('#') ? hash.slice(1).trim() : hash.trim();
  if (!clean.toLowerCase().startsWith('file-')) return undefined;
  const slug = clean.slice('file-'.length).trim();
  return slug || undefined;
}

function normalizeGistFileSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Selects the preferred file from a multi-file Gist when `?file=` or `#file-...` is specified,
 * falling back to the first available file.
 */
export function selectGistFile(
  files: GistFileData[],
  preferredFile?: string | null,
): GistFileData | null {
  if (files.length === 0) return null;
  const rawPref = preferredFile?.trim();
  if (rawPref) {
    const lowerPref = rawPref.toLowerCase();
    const exact = files.find((f) => f.filename.toLowerCase() === lowerPref);
    if (exact) return exact;
    const slugPref = normalizeGistFileSlug(rawPref.replace(/^file-/i, ''));
    if (slugPref) {
      const bySlug = files.find((f) => normalizeGistFileSlug(f.filename) === slugPref);
      if (bySlug) return bySlug;
    }
  }
  return files[0];
}

/**
 * Parses a GitHub Gist URL such as:
 *  - https://gist.github.com/octocat/6cad326836d38bd3a7ae
 *  - https://gist.github.com/6cad326836d38bd3a7ae
 *  - https://gist.github.com/octocat/6cad326836d38bd3a7ae.js
 *  - https://gist.github.com/octocat/6cad326836d38bd3a7ae#file-hello-rb
 *  - https://gist.githubusercontent.com/octocat/6cad326836d38bd3a7ae/raw/...
 */
export function parseGistUrl(raw: string): ParsedGistUrl | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.hostname !== 'gist.github.com' && url.hostname !== 'gist.githubusercontent.com') {
    return null;
  }

  const fileHint = extractGistFileHint(url.hash);
  const segments = url.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 1) {
    const gistId = segments[0].replace(/\.(?:js|git)$/i, '');
    if (!GIST_ID_RE.test(gistId)) return null;
    return {
      gistId,
      canonicalUrl: `https://gist.github.com/${gistId}`,
      ...(fileHint ? { fileHint } : {}),
    };
  }

  if (segments.length >= 2) {
    const owner = segments[0];
    const gistId = segments[1].replace(/\.(?:js|git)$/i, '');
    if (!OWNER_RE.test(owner) || !GIST_ID_RE.test(gistId)) return null;
    return {
      gistId,
      owner,
      canonicalUrl: `https://gist.github.com/${owner}/${gistId}`,
      ...(fileHint ? { fileHint } : {}),
    };
  }

  return null;
}

/**
 * Accepts:
 *  - Full `https://gist.github.com/...` or `https://gist.githubusercontent.com/...` URL
 *  - Scheme-less `gist.github.com/<owner>/<id>` or `gist.github.com/<id>`
 *  - Shorthand `<owner>/<id>` (e.g. `?gist=octocat/6cad326836d38bd3a7ae`)
 *  - Bare Gist ID (e.g. `?gist=6cad326836d38bd3a7ae`)
 */
export function parseGistInput(raw: string): ParsedGistUrl | null {
  const fromUrl = parseGistUrl(raw);
  if (fromUrl) return fromUrl;

  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^gist\.github(?:usercontent)?\.com\//i.test(trimmed)) {
    const withScheme = parseGistUrl(`https://${trimmed}`);
    if (withScheme) return withScheme;
  }

  const hashIdx = trimmed.indexOf('#');
  const pathPart = (hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed).replace(/^\/+|\/+$/g, '');
  const fileHint = hashIdx >= 0 ? extractGistFileHint(trimmed.slice(hashIdx)) : undefined;

  if (pathPart.includes('/')) {
    const parts = pathPart.split('/').filter(Boolean);
    if (parts.length === 2) {
      const owner = parts[0];
      const gistId = parts[1].replace(/\.(?:js|git)$/i, '');
      if (OWNER_RE.test(owner) && GIST_ID_RE.test(gistId)) {
        return {
          gistId,
          owner,
          canonicalUrl: `https://gist.github.com/${owner}/${gistId}`,
          ...(fileHint ? { fileHint } : {}),
        };
      }
    }
    return null;
  }

  const bareId = pathPart.replace(/\.(?:js|git)$/i, '');
  if (GIST_ID_RE.test(bareId)) {
    return {
      gistId: bareId,
      canonicalUrl: `https://gist.github.com/${bareId}`,
      ...(fileHint ? { fileHint } : {}),
    };
  }
  return null;
}

/**
 * Maps a Gist filename / GitHub API language to the closest `coding-pages` editor language.
 */
export function inferLanguageFromGistFile(
  filename: string,
  apiLanguage?: string | null,
): Language {
  const lowerFile = filename.trim().toLowerCase();
  const lowerLang = (apiLanguage ?? '').trim().toLowerCase();

  if (
    lowerFile.endsWith('.md') ||
    lowerFile.endsWith('.markdown') ||
    lowerFile.endsWith('.mdx') ||
    lowerLang === 'markdown'
  ) {
    return 'markdown';
  }
  if (lowerFile.endsWith('.kt') || lowerFile.endsWith('.kts') || lowerLang === 'kotlin') {
    return 'kotlin';
  }
  if (lowerFile.endsWith('.dart') || lowerLang === 'dart') {
    return 'dart';
  }
  if (lowerFile.endsWith('.swift') || lowerLang === 'swift') {
    return 'swift';
  }
  if (lowerFile.endsWith('.go') || lowerLang === 'go' || lowerLang === 'golang') {
    return 'go';
  }
  if (lowerFile.endsWith('.rs') || lowerLang === 'rust') {
    return 'rust';
  }
  if (
    lowerFile.endsWith('.cpp') ||
    lowerFile.endsWith('.cc') ||
    lowerFile.endsWith('.cxx') ||
    lowerFile.endsWith('.hpp') ||
    lowerFile.endsWith('.hh') ||
    lowerLang === 'c++' ||
    lowerLang === 'cpp'
  ) {
    return 'cpp';
  }
  if (lowerFile.endsWith('.py') || lowerLang === 'python') {
    return 'python';
  }
  if (
    lowerFile.endsWith('.ts') ||
    lowerFile.endsWith('.tsx') ||
    lowerFile.endsWith('.mts') ||
    lowerLang === 'typescript'
  ) {
    return 'typescript';
  }
  if (
    lowerFile.endsWith('.js') ||
    lowerFile.endsWith('.jsx') ||
    lowerFile.endsWith('.mjs') ||
    lowerFile.endsWith('.cjs') ||
    lowerLang === 'javascript'
  ) {
    return 'javascript';
  }
  return 'markdown';
}

interface RawGistApiResponse {
  id?: string;
  html_url?: string;
  description?: string | null;
  updated_at?: string;
  public?: boolean;
  owner?: { login?: string } | null;
  files?: Record<
    string,
    {
      filename?: string;
      language?: string | null;
      content?: string;
      size?: number;
      raw_url?: string;
      truncated?: boolean;
    }
  >;
}

function normalizeGistApiResponse(raw: RawGistApiResponse, fallbackId: string): GitHubGistData {
  const files: GistFileData[] = Object.values(raw.files ?? {})
    .filter((f): f is NonNullable<typeof f> => Boolean(f && typeof f.filename === 'string'))
    .map((f) => ({
      filename: f.filename!,
      language: f.language || 'Text',
      content: typeof f.content === 'string' ? f.content : '',
      size: typeof f.size === 'number' ? f.size : 0,
      rawUrl: typeof f.raw_url === 'string' ? f.raw_url : undefined,
      truncated: Boolean(f.truncated),
    }));

  return {
    id: raw.id || fallbackId,
    htmlUrl: raw.html_url || `https://gist.github.com/${fallbackId}`,
    description: (raw.description || '').trim(),
    ownerLogin: raw.owner?.login || 'gist',
    updatedAt: raw.updated_at || '',
    isPublic: typeof raw.public === 'boolean' ? raw.public : undefined,
    files,
  };
}

export async function fetchGitHubGist(
  gistId: string,
  signal?: AbortSignal,
  options?: { token?: string | null; bypassCache?: boolean },
): Promise<GitHubGistData> {
  if (!GIST_ID_RE.test(gistId)) {
    throw new Error('Invalid GitHub Gist ID.');
  }

  if (!options?.bypassCache) {
    const cached = gistCache.get(gistId);
    if (cached) return cached;
  }

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (options?.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    headers,
    signal,
  });

  if (!res.ok) {
    if (res.status === 404) {
      throw new Error('Gist not found (or private).');
    }
    if (res.status === 401) {
      throw new Error('GitHub token is invalid or expired.');
    }
    if (res.status === 403) {
      throw new Error('GitHub API rate limit reached. Sign in with GitHub or open the Gist directly.');
    }
    throw new Error(`Failed to load Gist (HTTP ${res.status}).`);
  }

  const raw = (await res.json()) as RawGistApiResponse;
  const data = normalizeGistApiResponse(raw, gistId);
  // Fetch full raw content if GitHub API truncated a large file
  for (const file of data.files) {
    if (file.truncated && file.rawUrl) {
      try {
        const rawRes = await fetch(file.rawUrl, { signal });
        if (rawRes.ok) {
          file.content = await rawRes.text();
          file.truncated = false;
        }
      } catch {
        // keep API snippet if raw_url fails
      }
    }
  }
  gistCache.set(gistId, data);
  return data;
}

export async function verifyGitHubToken(
  token: string,
  signal?: AbortSignal,
): Promise<GitHubUserProfile> {
  const clean = token.trim();
  if (!clean) {
    throw new Error('Please paste a GitHub token.');
  }
  const res = await fetch('https://api.github.com/user', {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${clean}`,
    },
    signal,
  });
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('Invalid or expired GitHub token.');
    }
    throw new Error(`GitHub authentication failed (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    login?: string;
    name?: string | null;
    avatar_url?: string | null;
  };
  if (!data.login) {
    throw new Error('Unexpected GitHub /user response.');
  }
  return {
    login: data.login,
    name: data.name ?? undefined,
    avatarUrl: data.avatar_url ?? undefined,
  };
}

export async function createGitHubGist(
  token: string,
  params: {
    filename: string;
    content: string;
    description?: string;
    isPublic?: boolean;
  },
): Promise<GitHubGistData> {
  const filename = params.filename.trim() || 'README.md';
  const content = params.content.length > 0 ? params.content : ' ';
  const res = await fetch('https://api.github.com/gists', {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      description: params.description?.trim() ?? '',
      public: Boolean(params.isPublic),
      files: {
        [filename]: { content },
      },
    }),
  });

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('GitHub token expired or unauthorized. Please sign in again.');
    }
    if (res.status === 403 || res.status === 404) {
      throw new Error('Token lacks Gist write permission (`gist` scope / Gists: Read & write).');
    }
    throw new Error(`Failed to publish Gist (HTTP ${res.status}).`);
  }

  const raw = (await res.json()) as RawGistApiResponse;
  const data = normalizeGistApiResponse(raw, raw.id || '');
  if (data.id) {
    gistCache.set(data.id, data);
  }
  return data;
}

export async function updateGitHubGist(
  token: string,
  gistId: string,
  params: {
    filename: string;
    content: string;
    description?: string;
  },
): Promise<GitHubGistData> {
  if (!GIST_ID_RE.test(gistId)) {
    throw new Error('Invalid GitHub Gist ID.');
  }
  const filename = params.filename.trim() || 'README.md';
  const content = params.content.length > 0 ? params.content : ' ';
  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    method: 'PATCH',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...(params.description !== undefined ? { description: params.description.trim() } : {}),
      files: {
        [filename]: { content },
      },
    }),
  });

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('GitHub token expired or unauthorized. Please sign in again.');
    }
    if (res.status === 403 || res.status === 404) {
      throw new Error('Cannot update this Gist (you may not own it, or token lacks Gist write permission).');
    }
    throw new Error(`Failed to update Gist (HTTP ${res.status}).`);
  }

  const raw = (await res.json()) as RawGistApiResponse;
  const data = normalizeGistApiResponse(raw, gistId);
  gistCache.set(gistId, data);
  return data;
}

// --- Scheme A: GitHub OAuth Device Flow (no client_secret, via stateless CORS proxy) ---

export async function requestGitHubDeviceCode(params: {
  proxyUrl: string;
  clientId: string;
  scope?: string;
  signal?: AbortSignal;
}): Promise<GitHubDeviceCodeResponse> {
  const base = normalizeProxyBase(params.proxyUrl);
  const clientId = params.clientId.trim();
  if (!base || !clientId) {
    throw new Error('Device Flow requires both a GitHub OAuth Client ID and a CORS proxy URL.');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    scope: params.scope ?? 'gist',
  });

  const res = await fetch(`${base}/login/device/code`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: params.signal,
  });

  if (!res.ok) {
    if (res.status === 405) {
      throw new Error(
        `Device Flow proxy returned HTTP 405 (static pages like github.io cannot handle POST). Use ${DEFAULT_GITHUB_DEVICE_PROXY_URL}.`,
      );
    }
    throw new Error(`Device Flow init failed (HTTP ${res.status}). Check your CORS proxy & Client ID.`);
  }

  const json = (await res.json()) as {
    device_code?: string;
    user_code?: string;
    verification_uri?: string;
    expires_in?: number;
    interval?: number;
    error_description?: string;
    error?: string;
  };

  if (json.error || !json.device_code || !json.user_code) {
    throw new Error(json.error_description || json.error || 'GitHub did not return a device code.');
  }

  return {
    deviceCode: json.device_code,
    userCode: json.user_code,
    verificationUri: json.verification_uri || 'https://github.com/login/device',
    expiresIn: typeof json.expires_in === 'number' ? json.expires_in : 900,
    interval: typeof json.interval === 'number' ? Math.max(5, json.interval) : 5,
  };
}

export async function pollGitHubDeviceToken(params: {
  proxyUrl: string;
  clientId: string;
  deviceCode: string;
  signal?: AbortSignal;
}): Promise<GitHubDevicePollResult> {
  const base = normalizeProxyBase(params.proxyUrl);
  const body = new URLSearchParams({
    client_id: params.clientId.trim(),
    device_code: params.deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  });

  const res = await fetch(`${base}/login/oauth/access_token`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    signal: params.signal,
  });

  if (!res.ok) {
    return { status: 'error', message: `Polling failed (HTTP ${res.status}).` };
  }

  const json = (await res.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
    interval?: number;
  };

  if (json.access_token) {
    return { status: 'ok', accessToken: json.access_token };
  }
  if (json.error === 'authorization_pending') {
    return { status: 'pending' };
  }
  if (json.error === 'slow_down') {
    return { status: 'slow_down', interval: typeof json.interval === 'number' ? json.interval : 10 };
  }
  if (json.error === 'expired_token') {
    return { status: 'expired', message: 'Device code expired. Please start again.' };
  }
  if (json.error === 'access_denied') {
    return { status: 'denied', message: 'Authorization was cancelled on GitHub.' };
  }
  return {
    status: 'error',
    message: json.error_description || json.error || 'Unknown Device Flow error.',
  };
}

// --- Client-side localStorage persistence ---

export function loadGitHubAuth(): StoredGitHubAuth | null {
  try {
    const raw = localStorage.getItem(GITHUB_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredGitHubAuth>;
    if (typeof parsed.token === 'string' && parsed.token && typeof parsed.login === 'string') {
      return {
        token: parsed.token,
        login: parsed.login,
        avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : undefined,
        method: parsed.method === 'device-flow' ? 'device-flow' : 'pat',
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveGitHubAuth(auth: StoredGitHubAuth): void {
  try {
    localStorage.setItem(GITHUB_AUTH_STORAGE_KEY, JSON.stringify(auth));
  } catch {
    // ignore
  }
}

export function clearGitHubAuth(): void {
  try {
    localStorage.removeItem(GITHUB_AUTH_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function isStaleOrStaticProxyUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase();
    return (
      host.endsWith('.github.io') ||
      host === 'github.com' ||
      host === 'coding-github-device-proxy.ghpages.workers.dev'
    );
  } catch {
    return true;
  }
}

export function loadDeviceFlowConfig(): GitHubDeviceFlowConfig {
  const envClientId =
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GITHUB_DEVICE_CLIENT_ID ??
    '';
  const envProxyUrl =
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GITHUB_DEVICE_PROXY_URL ??
    '';
  const fallbackClientId = (envClientId || DEFAULT_GITHUB_DEVICE_CLIENT_ID).trim();
  const fallbackProxyUrl = (envProxyUrl || DEFAULT_GITHUB_DEVICE_PROXY_URL).trim();

  try {
    const raw = localStorage.getItem(GITHUB_DEVICE_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GitHubDeviceFlowConfig>;
      const savedProxy = parsed.proxyUrl?.trim() ?? '';
      const healedProxy =
        !savedProxy || isStaleOrStaticProxyUrl(savedProxy) ? fallbackProxyUrl : savedProxy;
      const resolved = {
        clientId: parsed.clientId?.trim() || fallbackClientId,
        proxyUrl: healedProxy,
      };
      if (healedProxy !== savedProxy) {
        saveDeviceFlowConfig(resolved);
      }
      return resolved;
    }
  } catch {
    // ignore
  }

  return {
    clientId: fallbackClientId,
    proxyUrl: fallbackProxyUrl,
  };
}

export function saveDeviceFlowConfig(config: GitHubDeviceFlowConfig): void {
  try {
    localStorage.setItem(
      GITHUB_DEVICE_CONFIG_KEY,
      JSON.stringify({
        clientId: config.clientId.trim(),
        proxyUrl: config.proxyUrl.trim(),
      }),
    );
  } catch {
    // ignore
  }
}

export function clearGistCache(): void {
  gistCache.clear();
}
