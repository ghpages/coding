import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearGistCache, fetchGitHubGist, parseGistUrl } from './githubGist';

describe('githubGist', () => {
  afterEach(() => {
    clearGistCache();
    vi.unstubAllGlobals();
  });

  it('parses valid GitHub Gist URLs and rejects invalid/non-gist URLs', () => {
    expect(parseGistUrl('https://gist.github.com/octocat/6cad326836d38bd3a7ae')).toEqual({
      gistId: '6cad326836d38bd3a7ae',
      owner: 'octocat',
      canonicalUrl: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
    });

    expect(parseGistUrl('https://gist.github.com/octocat/6cad326836d38bd3a7ae.js')).toEqual({
      gistId: '6cad326836d38bd3a7ae',
      owner: 'octocat',
      canonicalUrl: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
    });

    expect(parseGistUrl('https://gist.github.com/6cad326836d38bd3a7ae#file-main-ts')).toEqual({
      gistId: '6cad326836d38bd3a7ae',
      canonicalUrl: 'https://gist.github.com/6cad326836d38bd3a7ae',
    });

    expect(parseGistUrl('https://github.com/octocat/hello-world')).toBeNull();
    expect(parseGistUrl('javascript:alert(1)')).toBeNull();
    expect(parseGistUrl('https://gist.github.com/octocat/not-a-gist!')).toBeNull();
  });

  it('fetches and caches public gist files from api.github.com', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        id: '6cad326836d38bd3a7ae',
        html_url: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
        description: 'Hello world gist',
        owner: { login: 'octocat' },
        updated_at: '2026-01-01T00:00:00Z',
        files: {
          'hello.ts': {
            filename: 'hello.ts',
            language: 'TypeScript',
            content: 'console.log("hi");',
            size: 18,
          },
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchGitHubGist('6cad326836d38bd3a7ae');
    const second = await fetchGitHubGist('6cad326836d38bd3a7ae');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.ownerLogin).toBe('octocat');
    expect(first.files).toHaveLength(1);
    expect(first.files[0].filename).toBe('hello.ts');
    expect(second).toBe(first);
  });
});
