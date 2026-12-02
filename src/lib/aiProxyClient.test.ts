import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AI_PROXY_ENDPOINT,
  buildCodingAssistantMessages,
  normalizeAiProxyEndpoint,
  parseAiMarkdownSegments,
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
});
