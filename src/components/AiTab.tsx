import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  GitCompare,
  Loader2,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import { MarkdownText } from '@/components/MarkdownText';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  type AiChatMessage,
  buildCodingAssistantMessages,
  clearAiChatSession,
  loadAiChatSession,
  loadAiProxyEndpoint,
  parseAiMarkdownSegments,
  probeAiProxyHealth,
  saveAiChatSession,
  saveAiProxyEndpoint,
  sendAiProxyChat,
} from '@/lib/aiProxyClient';
import { copyText } from '@/lib/clipboard';
import { randomId } from '@/lib/crypto';
import { LANGUAGE_META, isSupportedLanguage } from '@/lib/defaults';
import { resolveAppAssetUrl } from '@/lib/snapshot';
import { collapseDiffContext, computeLineDiff } from '@/lib/lineDiff';
import type { ConsoleEntry, Language } from '@/types';

interface AiTabProps {
  roomId: string;
  language: Language;
  currentCode: string;
  entries: ConsoleEntry[];
  readOnly: boolean;
  onApplyCode: (code: string, language?: Language) => Promise<void>;
}

const QUICK_PROMPTS = [
  { label: 'Explain code', prompt: 'Explain what this code does step by step and highlight any edge cases.' },
  { label: 'Find & fix bugs', prompt: 'Review this code and console output for bugs or issues. Provide the fixed full code.' },
  { label: 'Refactor', prompt: 'Refactor this code to be cleaner, more idiomatic, and easier to read. Provide the updated full code.' },
  { label: 'Add tests', prompt: 'Add thorough test assertions / example test cases to verify this code and return the complete runnable file.' },
];

function resolveBlockLanguage(fenceLang: string, activeLanguage?: Language): Language | undefined {
  const norm = fenceLang.trim().toLowerCase();
  if (norm === 'js' || norm === 'jsx' || norm === 'mjs' || norm === 'cjs' || norm === 'javascript') {
    return 'javascript';
  }
  if (norm === 'ts' || norm === 'tsx' || norm === 'typescript') return 'typescript';
  if (norm === 'py' || norm === 'python' || norm === 'python3') return 'python';
  if (norm === 'kt' || norm === 'kts' || norm === 'kotlin') return 'kotlin';
  if (norm === 'dart') return 'dart';
  if (norm === 'flutter') return 'flutter';
  if (norm === 'swift') return 'swift';
  if (norm === 'go' || norm === 'golang') return 'go';
  if (norm === 'rs' || norm === 'rust') return 'rust';
  if (norm === 'cpp' || norm === 'c++' || norm === 'cc' || norm === 'cxx') return 'cpp';
  if ((norm === 'md' || norm === 'markdown') && activeLanguage === 'markdown') return 'markdown';
  return isSupportedLanguage(norm) && norm !== 'markdown' ? norm : undefined;
}

function AiCodeBlockCard({
  lang,
  activeLanguage,
  code,
  currentCode,
  readOnly,
  onApply,
}: {
  lang: string;
  activeLanguage: Language;
  code: string;
  currentCode: string;
  readOnly: boolean;
  onApply: (code: string, nextLang?: Language) => Promise<void>;
}) {
  const [showDiff, setShowDiff] = useState(false);
  const [copied, setCopied] = useState(false);
  const [applied, setApplied] = useState(false);

  const detectedLang = resolveBlockLanguage(lang, activeLanguage);
  const canApplyToEditor = detectedLang !== undefined;

  const diff = useMemo(
    () => (canApplyToEditor ? computeLineDiff(currentCode, code) : null),
    [canApplyToEditor, currentCode, code],
  );
  const collapsedRows = useMemo(
    () => (showDiff && diff ? collapseDiffContext(diff.lines, 2) : []),
    [diff, showDiff],
  );

  const handleCopy = async () => {
    const ok = await copyText(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  const handleApply = async () => {
    if (readOnly || !canApplyToEditor) return;
    await onApply(code, detectedLang);
    setApplied(true);
    window.setTimeout(() => setApplied(false), 2000);
  };

  return (
    <div className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-2.5 py-1.5 text-[11.5px]">
        <div className="flex items-center gap-1.5 font-mono text-[var(--fg-muted)]">
          <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{lang || 'text'}</span>
          {diff && (diff.additions > 0 || diff.deletions > 0) && (
            <span className="tabular-nums text-[11px]">
              <span className="text-[var(--success-fg)]">+{diff.additions}</span>{' '}
              <span className="text-[var(--danger-fg)]">-{diff.deletions}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {canApplyToEditor && (
            <Button
              variant="toggle"
              size="sm"
              aria-pressed={showDiff}
              onClick={() => setShowDiff((v) => !v)}
              className="h-[22px] px-1.5 text-[11px]"
            >
              <GitCompare className="h-3 w-3" aria-hidden="true" />
              <span>Diff</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void handleCopy()}
            className="h-[22px] px-1.5 text-[11px]"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[var(--success-fg)]" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </Button>
          {canApplyToEditor && !readOnly && (
            <Button
              variant="accent"
              size="sm"
              onClick={() => void handleApply()}
              className="h-[22px] px-2 text-[11px]"
            >
              {applied ? (
                <Check className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Wand2 className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{applied ? 'Applied' : 'Apply'}</span>
            </Button>
          )}
        </div>
      </div>

      {showDiff && diff ? (
        <div className="max-h-[260px] overflow-auto font-mono text-[11.5px] leading-[1.55] tabular-nums">
          {!diff.hasChanges ? (
            <div className="px-3 py-2 text-[var(--fg-muted)] font-sans text-[12px]">
              Identical to current editor buffer.
            </div>
          ) : (
            collapsedRows.map((row, idx) =>
              row.type === 'hunk' ? (
                <div
                  key={`el-${idx}`}
                  className="bg-[var(--accent-subtle)] px-3 py-0.5 text-[11px] text-[var(--fg-muted)]"
                >
                  ··· {row.hiddenCount} unchanged lines ···
                </div>
              ) : (
                <div
                  key={`dl-${idx}`}
                  className={`flex px-2.5 whitespace-pre ${
                    row.type === 'add'
                      ? 'bg-[var(--success-subtle)] text-[var(--fg-default)]'
                      : row.type === 'del'
                        ? 'bg-[var(--danger-subtle)] text-[var(--fg-default)]'
                        : 'text-[var(--fg-muted)]'
                  }`}
                >
                  <span className="w-4 shrink-0 select-none opacity-75">
                    {row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '}
                  </span>
                  <span>{row.text || ' '}</span>
                </div>
              ),
            )
          )}
        </div>
      ) : (
        <pre className="m-0 max-h-[260px] overflow-auto p-2.5 font-mono text-[11.5px] leading-[1.55] text-[var(--fg-default)]">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

export function AiTab({
  roomId,
  language,
  currentCode,
  entries,
  readOnly,
  onApplyCode,
}: AiTabProps) {
  const [endpoint, setEndpoint] = useState<string>(() => loadAiProxyEndpoint());
  const [endpointDraft, setEndpointDraft] = useState(endpoint);
  const [showSettings, setShowSettings] = useState(false);
  const [relayOnline, setRelayOnline] = useState<boolean | null>(null);
  const [needsOriginAllow, setNeedsOriginAllow] = useState(false);
  const [includeContext, setIncludeContext] = useState(true);
  const [chatSession, setChatSession] = useState(() => ({
    roomId,
    ...loadAiChatSession(roomId, () => `cp-ai-${randomId(8)}`),
  }));
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [cmdCopied, setCmdCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const messages = chatSession.messages;

  const updateRoomMessages = useCallback(
    (targetRoomId: string, updater: (prev: AiChatMessage[]) => AiChatMessage[]) => {
      setChatSession((prev) => {
        if (prev.roomId !== targetRoomId) return prev;
        return {
          ...prev,
          messages: updater(prev.messages),
        };
      });
    },
    [],
  );

  // Switch cleanly to each room's persisted AI chat session when switching rooms
  useEffect(() => {
    setChatSession((prev) => {
      if (prev.roomId === roomId) return prev;
      abortRef.current?.abort();
      abortRef.current = null;
      setBusy(false);
      return {
        roomId,
        ...loadAiChatSession(roomId, () => `cp-ai-${randomId(8)}`),
      };
    });
  }, [roomId]);

  // Persist current room's AI chat session locally so tab switches & reloads never lose history
  useEffect(() => {
    saveAiChatSession(chatSession.roomId, {
      sessionId: chatSession.sessionId,
      messages: chatSession.messages,
    });
  }, [chatSession]);

  const currentOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://ghpages.github.io';

  const setupCmd = `npx ai-proxy allow-origin ${currentOrigin} && npx ai-proxy serve`;

  const checkHealth = useCallback(async (targetEndpoint: string) => {
    setRelayOnline(null);
    const ok = await probeAiProxyHealth(targetEndpoint);
    setRelayOnline(ok);
  }, []);

  useEffect(() => {
    void checkHealth(endpoint);
  }, [checkHealth, endpoint]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, busy]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleSend = useCallback(
    async (overridePrompt?: string) => {
      const prompt = (overridePrompt ?? input).trim();
      if (!prompt || busy) return;

      if (!overridePrompt) setInput('');
      setNeedsOriginAllow(false);

      const targetRoomId = chatSession.roomId;
      const targetSessionId = chatSession.sessionId;
      const priorMessages = chatSession.messages;

      const userMsg: AiChatMessage = {
        id: `u-${randomId(6)}`,
        role: 'user',
        content: prompt,
        createdAt: Date.now(),
      };
      updateRoomMessages(targetRoomId, (prev) => [...prev, userMsg]);
      setBusy(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const payloadMessages = buildCodingAssistantMessages({
          language,
          code: currentCode,
          entries,
          history: priorMessages,
          prompt,
          includeContext,
        });

        const res = await sendAiProxyChat({
          endpoint,
          messages: payloadMessages,
          sessionId: targetSessionId,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (res.ok) {
          setRelayOnline(true);
          updateRoomMessages(targetRoomId, (prev) => [
            ...prev,
            {
              id: `a-${randomId(6)}`,
              role: 'assistant',
              content: res.content,
              createdAt: Date.now(),
            },
          ]);
        } else {
          if (res.offline) setRelayOnline(false);
          if (res.unauthorizedOrigin) setNeedsOriginAllow(true);
          updateRoomMessages(targetRoomId, (prev) => [
            ...prev,
            {
              id: `e-${randomId(6)}`,
              role: 'assistant',
              error: true,
              content: res.unauthorizedOrigin
                ? `Origin \`${currentOrigin}\` is not yet authorized on local ai-proxy.\nRun:\n\`\`\`bash\nnpx ai-proxy allow-origin ${currentOrigin}\n\`\`\``
                : res.offline
                  ? `Cannot reach local ai-proxy at \`${endpoint}\`.\nStart the local relay first:\n\`\`\`bash\n${setupCmd}\n\`\`\``
                  : res.content,
              createdAt: Date.now(),
            },
          ]);
        }
      } catch {
        if (!controller.signal.aborted) {
          updateRoomMessages(targetRoomId, (prev) => [
            ...prev,
            {
              id: `e-${randomId(6)}`,
              role: 'assistant',
              error: true,
              content: 'Request cancelled or failed.',
              createdAt: Date.now(),
            },
          ]);
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setBusy(false);
        }
      }
    },
    [
      busy,
      chatSession.messages,
      chatSession.roomId,
      chatSession.sessionId,
      currentCode,
      currentOrigin,
      endpoint,
      entries,
      includeContext,
      input,
      language,
      setupCmd,
      updateRoomMessages,
    ],
  );

  const handleClearChat = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    clearAiChatSession(roomId);
    setChatSession({
      roomId,
      sessionId: `cp-ai-${randomId(8)}`,
      messages: [],
    });
  }, [roomId]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  };

  const handleSaveEndpoint = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = saveAiProxyEndpoint(endpointDraft);
    setEndpoint(saved);
    setEndpointDraft(saved);
    setShowSettings(false);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col bg-[var(--bg-canvas-default)]">
      {/* Compact AI Relay Status & Controls sub-bar */}
      <div className="flex flex-wrap shrink-0 items-center justify-between gap-1.5 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-default)] px-3 py-1.5 text-[12px]">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <Badge
            variant={relayOnline === true ? 'success' : relayOnline === false ? 'attention' : 'default'}
            className="gap-1.5 font-mono text-[11px]"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                relayOnline === true
                  ? 'bg-[var(--success-fg)]'
                  : relayOnline === false
                    ? 'bg-[var(--attention-fg)]'
                    : 'bg-[var(--fg-subtle)]'
              }`}
              aria-hidden="true"
            />
            <span>
              {relayOnline === true
                ? 'ai-proxy ready'
                : relayOnline === false
                  ? 'ai-proxy offline'
                  : 'probing…'}
            </span>
          </Badge>

          <button
            type="button"
            onClick={() => setIncludeContext((v) => !v)}
            aria-pressed={includeContext}
            className={`inline-flex h-[22px] items-center gap-1 rounded-[4px] border px-1.5 font-mono text-[11px] cursor-pointer transition-colors ${
              includeContext
                ? 'border-[var(--accent-muted)] bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--fg-muted)]'
            }`}
            title="Attach current editor buffer and console output to prompts"
          >
            <Code2 className="h-3 w-3" aria-hidden="true" />
            <span>{includeContext ? LANGUAGE_META[language].filename : 'No context'}</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void checkHealth(endpoint)}
            aria-label="Re-check local ai-proxy connection"
            className="h-[24px] w-[24px]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            variant="toggle"
            size="icon"
            aria-pressed={showSettings}
            onClick={() => {
              setEndpointDraft(endpoint);
              setShowSettings((v) => !v);
            }}
            aria-label="Configure local ai-proxy endpoint"
            className="h-[24px] w-[24px]"
          >
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {messages.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              onClick={handleClearChat}
              aria-label="Clear AI chat history"
              className="h-[24px] w-[24px]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {/* Inline endpoint settings */}
      {showSettings && (
        <form
          onSubmit={handleSaveEndpoint}
          className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2 text-[12px]"
        >
          <span className="text-[var(--fg-muted)] shrink-0">Local relay:</span>
          <Input
            value={endpointDraft}
            onChange={(e) => setEndpointDraft(e.target.value)}
            placeholder="http://127.0.0.1:8788"
            aria-label="Local ai-proxy endpoint URL"
            className="h-[26px] flex-1 min-w-[160px] font-mono text-[12px]"
          />
          <Button type="submit" variant="default" size="sm" className="h-[26px]">
            Save
          </Button>
        </form>
      )}

      {/* Setup guide banner when local ai-proxy is offline or origin needs allow-origin */}
      {(relayOnline === false || needsOriginAllow) && (
        <div className="shrink-0 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2.5 text-[12px] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-medium text-[var(--fg-default)]">
              Connect local <code className="font-mono">ai-proxy</code> for AI chat &amp; 1-click code edits
            </span>
            <a
              href={resolveAppAssetUrl('mcp.html')}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11.5px] text-[var(--accent-fg)] hover:underline"
            >
              <span>MCP Page</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
          <div className="flex items-center gap-1.5">
            <code className="flex-1 min-w-0 overflow-x-auto rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2 py-1 font-mono text-[11px] text-[var(--fg-default)] whitespace-nowrap">
              {setupCmd}
            </code>
            <Button
              variant="default"
              size="sm"
              className="h-[26px] shrink-0"
              onClick={async () => {
                if (await copyText(setupCmd)) {
                  setCmdCopied(true);
                  window.setTimeout(() => setCmdCopied(false), 1500);
                }
              }}
            >
              {cmdCopied ? <Check className="h-3 w-3 text-[var(--success-fg)]" /> : <Copy className="h-3 w-3" />}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--fg-muted)]">
            <span>
              Call live WebMCP tools (<code className="font-mono">get_active_code</code>,{' '}
              <code className="font-mono">patch_code</code>,{' '}
              <code className="font-mono">replace_code</code>) from Claude Code / Cursor via{' '}
              <code className="font-mono">mcp.html</code>.
            </span>
          </div>
        </div>
      )}

      {/* Conversation stream */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-3 py-6 space-y-4">
            <div className="space-y-1.5 max-w-[360px]">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--accent-fg)]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </div>
              <h2 className="m-0 text-[14px] font-semibold text-[var(--fg-default)]">
                AI Pair Programmer (via local ai-proxy)
              </h2>
              <p className="m-0 text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                Ask questions about <code className="font-mono">{LANGUAGE_META[language].filename}</code>{' '}
                or request code changes—preview unified diffs and apply edits directly to the live
                collaborative room.
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-1.5 max-w-[400px]">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSend(qp.prompt)}
                  className="rounded-full border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-2.5 py-1 text-[12px] text-[var(--fg-default)] hover:bg-[var(--control-bg-hover)] hover:border-[var(--fg-subtle)] cursor-pointer transition-colors disabled:opacity-50"
                >
                  {qp.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[88%] rounded-[8px] border border-[var(--accent-muted)] bg-[var(--accent-subtle)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--fg-default)] whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                </div>
              );
            }

            const segments = parseAiMarkdownSegments(msg.content);
            return (
              <div key={msg.id} className="space-y-2">
                <div
                  className={`rounded-[8px] border px-3 py-2.5 text-[12.5px] leading-relaxed space-y-2.5 ${
                    msg.error
                      ? 'border-[var(--attention-muted)] bg-[var(--attention-subtle)] text-[var(--fg-default)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] text-[var(--fg-default)]'
                  }`}
                >
                  {segments.map((seg, i) =>
                    seg.type === 'code' ? (
                      <AiCodeBlockCard
                        key={`${msg.id}-c-${i}`}
                        lang={seg.lang}
                        activeLanguage={language}
                        code={seg.code}
                        currentCode={currentCode}
                        readOnly={readOnly}
                        onApply={onApplyCode}
                      />
                    ) : (
                      <MarkdownText key={`${msg.id}-t-${i}`} text={seg.text} />
                    ),
                  )}
                </div>
              </div>
            );
          })
        )}

        {busy && (
          <div className="flex items-center gap-2 text-[12px] text-[var(--fg-muted)] px-1">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-fg)]" aria-hidden="true" />
            <span>Thinking via local ai-proxy…</span>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Prompt composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend();
        }}
        className="shrink-0 border-t border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-2.5"
      >
        <div className="flex items-end gap-1.5">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={2}
            placeholder={
              readOnly
                ? 'Ask AI about this code (View-only mode)…'
                : 'Ask AI or request code edits… (Enter to send)'
            }
            aria-label="Message AI assistant"
            className="flex-1 min-w-0 resize-none rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2.5 py-1.5 text-[12.5px] leading-snug text-[var(--fg-default)] placeholder:text-[var(--fg-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
          />
          {busy ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleStop}
              className="h-[32px] shrink-0"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>Stop</span>
            </Button>
          ) : (
            <Button
              type="submit"
              variant="accent"
              size="sm"
              disabled={!input.trim()}
              className="h-[32px] shrink-0"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Send</span>
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
