import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GITHUB_DEVICE_CLIENT_ID,
  DEFAULT_GITHUB_DEVICE_PROXY_URL,
  clearGistCache,
  createGitHubGist,
  fetchGitHubGist,
  inferLanguageFromGistFile,
  loadDeviceFlowConfig,
  parseGistInput,
  parseGistUrl,
  pollGitHubDeviceToken,
  requestGitHubDeviceCode,
  selectGistFile,
  updateGitHubGist,
} from './githubGist';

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
      fileHint: 'main-ts',
    });

    expect(
      parseGistUrl('https://gist.githubusercontent.com/octocat/6cad326836d38bd3a7ae/raw/hello.ts'),
    ).toEqual({
      gistId: '6cad326836d38bd3a7ae',
      owner: 'octocat',
      canonicalUrl: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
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

  it('infers room language from Gist filename / API language and parses bare IDs, owner/id & file selection', () => {
    expect(parseGistInput('6cad326836d38bd3a7ae')).toEqual({
      gistId: '6cad326836d38bd3a7ae',
      canonicalUrl: 'https://gist.github.com/6cad326836d38bd3a7ae',
    });
    expect(parseGistInput('octocat/6cad326836d38bd3a7ae')).toEqual({
      gistId: '6cad326836d38bd3a7ae',
      owner: 'octocat',
      canonicalUrl: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
    });
    expect(parseGistInput('gist.github.com/octocat/6cad326836d38bd3a7ae#file-notes-md')).toEqual({
      gistId: '6cad326836d38bd3a7ae',
      owner: 'octocat',
      canonicalUrl: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
      fileHint: 'notes-md',
    });
    const sampleFiles = [
      { filename: 'README.md', language: 'Markdown', content: '# Hi', size: 4 },
      { filename: 'app.swift', language: 'Swift', content: 'print(1)', size: 8 },
    ];
    expect(selectGistFile(sampleFiles, 'app.swift')?.filename).toBe('app.swift');
    expect(selectGistFile(sampleFiles, 'app-swift')?.filename).toBe('app.swift');
    expect(selectGistFile(sampleFiles)?.filename).toBe('README.md');
    expect(inferLanguageFromGistFile('Main.kt', 'Kotlin')).toBe('kotlin');
    expect(inferLanguageFromGistFile('app.dart', 'Dart')).toBe('dart');
    expect(inferLanguageFromGistFile('main.swift', 'Swift')).toBe('swift');
    expect(inferLanguageFromGistFile('main.go', 'Go')).toBe('go');
    expect(inferLanguageFromGistFile('main.rs', 'Rust')).toBe('rust');
    expect(inferLanguageFromGistFile('main.cpp', 'C++')).toBe('cpp');
    expect(inferLanguageFromGistFile('script.py', 'Python')).toBe('python');
    expect(inferLanguageFromGistFile('index.tsx', 'TypeScript')).toBe('typescript');
    expect(inferLanguageFromGistFile('index.js', 'JavaScript')).toBe('javascript');
    expect(inferLanguageFromGistFile('notes.md', 'Markdown')).toBe('markdown');
  });

  it('creates and updates Gists via api.github.com/gists with Bearer auth', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({
          id: 'abcdef123456',
          html_url: 'https://gist.github.com/octocat/abcdef123456',
          description: 'Created',
          public: false,
          owner: { login: 'octocat' },
          files: {
            'README.md': { filename: 'README.md', language: 'Markdown', content: '# Hi', size: 4 },
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: 'abcdef123456',
          html_url: 'https://gist.github.com/octocat/abcdef123456',
          description: 'Updated',
          public: false,
          owner: { login: 'octocat' },
          files: {
            'README.md': { filename: 'README.md', language: 'Markdown', content: '# Hi v2', size: 7 },
          },
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const created = await createGitHubGist('ghp_testtoken', {
      filename: 'README.md',
      content: '# Hi',
      description: 'Created',
      isPublic: false,
    });
    expect(created.id).toBe('abcdef123456');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');

    const updated = await updateGitHubGist('ghp_testtoken', 'abcdef123456', {
      filename: 'README.md',
      content: '# Hi v2',
      description: 'Updated',
    });
    expect(updated.files[0].content).toBe('# Hi v2');
    expect(fetchMock.mock.calls[1][1].method).toBe('PATCH');
  });

  it('runs GitHub Device Flow code request and token polling cleanly', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          device_code: 'dev_123',
          user_code: 'WDJB-MJHT',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 5,
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ error: 'authorization_pending' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'gho_device_token' }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const code = await requestGitHubDeviceCode({
      proxyUrl: 'https://proxy.example.workers.dev/',
      clientId: 'Ov23liTestClient',
    });
    expect(code.userCode).toBe('WDJB-MJHT');

    const pending = await pollGitHubDeviceToken({
      proxyUrl: 'https://proxy.example.workers.dev',
      clientId: 'Ov23liTestClient',
      deviceCode: code.deviceCode,
    });
    expect(pending).toEqual({ status: 'pending' });

    const granted = await pollGitHubDeviceToken({
      proxyUrl: 'https://proxy.example.workers.dev',
      clientId: 'Ov23liTestClient',
      deviceCode: code.deviceCode,
    });
    expect(granted).toEqual({ status: 'ok', accessToken: 'gho_device_token' });
    expect(DEFAULT_GITHUB_DEVICE_CLIENT_ID).toBe('Ov23li87FFRMcfmK5WHM');
    expect(DEFAULT_GITHUB_DEVICE_PROXY_URL).toBe('https://coding.ghpages.workers.dev');
    expect(loadDeviceFlowConfig()).toEqual({
      clientId: 'Ov23li87FFRMcfmK5WHM',
      proxyUrl: 'https://coding.ghpages.workers.dev',
    });

    // Auto-heal stale github.io static URL previously saved in localStorage
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    store.set(
      'coding-pages:github-device-config',
      JSON.stringify({
        clientId: 'Ov23li87FFRMcfmK5WHM',
        proxyUrl: 'https://ghpages.github.io/coding/auth',
      }),
    );
    expect(loadDeviceFlowConfig().proxyUrl).toBe('https://coding.ghpages.workers.dev');
  });
});
