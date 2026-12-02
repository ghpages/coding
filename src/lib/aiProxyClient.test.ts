import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AI_PROXY_ENDPOINT,
  buildCodingAssistantMessages,
  clearAiChatSession,
  clearAllAiChatSessions,
  loadAiChatSession,
  normalizeAiProxyEndpoint,
  parseAiMarkdownSegments,
  saveAiChatSession,
  sendAiProxyChat,
} from './aiProxyClient';

describe('aiProxyClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('restricts ai-proxy endpoints to loopback hosts only', () => {
    expect(normalizeAiProxyEndpoint('http://127.0.0.1:8788/')).toBe('http://127.0.0.1:8788');
    expect(normalizeAiProxyEndpoint('http://localhost:9999/v1')).toBe('http://localhost:9999');
    expect(normalizeAiProxyEndpoint('https://evil.example.com:8788')).toBe(
      DEFAULT_AI_PROXY_ENDPOINT,
    );
    expect(normalizeAiProxyEndpoint('not-a-url')).toBe(DEFAULT_AI_PROXY_ENDPOINT);
  });

  it('extracts prose and fenced code blocks cleanly from assistant replies', () => {
    const md = [
      'Here is the fixed version:',
      '```typescript',
      'const add = (a: number, b: number) => a + b;',
      'console.log(add(2, 3));',
      '```',
      'This avoids string concatenation.',
    ].join('\n');

    const segments = parseAiMarkdownSegments(md);
    expect(segments).toHaveLength(3);
    expect(segments[0]).toEqual({ type: 'text', text: 'Here is the fixed version:' });
    expect(segments[1]).toEqual({
      type: 'code',
      lang: 'typescript',
      code: 'const add = (a: number, b: number) => a + b;\nconsole.log(add(2, 3));',
    });
    expect(segments[2]).toEqual({ type: 'text', text: 'This avoids string concatenation.' });
  });

  it('builds system context with current file and console output when includeContext is true', () => {
    const messages = buildCodingAssistantMessages({
      language: 'python',
      code: 'print(1 + 1)',
      entries: [{ id: '1', level: 'log', text: '2', timestamp: 1 }],
      history: [],
      prompt: 'Explain this code',
      includeContext: true,
    });

    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('main.py');
    expect(messages[0].content).toContain('print(1 + 1)');
    expect(messages[0].content).toContain('[log] 2');
    expect(messages[messages.length - 1]).toEqual({
      role: 'user',
      content: 'Explain this code',
    });
  });

  it('calls /v1/chat/completions and classifies 403 unauthorized origin clearly', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ message: { content: 'Looks clean!' } }],
          }),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 403,
          json: async () => ({ error: { message: 'Origin not allowed' } }),
        }),
    );

    const okRes = await sendAiProxyChat({
      endpoint: 'http://127.0.0.1:8788',
      messages: [{ role: 'user', content: 'hi' }],
      sessionId: 'sess-1',
    });
    expect(okRes).toEqual({ ok: true, content: 'Looks clean!' });

    const deniedRes = await sendAiProxyChat({
      endpoint: 'http://127.0.0.1:8788',
      messages: [{ role: 'user', content: 'hi' }],
      sessionId: 'sess-1',
    });
    expect(deniedRes.ok).toBe(false);
    expect(deniedRes.unauthorizedOrigin).toBe(true);
    expect(deniedRes.content).toContain('Origin not allowed');
  });

  it('persists, isolates, and clears AI chat sessions per roomId', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      get length() {
        return store.size;
      },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });

    saveAiChatSession('room-a', {
      sessionId: 'sess-a',
      messages: [{ id: '1', role: 'user', content: 'Hello A', createdAt: 100 }],
    });
    saveAiChatSession('room-b', {
      sessionId: 'sess-b',
      messages: [{ id: '2', role: 'user', content: 'Hello B', createdAt: 200 }],
    });

    expect(loadAiChatSession('room-a', () => 'fallback')).toEqual({
      sessionId: 'sess-a',
      messages: [{ id: '1', role: 'user', content: 'Hello A', createdAt: 100 }],
    });
    expect(loadAiChatSession('room-b', () => 'fallback')).toEqual({
      sessionId: 'sess-b',
      messages: [{ id: '2', role: 'user', content: 'Hello B', createdAt: 200 }],
    });

    clearAiChatSession('room-a');
    expect(loadAiChatSession('room-a', () => 'fresh-a')).toEqual({
      sessionId: 'fresh-a',
      messages: [],
    });
    expect(loadAiChatSession('room-b', () => 'fresh-b').messages).toHaveLength(1);

    clearAllAiChatSessions();
    expect(loadAiChatSession('room-b', () => 'fresh-b').messages).toHaveLength(0);
  });
});
