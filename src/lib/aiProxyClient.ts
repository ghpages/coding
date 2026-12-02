import { LANGUAGE_META } from '@/lib/defaults';
import type { ConsoleEntry, Language } from '@/types';

export const DEFAULT_AI_PROXY_ENDPOINT = 'http://127.0.0.1:8788';
const ENDPOINT_STORAGE_KEY = 'coding-pages:ai-proxy-endpoint';
const AI_CHAT_STORAGE_PREFIX = 'coding-pages:ai-chat:';
const MAX_PERSISTED_AI_MESSAGES = 40;

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  error?: boolean;
}

export interface PersistedAiChatSession {
  sessionId: string;
  messages: AiChatMessage[];
}

export type MarkdownSegment =
  | { type: 'text'; text: string }
  | { type: 'code'; lang: string; code: string };

/**
 * Validates and normalizes an ai-proxy endpoint URL. Strictly restricts to loopback
 * (`127.0.0.1` / `localhost`) so editor code is only sent to the user's local relay.
 */
export function normalizeAiProxyEndpoint(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_AI_PROXY_ENDPOINT;
  try {
    const u = new URL(trimmed);
    if (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
    ) {
      return `${u.protocol}//${u.host}`;
    }
  } catch {
    // fall through
  }
  return DEFAULT_AI_PROXY_ENDPOINT;
}

export function loadAiProxyEndpoint(): string {
  try {
    const saved = localStorage.getItem(ENDPOINT_STORAGE_KEY);
    if (saved) return normalizeAiProxyEndpoint(saved);
  } catch {
    // ignore
  }
  return DEFAULT_AI_PROXY_ENDPOINT;
}

export function saveAiProxyEndpoint(raw: string): string {
  const clean = normalizeAiProxyEndpoint(raw);
  try {
    localStorage.setItem(ENDPOINT_STORAGE_KEY, clean);
  } catch {
    // ignore
  }
  return clean;
}

export function loadAiChatSession(
  roomId: string,
  createSessionId: () => string,
): PersistedAiChatSession {
  if (roomId) {
    try {
      const raw = localStorage.getItem(`${AI_CHAT_STORAGE_PREFIX}${roomId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedAiChatSession>;
        const sessionId =
          typeof parsed.sessionId === 'string' && parsed.sessionId.trim()
            ? parsed.sessionId
            : createSessionId();
        const messages = Array.isArray(parsed.messages)
          ? parsed.messages
              .filter(
                (m): m is AiChatMessage =>
                  Boolean(m) &&
                  typeof m.id === 'string' &&
                  (m.role === 'user' || m.role === 'assistant') &&
                  typeof m.content === 'string' &&
                  typeof m.createdAt === 'number',
              )
              .slice(-MAX_PERSISTED_AI_MESSAGES)
          : [];
        return { sessionId, messages };
      }
    } catch {
      // ignore malformed storage
    }
  }
  return { sessionId: createSessionId(), messages: [] };
}

export function saveAiChatSession(roomId: string, session: PersistedAiChatSession): void {
  if (!roomId) return;
  try {
    const key = `${AI_CHAT_STORAGE_PREFIX}${roomId}`;
    if (session.messages.length === 0) {
      localStorage.removeItem(key);
      return;
    }
    const trimmed: PersistedAiChatSession = {
      sessionId: session.sessionId,
      messages: session.messages.slice(-MAX_PERSISTED_AI_MESSAGES),
    };
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

export function clearAiChatSession(roomId: string): void {
  if (!roomId) return;
  try {
    localStorage.removeItem(`${AI_CHAT_STORAGE_PREFIX}${roomId}`);
  } catch {
    // ignore
  }
}

export function clearAllAiChatSessions(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(AI_CHAT_STORAGE_PREFIX)) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

function dedentLines(lines: string[]): string {
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length === 0) return lines.join('\n').trim();
  let minIndent = Infinity;
  for (const l of nonEmpty) {
    const match = l.match(/^[ \t]*/);
    const len = match ? match[0].length : 0;
    if (len < minIndent) minIndent = len;
  }
  if (!Number.isFinite(minIndent) || minIndent === 0) {
    return lines.join('\n');
  }
  return lines.map((l) => (l.trim().length === 0 ? '' : l.slice(minIndent))).join('\n');
}

/**
 * Splits an AI assistant reply into prose segments and fenced code blocks
 * (supporting both top-level and list-indented ``` / ~~~ fences with clean dedenting)
 * so each proposed code block can offer Copy, Preview Diff, and Apply to Editor.
 */
export function parseAiMarkdownSegments(markdown: string): MarkdownSegment[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const segments: MarkdownSegment[] = [];
  let proseBuf: string[] = [];
  let i = 0;

  const flushProse = () => {
    const text = proseBuf.join('\n').trim();
    if (text) segments.push({ type: 'text', text });
    proseBuf = [];
  };

  while (i < lines.length) {
    const openMatch = lines[i].match(/^[ \t]*(`{3,}|~{3,})[ \t]*([a-zA-Z0-9_+-]*)[ \t]*$/);
    if (openMatch) {
      const fenceChar = openMatch[1][0];
      const fenceLen = openMatch[1].length;
      const lang = (openMatch[2] || '').toLowerCase();
      const closeRe = new RegExp(`^[ \\t]*${fenceChar}{${fenceLen},}[ \\t]*$`);

      let endIdx = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (closeRe.test(lines[j])) {
          endIdx = j;
          break;
        }
      }

      if (endIdx !== -1) {
        flushProse();
        const codeLines = lines.slice(i + 1, endIdx);
        segments.push({
          type: 'code',
          lang,
          code: dedentLines(codeLines),
        });
        i = endIdx + 1;
        continue;
      }
    }

    proseBuf.push(lines[i]);
    i++;
  }

  flushProse();

  if (segments.length === 0 && markdown.trim()) {
    segments.push({ type: 'text', text: markdown.trim() });
  }
  return segments;
}

export function buildCodingAssistantMessages(params: {
  language: Language;
  code: string;
  entries: ConsoleEntry[];
  history: AiChatMessage[];
  prompt: string;
  includeContext: boolean;
}): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const meta = LANGUAGE_META[params.language];
  const recentOutput = params.entries
    .slice(-15)
    .map((e) => `[${e.level}] ${e.text}`)
    .join('\n')
    .slice(0, 3000);

  const clippedCode = params.code.slice(0, 16_000);

  const systemParts = [
    `You are an AI pair-programming assistant integrated into coding-pages (${meta.label} / ${meta.filename}).`,
    'Answer concisely in the same language the user writes in (e.g. Traditional Chinese or English).',
    `When the user asks you to edit, fix, refactor, or write code, provide the complete ready-to-apply updated ${meta.filename} inside a single fenced \`\`\`${params.language} code block so the user can preview the diff and click "Apply to Editor" in one click.`,
  ];

  if (params.includeContext) {
    systemParts.push(
      `\nCurrent editor file (${meta.filename}, ${params.language}):\n\`\`\`${params.language}\n${clippedCode}\n\`\`\``,
    );
    if (recentOutput) {
      systemParts.push(`\nLatest console output:\n\`\`\`text\n${recentOutput}\n\`\`\``);
    }
  }

  const turns = params.history
    .filter((m) => !m.error)
    .slice(-8)
    .map((m) => ({
      role: m.role,
      content: m.content,
    }));

  return [
    { role: 'system', content: systemParts.join('\n') },
    ...turns,
    { role: 'user', content: params.prompt },
  ];
}

export async function probeAiProxyHealth(endpoint: string): Promise<boolean> {
  const clean = normalizeAiProxyEndpoint(endpoint);
  try {
    await fetch(`${clean}/healthz`, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
    });
    return true;
  } catch {
    return false;
  }
}

export interface AiChatResponse {
  ok: boolean;
  content: string;
  unauthorizedOrigin?: boolean;
  offline?: boolean;
}

export async function sendAiProxyChat(params: {
  endpoint: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  sessionId: string;
  signal?: AbortSignal;
}): Promise<AiChatResponse> {
  const cleanEndpoint = normalizeAiProxyEndpoint(params.endpoint);
  try {
    const res = await fetch(`${cleanEndpoint}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'local-default',
        user: params.sessionId,
        messages: params.messages,
        stream: false,
      }),
      signal: params.signal,
    });

    const data = (await res.json().catch(() => ({}))) as {
      error?: string | { message?: string };
      choices?: Array<{ message?: { content?: string } }>;
    };

    if (!res.ok) {
      const errMsg =
        typeof data.error === 'string'
          ? data.error
          : data.error?.message || `HTTP ${res.status}`;
      return {
        ok: false,
        unauthorizedOrigin: res.status === 401 || res.status === 403,
        content: errMsg,
      };
    }

    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return { ok: false, content: 'ai-proxy returned an empty response.' };
    }
    return { ok: true, content };
  } catch (err) {
    if (params.signal?.aborted) {
      throw err;
    }
    return {
      ok: false,
      offline: true,
      content:
        err instanceof Error
          ? err.message
          : 'Unable to reach local ai-proxy relay.',
    };
  }
}
