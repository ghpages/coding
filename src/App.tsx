import { useCallback, useEffect, useRef, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { ConsolePanel } from '@/components/ConsolePanel';
import { HeaderToolbar } from '@/components/HeaderToolbar';
import { StatusBar } from '@/components/StatusBar';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { CollabSession } from '@/lib/collab';
import {
  STARTER_CODE,
  generateRoomId,
  loadOrCreateLocalUser,
  loadSavedSettings,
  saveLocalUserName,
  saveSettings,
} from '@/lib/defaults';
import {
  buildRoomUrl,
  buildSnapshotUrl,
  parseRoomFromSearch,
  parseSnapshotFromHash,
} from '@/lib/snapshot';
import { registerVimCommands } from '@/lib/vimCommands';
import { RuntimeRunner } from '@/runtime/runner';
import type {
  ConsoleEntry,
  ConsoleLevel,
  CursorPosition,
  EditorSettings,
  Language,
  PeerUser,
  RuntimeState,
  SnapshotPayload,
  SyncState,
  VimMode,
} from '@/types';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

interface InitialRoute {
  roomId: string;
  isNewRoom: boolean;
  snapshot: SnapshotPayload | null;
}

function resolveInitialRoute(): InitialRoute {
  const snapshot = parseSnapshotFromHash(window.location.hash);
  if (snapshot) {
    const roomId = generateRoomId();
    return { roomId, isNewRoom: true, snapshot };
  }
  const existingRoom = parseRoomFromSearch(window.location.search);
  if (existingRoom) {
    return { roomId: existingRoom, isNewRoom: false, snapshot: null };
  }
  const roomId = generateRoomId();
  const nextUrl = buildRoomUrl(window.location.href, roomId);
  window.history.replaceState(null, '', nextUrl);
  return { roomId, isNewRoom: true, snapshot: null };
}

const STARTER_SET = new Set(Object.values(STARTER_CODE).map((s) => s.trim()));

export function App() {
  const initialRouteRef = useRef<InitialRoute | null>(null);
  if (!initialRouteRef.current) {
    initialRouteRef.current = resolveInitialRoute();
  }

  const [localUser, setLocalUser] = useState(() => loadOrCreateLocalUser());
  const [settings, setSettings] = useState<EditorSettings>(() => loadSavedSettings());
  const [roomId, setRoomId] = useState<string>(() => initialRouteRef.current!.roomId);
  const [language, setLanguage] = useState<Language>(
    () => initialRouteRef.current!.snapshot?.lang ?? 'javascript',
  );
  const [vimMode, setVimMode] = useState<VimMode>(() =>
    loadSavedSettings().vimEnabled ? 'NORMAL' : 'OFF',
  );
  const [cursor, setCursor] = useState<CursorPosition>({ line: 1, col: 1 });
  const [syncState, setSyncState] = useState<SyncState>('connecting');
  const [peers, setPeers] = useState<PeerUser[]>([]);
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);
  const [runtimeState, setRuntimeState] = useState<RuntimeState>('idle');
  const [runtimeDetail, setRuntimeDetail] = useState('');
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [lastRunOk, setLastRunOk] = useState<boolean | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [activeRightTab, setActiveRightTab] = useState<'output' | 'info'>('output');
  const [splitPercent, setSplitPercent] = useState(58);
  const [isStacked, setIsStacked] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(max-width: 820px)').matches
      : false,
  );
  const [snapshotBanner, setSnapshotBanner] = useState<boolean>(() =>
    Boolean(initialRouteRef.current!.snapshot),
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 820px)');
    const onChange = (e: MediaQueryListEvent) => setIsStacked(e.matches);
    setIsStacked(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const runnerRef = useRef<RuntimeRunner | null>(null);
  if (!runnerRef.current) {
    runnerRef.current = new RuntimeRunner();
  }

  const statusTimerRef = useRef<number | null>(null);
  const showStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage('');
      statusTimerRef.current = null;
    }, 3200);
  }, []);

  const pendingSeedRef = useRef<{ isNewRoom: boolean; snapshot: SnapshotPayload | null }>({
    isNewRoom: initialRouteRef.current.isNewRoom,
    snapshot: initialRouteRef.current.snapshot,
  });

  const [session, setSession] = useState<CollabSession | null>(null);
  const sessionRef = useRef<CollabSession | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    let active = true;
    const nextSession = new CollabSession({
      roomId,
      userName: localUser.name,
      userColor: localUser.color,
      onSyncStateChange: (state) => {
        if (active) setSyncState(state);
      },
      onPeersChange: (nextPeers) => {
        if (active) setPeers(nextPeers);
      },
      onLanguageChange: (nextLang) => {
        if (active) setLanguage(nextLang);
      },
    });

    sessionRef.current = nextSession;
    setSession(nextSession);

    const { isNewRoom, snapshot } = pendingSeedRef.current;

    nextSession.indexeddbReady.then(() => {
      if (!active) return;
      pendingSeedRef.current = { isNewRoom: false, snapshot: null };
      if (snapshot) {
        nextSession.replaceContent(snapshot.code, snapshot.lang);
        setLanguage(snapshot.lang);
        showStatus(`Loaded ${snapshot.lang} snapshot into room ${roomId}`);
      } else if (isNewRoom) {
        nextSession.seedIfEmpty(STARTER_CODE.javascript, 'javascript');
        setLanguage(nextSession.getLanguage() ?? 'javascript');
      } else {
        const persistedLang = nextSession.getLanguage();
        if (persistedLang) {
          setLanguage(persistedLang);
        }
      }
    });

    return () => {
      active = false;
      nextSession.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  useEffect(() => {
    return () => {
      runnerRef.current?.destroy();
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
    saveSettings(settings);
  }, [settings]);

  const appendLog = useCallback((level: ConsoleLevel, text: string) => {
    setEntries((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        level,
        text,
        timestamp: Date.now(),
      },
    ]);
  }, []);

  const handleClear = useCallback(() => {
    setEntries([]);
    setLastDurationMs(null);
    setLastRunOk(null);
  }, []);

  const languageRef = useRef(language);
  languageRef.current = language;

  const handleRun = useCallback(() => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    const code = activeSession.getCode();
    const lang = languageRef.current;
    setActiveRightTab('output');
    setEntries([]);
    setLastDurationMs(null);
    setLastRunOk(null);

    runnerRef.current?.run(lang, code, {
      onLog: (level, text) => appendLog(level, text),
      onClear: () => setEntries([]),
      onRuntimeState: (state, detail) => {
        setRuntimeState(state);
        setRuntimeDetail(detail ?? '');
      },
      onComplete: ({ ok, durationMs, aborted }) => {
        setLastDurationMs(durationMs);
        setLastRunOk(ok);
        if (!aborted) {
          showStatus(ok ? `Executed in ${durationMs}ms` : `Exited with error (${durationMs}ms)`);
        }
      },
    });
  }, [appendLog, showStatus]);

  const handleStop = useCallback(() => {
    runnerRef.current?.stop();
    showStatus('Execution stopped');
  }, [showStatus]);

  const handleChangeLanguage = useCallback(
    (nextLang: Language) => {
      setLanguage(nextLang);
      const activeSession = sessionRef.current;
      if (activeSession) {
        const currentCode = activeSession.getCode().trim();
        if (currentCode === '' || STARTER_SET.has(currentCode)) {
          activeSession.replaceContent(STARTER_CODE[nextLang], nextLang);
        } else {
          activeSession.setLanguage(nextLang);
        }
      }
      setRuntimeState('idle');
      setRuntimeDetail('');
      showStatus(`Runtime: ${nextLang}`);
    },
    [showStatus],
  );

  const handleCopyRoomLink = useCallback(async () => {
    const url = buildRoomUrl(window.location.href, roomId);
    window.history.replaceState(null, '', url);
    setSnapshotBanner(false);
    const ok = await copyText(url);
    showStatus(ok ? 'Room link copied — share to collaborate live' : 'Failed to copy room link');
    return ok;
  }, [roomId, showStatus]);

  const handleCopySnapshotLink = useCallback(async () => {
    const code = sessionRef.current?.getCode() ?? '';
    const url = buildSnapshotUrl(window.location.href, languageRef.current, code);
    const ok = await copyText(url);
    showStatus(
      ok
        ? `Snapshot link copied (${url.length} chars, works offline)`
        : 'Failed to copy snapshot link',
    );
    return ok;
  }, [showStatus]);

  const handleCopyCode = useCallback(async () => {
    const code = sessionRef.current?.getCode() ?? '';
    if (!code) return false;
    const ok = await copyText(code);
    showStatus(ok ? 'Source code copied' : 'Copy failed');
    return ok;
  }, [showStatus]);

  const handleNewRoom = useCallback(() => {
    const nextRoom = generateRoomId();
    pendingSeedRef.current = { isNewRoom: true, snapshot: null };
    const nextUrl = buildRoomUrl(window.location.href, nextRoom);
    window.history.pushState(null, '', nextUrl);
    setSnapshotBanner(false);
    setEntries([]);
    setLastDurationMs(null);
    setLastRunOk(null);
    setRoomId(nextRoom);
    showStatus(`Created room ${nextRoom}`);
  }, [showStatus]);

  const handleRenameUser = useCallback(
    (nextName: string) => {
      setLocalUser((prev) => {
        const updated = { ...prev, name: nextName };
        saveLocalUserName(updated.name, updated.color);
        sessionRef.current?.updateLocalUser(updated.name, updated.color);
        return updated;
      });
      showStatus(`Renamed to ${nextName}`);
    },
    [showStatus],
  );

  const handleCopyOutput = useCallback(async () => {
    if (entries.length === 0) return false;
    const text = entries.map((e) => e.text).join('\n');
    const ok = await copyText(text);
    showStatus(ok ? 'Output copied to clipboard' : 'Copy failed');
    return ok;
  }, [entries, showStatus]);

  useEffect(() => {
    return registerVimCommands({
      onRun: handleRun,
      onClear: handleClear,
      onChangeLanguage: handleChangeLanguage,
      onShareSnapshot: () => {
        void handleCopySnapshotLink();
      },
      onOpenHelp: () => setActiveRightTab('info'),
      onUpdateSettings: setSettings,
      onStatusMessage: showStatus,
    });
  }, [handleRun, handleClear, handleChangeLanguage, handleCopySnapshotLink, showStatus]);

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const workspace = workspaceRef.current;
    if (!workspace) return;
    const rect = workspace.getBoundingClientRect();
    const vertical = isStacked;

    const onMove = (moveEvent: PointerEvent) => {
      const pct = vertical
        ? ((moveEvent.clientY - rect.top) / rect.height) * 100
        : ((moveEvent.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.max(25, Math.min(80, pct)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = vertical ? 'row-resize' : 'col-resize';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-[var(--bg-canvas-default)] text-[var(--fg-default)]">
        <HeaderToolbar
          roomId={roomId}
          peers={peers}
          syncState={syncState}
          language={language}
          runtimeState={runtimeState}
          settings={settings}
          userName={localUser.name}
          activeRightTab={activeRightTab}
          onChangeLanguage={handleChangeLanguage}
          onRun={handleRun}
          onStop={handleStop}
          onCopyRoomLink={handleCopyRoomLink}
          onCopySnapshotLink={handleCopySnapshotLink}
          onNewRoom={handleNewRoom}
          onRenameUser={handleRenameUser}
          onToggleVim={() =>
            setSettings((prev) => ({ ...prev, vimEnabled: !prev.vimEnabled }))
          }
          onToggleTheme={() =>
            setSettings((prev) => ({
              ...prev,
              theme: prev.theme === 'dark' ? 'light' : 'dark',
            }))
          }
          onToggleInfoTab={() =>
            setActiveRightTab((prev) => (prev === 'info' ? 'output' : 'info'))
          }
        />

        {snapshotBanner && (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--accent-muted)] bg-[var(--accent-subtle)] px-3 py-2 text-[12.5px] text-[var(--fg-default)]"
            role="note"
          >
            <span>
              Loaded from shared snapshot. Edits stay in a fresh live room you can share anytime.
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button variant="default" size="sm" onClick={() => void handleCopyRoomLink()}>
                Switch URL to Live Room
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSnapshotBanner(false)}>
                Dismiss
              </Button>
            </div>
          </div>
        )}

        <main
          className="workspace-split"
          ref={workspaceRef}
          style={{ '--editor-basis': `${splitPercent}%` } as React.CSSProperties}
        >
          <section className="workspace-editor-pane" aria-label="Code editor pane">
            {session && (
              <CodeEditor
                session={session}
                language={language}
                settings={settings}
                onRun={handleRun}
                onClear={handleClear}
                onCopyCode={handleCopyCode}
                onVimModeChange={setVimMode}
                onCursorChange={setCursor}
              />
            )}
          </section>

          <div
            className="workspace-divider"
            role="separator"
            aria-orientation={isStacked ? 'horizontal' : 'vertical'}
            aria-label="Resize editor and output panels"
            aria-valuenow={Math.round(splitPercent)}
            aria-valuemin={25}
            aria-valuemax={80}
            tabIndex={0}
            onPointerDown={startResize}
            onKeyDown={(e) => {
              const decKey = isStacked ? 'ArrowUp' : 'ArrowLeft';
              const incKey = isStacked ? 'ArrowDown' : 'ArrowRight';
              if (e.key === decKey) {
                e.preventDefault();
                setSplitPercent((p) => Math.max(25, p - 4));
              } else if (e.key === incKey) {
                e.preventDefault();
                setSplitPercent((p) => Math.min(80, p + 4));
              }
            }}
          />

          <ConsolePanel
            activeTab={activeRightTab}
            onTabChange={setActiveRightTab}
            entries={entries}
            language={language}
            runtimeState={runtimeState}
            runtimeDetail={runtimeDetail}
            lastDurationMs={lastDurationMs}
            lastRunOk={lastRunOk}
            roomId={roomId}
            userName={localUser.name}
            peers={peers}
            onClear={handleClear}
            onCopyOutput={handleCopyOutput}
            onCopyRoomLink={handleCopyRoomLink}
            onCopySnapshotLink={handleCopySnapshotLink}
            onRenameUser={handleRenameUser}
          />
        </main>

        <StatusBar
          vimMode={vimMode}
          syncState={syncState}
          peerCount={Math.max(1, peers.length)}
          language={language}
          runtimeState={runtimeState}
          cursor={cursor}
          settings={settings}
          statusMessage={statusMessage}
          onToggleRelativeNumbers={() =>
            setSettings((prev) => ({
              ...prev,
              relativeLineNumbers: !prev.relativeLineNumbers,
              lineNumbers: !prev.relativeLineNumbers ? true : prev.lineNumbers,
            }))
          }
          onToggleWrap={() =>
            setSettings((prev) => ({ ...prev, lineWrap: !prev.lineWrap }))
          }
        />
      </div>
    </TooltipProvider>
  );
}
