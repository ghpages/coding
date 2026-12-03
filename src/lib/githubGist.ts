/**
 * GitHub Gist URL parser & public API client (`https://api.github.com/gists/<id>`).
 * Uses native CORS `*` JSON responses so Gists render cleanly inside static SPAs
 * without legacy `document.write` embed scripts.
 */

export interface ParsedGistUrl {
  gistId: string;
  owner?: string;
  canonicalUrl: string;
}

export interface GistFileData {
  filename: string;
  language: string;
  content: string;
  size: number;
  rawUrl?: string;
}

export interface GitHubGistData {
  id: string;
  htmlUrl: string;
  description: string;
  ownerLogin: string;
  updatedAt: string;
  files: GistFileData[];
}

const GIST_ID_RE = /^(?:[a-f0-9]{8,40}|\d{1,12})$/i;
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const gistCache = new Map<string, GitHubGistData>();

/**
 * Parses a GitHub Gist URL such as:
 *  - https://gist.github.com/octocat/6cad326836d38bd3a7ae
 *  - https://gist.github.com/6cad326836d38bd3a7ae
 *  - https://gist.github.com/octocat/6cad326836d38bd3a7ae.js
 *  - https://gist.github.com/octocat/6cad326836d38bd3a7ae#file-hello-rb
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
  if (url.hostname !== 'gist.github.com') return null;

  const segments = url.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 1) {
    const gistId = segments[0].replace(/\.js$/i, '');
    if (!GIST_ID_RE.test(gistId)) return null;
    return {
      gistId,
      canonicalUrl: `https://gist.github.com/${gistId}`,
    };
  }

  if (segments.length >= 2) {
    const owner = segments[0];
    const gistId = segments[1].replace(/\.js$/i, '');
    if (!OWNER_RE.test(owner) || !GIST_ID_RE.test(gistId)) return null;
    return {
      gistId,
      owner,
      canonicalUrl: `https://gist.github.com/${owner}/${gistId}`,
    };
  }

  return null;
}

export async function fetchGitHubGist(
  gistId: string,
  signal?: AbortSignal,
): Promise<GitHubGistData> {
  if (!GIST_ID_RE.test(gistId)) {
    throw new Error('Invalid GitHub Gist ID.');
  }

  const cached = gistCache.get(gistId);
  if (cached) return cached;

  const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
    signal,
  });

  if (!res.ok) {
    if (res.status === 404) {
      throw new Error('Gist not found (or private).');
    }
    if (res.status === 403) {
      throw new Error('GitHub API rate limit reached. Open the Gist directly on GitHub.');
    }
    throw new Error(`Failed to load Gist (HTTP ${res.status}).`);
  }

  const raw = (await res.json()) as {
    id?: string;
    html_url?: string;
    description?: string | null;
    updated_at?: string;
    owner?: { login?: string } | null;
    files?: Record<
      string,
      {
        filename?: string;
        language?: string | null;
        content?: string;
        size?: number;
        raw_url?: string;
      }
    >;
  };

  const files: GistFileData[] = Object.values(raw.files ?? {})
    .filter((f): f is NonNullable<typeof f> => Boolean(f && typeof f.filename === 'string'))
    .map((f) => ({
      filename: f.filename!,
      language: f.language || 'Text',
      content: typeof f.content === 'string' ? f.content : '',
      size: typeof f.size === 'number' ? f.size : 0,
      rawUrl: typeof f.raw_url === 'string' ? f.raw_url : undefined,
    }));

  const data: GitHubGistData = {
    id: raw.id || gistId,
    htmlUrl: raw.html_url || `https://gist.github.com/${gistId}`,
    description: (raw.description || '').trim(),
    ownerLogin: raw.owner?.login || 'gist',
    updatedAt: raw.updated_at || '',
    files,
  };

  gistCache.set(gistId, data);
  return data;
}

export function clearGistCache(): void {
  gistCache.clear();
}
