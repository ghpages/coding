import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  CornerDownLeft,
  Info,
  Link2,
  Loader2,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LANGUAGE_META } from '@/lib/defaults';
import type { ConsoleEntry, ConsoleLevel, Language, PeerUser, RuntimeState } from '@/types';

interface ConsolePanelProps {
  activeTab: 'output' | 'info';
  onTabChange: (tab: 'output' | 'info') => void;
  entries: ConsoleEntry[];
  language: Language;
  runtimeState: RuntimeState;
  runtimeDetail: string;
  lastDurationMs: number | null;
  lastRunOk: boolean | null;
  roomId: string;
  userName: string;
  peers: PeerUser[];
  onClear: () => void;
  onCopyOutput: () => Promise<boolean>;
  onCopyRoomLink: () => Promise<boolean>;
  onCopySnapshotLink: () => Promise<boolean>;
  onRenameUser: (name: string) => void;
}

function LogLevelIcon({ level }: { level: ConsoleLevel }) {
  switch (level) {
    case 'error':
      return (
        <XCircle
          className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--danger-fg)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      );
    case 'warn':
      return (
        <AlertTriangle
          className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--attention-fg)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      );
    case 'info':
      return (
        <Info
          className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--accent-fg)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      );
    case 'result':
      return (
        <CornerDownLeft
          className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--success-fg)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      );
    default:
      return (
        <ChevronRight
          className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[var(--fg-subtle)]"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      );
  }
}

const VIM_EX_COMMANDS: Array<{ cmd: string; desc: string }> = [
  { cmd: ':w  /  :run', desc: 'Execute current buffer in browser worker' },
  { cmd: ':clear', desc: 'Clear console output' },
  { cmd: ':lang js|ts|py|kt|dart', desc: 'Switch runtime (synced across room peers)' },
  { cmd: ':set rnu  /  :set nornu', desc: 'Toggle relative line numbers (:set rnu!)' },
  { cmd: ':set nu  /  :set nonu', desc: 'Show or hide line numbers' },
  { cmd: ':set wrap  /  :set nowrap', desc: 'Toggle soft line wrapping' },
  { cmd: ':set ts=4', desc: 'Set indentation tab width (1–8 spaces)' },
  { cmd: ':set novim  /  :set vim', desc: 'Disable or enable Vim keybindings' },
  { cmd: ':set bg=light|dark', desc: 'Switch between Primer Light and Dark' },
  { cmd: ':share', desc: 'Copy compressed offline snapshot URL' },
  { cmd: ':help', desc: 'Open this Shortcuts & Room tab' },
];

export function ConsolePanel({
  activeTab,
  onTabChange,
  entries,
  language,
  runtimeState,
  runtimeDetail,
  lastDurationMs,
  lastRunOk,
  roomId,
  userName,
  peers,
  onClear,
  onCopyOutput,
  onCopyRoomLink,
  onCopySnapshotLink,
  onRenameUser,
}: ConsolePanelProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [nameInput, setNameInput] = useState(userName);

  useEffect(() => {
    setNameInput(userName);
  }, [userName]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries]);

  const handleCopy = async () => {
    const ok = await onCopyOutput();
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim().slice(0, 24);
    if (clean && clean !== userName) {
      onRenameUser(clean);
    }
  };

  return (
    <section className="workspace-side-pane" aria-label="Output and workspace reference">
      <Tabs
        value={activeTab}
        onValueChange={(v) => onTabChange(v as 'output' | 'info')}
        className="flex flex-1 min-h-0 flex-col"
      >
        {/* 40px Primer UnderlineNav bar — aligns horizontally with Editor Blob Header */}
        <div className="flex h-[40px] shrink-0 items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-2.5">
          <TabsList aria-label="Output panel views">
            <TabsTrigger value="output">
              <Terminal className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Output</span>
              {entries.length > 0 && <Badge variant="counter">{entries.length}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="info">
              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Shortcuts &amp; Room</span>
              <span className="sm:hidden">Info</span>
            </TabsTrigger>
          </TabsList>

          {activeTab === 'output' && (
            <div className="flex items-center gap-1.5 shrink-0">
              {(runtimeState === 'running' || runtimeState === 'loading') && (
                <Badge variant="accent" className="font-mono tabular-nums">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>{runtimeDetail || 'Running'}</span>
                </Badge>
              )}

              {runtimeState !== 'running' &&
                runtimeState !== 'loading' &&
                lastDurationMs !== null && (
                  <Badge
                    variant={lastRunOk ? 'success' : 'danger'}
                    className="font-mono tabular-nums"
                  >
                    {lastRunOk ? 'OK' : 'ERR'} · {lastDurationMs}ms
                  </Badge>
                )}

              <Badge variant="default" className="hidden xl:inline-flex font-mono">
                {LANGUAGE_META[language].runtimeLabel}
              </Badge>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={handleCopy}
                    aria-label="Copy console output"
                    aria-disabled={entries.length === 0 ? 'true' : undefined}
                  >
                    {copied ? (
                      <Check
                        className="h-3.5 w-3.5 text-[var(--success-fg)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Copy output</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={onClear}
                    aria-label="Clear console output"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Clear output (Ctrl/⌘+K or :clear)</TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>

        {/* Output Tab */}
        <TabsContent value="output" className="flex flex-col min-h-0">
          <div
            ref={scrollRef}
            role="log"
            aria-live="polite"
            className="flex-1 min-h-0 overflow-auto p-3 font-mono text-[13px] leading-[1.6]"
          >
            {entries.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
                <div className="space-y-1">
                  <p className="font-sans text-[13.5px] font-medium text-[var(--fg-default)]">
                    Ready to run {LANGUAGE_META[language].label}
                  </p>
                  <p className="font-sans text-[12.5px] text-[var(--fg-muted)] max-w-[38ch]">
                    {language === 'kotlin'
                      ? 'Compiled and executed via the official JetBrains Kotlin Compiler API.'
                      : language === 'dart'
                        ? 'Compiled with DartPad DDC and executed in an isolated browser sandbox.'
                        : `Runs locally inside an isolated browser worker (${LANGUAGE_META[language].runtimeLabel}).`}
                  </p>
                </div>

                <div className="flex flex-col gap-2 text-[12px] text-[var(--fg-muted)] font-sans">
                  <div className="flex items-center justify-center gap-1.5 flex-wrap">
                    <kbd className="primer-kbd">:w</kbd>
                    <span>or</span>
                    <kbd className="primer-kbd">Ctrl</kbd>
                    <span>+</span>
                    <kbd className="primer-kbd">Enter</kbd>
                    <span>to execute</span>
                  </div>
                  <div className="flex items-center justify-center gap-1.5 flex-wrap">
                    <kbd className="primer-kbd">:clear</kbd>
                    <span>or</span>
                    <kbd className="primer-kbd">Ctrl</kbd>
                    <span>+</span>
                    <kbd className="primer-kbd">K</kbd>
                    <span>to clear console</span>
                  </div>
                  <div className="flex items-center justify-center gap-1.5 flex-wrap">
                    <kbd className="primer-kbd">:set rnu</kbd>
                    <span>for relative line numbers</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {entries.map((entry) => {
                  const rowTone =
                    entry.level === 'error'
                      ? 'bg-[var(--danger-subtle)] text-[var(--danger-fg)]'
                      : entry.level === 'warn'
                        ? 'bg-[var(--attention-subtle)] text-[var(--attention-fg)]'
                        : entry.level === 'info'
                          ? 'text-[var(--accent-fg)]'
                          : entry.level === 'result'
                            ? 'text-[var(--success-fg)]'
                            : entry.level === 'system'
                              ? 'text-[var(--fg-muted)] italic'
                              : 'text-[var(--fg-default)]';

                  return (
                    <div
                      key={entry.id}
                      className={`flex items-start gap-2 rounded-[6px] px-2 py-1 ${rowTone}`}
                    >
                      <LogLevelIcon level={entry.level} />
                      <pre className="log-text m-0 flex-1 whitespace-pre-wrap break-words font-mono text-[13px] leading-[1.6]">
                        {entry.text}
                      </pre>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </TabsContent>

        {/* Inline Shortcuts & Room Tab (Primer Box sections — replaces modal interruption) */}
        <TabsContent value="info" className="flex flex-col min-h-0">
          <div className="flex-1 min-h-0 overflow-auto p-4 space-y-5 text-[13px]">
            {/* Room & Collaboration Box */}
            <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
                <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
                  Room &amp; Sharing
                </h2>
                <Badge variant="default" className="font-mono tabular-nums">
                  {peers.length} {peers.length === 1 ? 'peer' : 'peers'}
                </Badge>
              </div>
              <div className="p-3 space-y-3 bg-[var(--bg-canvas-default)]">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => void onCopyRoomLink()}
                  >
                    <Copy className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Copy Live Room (?room={roomId})</span>
                  </Button>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => void onCopySnapshotLink()}
                  >
                    <Link2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" aria-hidden="true" />
                    <span>Copy Offline Snapshot (#s=...)</span>
                  </Button>
                </div>

                <form onSubmit={handleRenameSubmit} className="flex items-center gap-2">
                  <label
                    htmlFor="peer-display-name"
                    className="text-[12px] text-[var(--fg-muted)] whitespace-nowrap"
                  >
                    Display name
                  </label>
                  <Input
                    id="peer-display-name"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    maxLength={24}
                    className="max-w-[180px]"
                  />
                  <Button type="submit" variant="default" size="sm">
                    Save
                  </Button>
                </form>

                <p className="text-[12px] leading-relaxed text-[var(--fg-muted)] m-0">
                  Live rooms sync in real time with Yjs CRDT over public MQTT WebSocket relays
                  (works through firewalls &amp; NAT), same-browser tabs via BroadcastChannel, and
                  persist locally in IndexedDB. Snapshots compress code into the URL hash for
                  offline viewing.
                </p>
              </div>
            </div>

            {/* Vim Ex Commands Box */}
            <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
              <div className="border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
                <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
                  Vim Ex Commands
                </h2>
              </div>
              <div className="divide-y divide-[var(--border-muted)] bg-[var(--bg-canvas-default)]">
                {VIM_EX_COMMANDS.map((item) => (
                  <div
                    key={item.cmd}
                    className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 px-3 py-2"
                  >
                    <code className="font-mono text-[12px] font-medium text-[var(--accent-fg)] whitespace-nowrap">
                      {item.cmd}
                    </code>
                    <span className="text-[12px] text-[var(--fg-muted)] sm:text-right">
                      {item.desc}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Global Shortcuts Box */}
            <div className="rounded-[6px] border border-[var(--border-default)] overflow-hidden">
              <div className="border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2">
                <h2 className="text-[12.5px] font-semibold text-[var(--fg-default)]">
                  Global Shortcuts
                </h2>
              </div>
              <div className="divide-y divide-[var(--border-muted)] bg-[var(--bg-canvas-default)]">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[12.5px] text-[var(--fg-default)]">Run code</span>
                  <span className="flex items-center gap-1">
                    <kbd className="primer-kbd">Ctrl</kbd>
                    <span className="text-[var(--fg-subtle)]">/</span>
                    <kbd className="primer-kbd">⌘</kbd>
                    <span className="text-[var(--fg-subtle)]">+</span>
                    <kbd className="primer-kbd">Enter</kbd>
                  </span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-[12.5px] text-[var(--fg-default)]">Clear output</span>
                  <span className="flex items-center gap-1">
                    <kbd className="primer-kbd">Ctrl</kbd>
                    <span className="text-[var(--fg-subtle)]">/</span>
                    <kbd className="primer-kbd">⌘</kbd>
                    <span className="text-[var(--fg-subtle)]">+</span>
                    <kbd className="primer-kbd">K</kbd>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </section>
  );
}
