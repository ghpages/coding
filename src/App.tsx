import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, UserCheck, UserX } from 'lucide-react';
import { CodeEditor } from '@/components/CodeEditor';
import { ConsolePanel } from '@/components/ConsolePanel';
import { HeaderToolbar } from '@/components/HeaderToolbar';
import { StatusBar } from '@/components/StatusBar';
import { WaitingRoom } from '@/components/WaitingRoom';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  AccessController,
  loadHostRoomRecord,
  saveHostRoomRecord,
} from '@/lib/accessControl';
import { CollabSession, EMPTY_OUTPUT_META } from '@/lib/collab';
import { generateRoomKeyBase64Url, importRoomKey } from '@/lib/crypto';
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
  parseAccessModeFromSearch,
  parseKeyFromHash,
  parseRoomFromSearch,
  parseSnapshotFromHash,
} from '@/lib/snapshot';
import { registerVimCommands } from '@/lib/vimCommands';
import { RuntimeRunner } from '@/runtime/runner';
import type {
  AccessGateState,
  AccessMode,
  ApprovedMember,
  ConsoleEntry,
  ConsoleLevel,
  CursorPosition,
  EditorSettings,
  GuestRole,
  JoinRequest,
  Language,
  ParticipantRole,
  PeerUser,
  RuntimeState,
  SharedOutputMeta,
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
  roomKeyB64: string | null;
  accessMode: AccessMode;
  role: ParticipantRole;
  gateState: AccessGateState;
}

function resolveInitialRoute(): InitialRoute {
  // 1. Offline compressed snapshot (#s=...)
  const snapshot = parseSnapshotFromHash(window.location.hash);
  if (snapshot) {
    const roomId = generateRoomId();
    const roomKeyB64 = generateRoomKeyBase64Url();
    saveHostRoomRecord(roomId, { roomKeyB64, accessMode: 'approval' });
    return {
      roomId,
      isNewRoom: true,
      snapshot,
      roomKeyB64,
      accessMode: 'approval',
      role: 'host',
      gateState: 'granted',
    };
  }

  // 2. Joining or reloading an existing ?room=...
  const existingRoom = parseRoomFromSearch(window.location.search);
  if (existingRoom) {
    const urlAccessMode = parseAccessModeFromSearch(window.location.search);
    const hashKey = parseKeyFromHash(window.location.hash);
    const savedHost = loadHostRoomRecord(existingRoom);

    if (savedHost) {
      const mode = urlAccessMode === 'approval' ? 'approval' : savedHost.accessMode;
      if (mode !== savedHost.accessMode) {
        saveHostRoomRecord(existingRoom, { ...savedHost, accessMode: mode });
      }
      return {
        roomId: existingRoom,
        isNewRoom: false,
        snapshot: null,
        roomKeyB64: savedHost.roomKeyB64,
        accessMode: mode,
        role: 'host',
        gateState: 'granted',
      };
    }

    if (urlAccessMode === 'approval') {
      return {
        roomId: existingRoom,
        isNewRoom: false,
        snapshot: null,
        roomKeyB64: null,
        accessMode: 'approval',
        role: 'viewer',
        gateState: 'waiting',
      };
    }

    if (hashKey) {
      return {
        roomId: existingRoom,
        isNewRoom: false,
        snapshot: null,
        roomKeyB64: hashKey,
        accessMode: 'e2ee-link',
        role: 'editor',
        gateState: 'granted',
      };
    }

    // Bare ?room=<id> with no #k= key and no host record
    return {
      roomId: existingRoom,
      isNewRoom: false,
      snapshot: null,
      roomKeyB64: null,
      accessMode: 'approval',
      role: 'viewer',
      gateState: 'missing-key',
    };
  }

  // 3. Brand-new room (default: Host Approval with 256-bit AES-GCM key kept off URL)
  const roomId = generateRoomId();
  const roomKeyB64 = generateRoomKeyBase64Url();
  saveHostRoomRecord(roomId, { roomKeyB64, accessMode: 'approval' });
  const nextUrl = buildRoomUrl(window.location.href, roomId, {
    keyB64: roomKeyB64,
    accessMode: 'approval',
  });
  window.history.replaceState(null, '', nextUrl);
  return {
    roomId,
    isNewRoom: true,
    snapshot: null,
    roomKeyB64,
    accessMode: 'approval',
    role: 'host',
    gateState: 'granted',
  };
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
  const [roomKeyB64, setRoomKeyB64] = useState<string | null>(
    () => initialRouteRef.current!.roomKeyB64,
  );
  const [accessMode, setAccessMode] = useState<AccessMode>(
    () => initialRouteRef.current!.accessMode,
  );
  const [role, setRole] = useState<ParticipantRole>(() => initialRouteRef.current!.role);
  const [gateState, setGateState] = useState<AccessGateState>(
    () => initialRouteRef.current!.gateState,
  );
  const [pendingRequests, setPendingRequests] = useState<JoinRequest[]>([]);
  const [approvedMembers, setApprovedMembers] = useState<ApprovedMember[]>([]);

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
  const [outputMeta, setOutputMeta] = useState<SharedOutputMeta>(EMPTY_OUTPUT_META);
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

  const roomKeyB64Ref = useRef(roomKeyB64);
  roomKeyB64Ref.current = roomKeyB64;

  const accessModeRef = useRef(accessMode);
  accessModeRef.current = accessMode;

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
    }, 3400);
  }, []);

  const pendingSeedRef = useRef<{ isNewRoom: boolean; snapshot: SnapshotPayload | null }>({
    isNewRoom: initialRouteRef.current.isNewRoom,
    snapshot: initialRouteRef.current.snapshot,
  });

  const [session, setSession] = useState<CollabSession | null>(null);
  const sessionRef = useRef<CollabSession | null>(null);
  sessionRef.current = session;

  const accessCtrlRef = useRef<AccessController | null>(null);

  // Initialize CollabSession + AccessController per roomId
  useEffect(() => {
    let active = true;
    const isHost = role === 'host';
    const initialKeyB64 = roomKeyB64Ref.current;

    const nextSession = new CollabSession({
      roomId,
      userName: localUser.name,
      userColor: localUser.color,
      requireEncryption: true,
      onSyncStateChange: (state) => {
        if (active) setSyncState(state);
      },
      onPeersChange: (nextPeers) => {
        if (active) setPeers(nextPeers);
      },
      onLanguageChange: (nextLang) => {
        if (active) setLanguage(nextLang);
      },
      onOutputChange: (snapshot) => {
        if (!active) return;
        setEntries(snapshot.entries);
        setOutputMeta(snapshot.meta);
        if (snapshot.meta.status === 'ok' || snapshot.meta.status === 'error') {
          setLastDurationMs(snapshot.meta.durationMs);
          setLastRunOk(snapshot.meta.status === 'ok');
        } else if (snapshot.meta.status === 'idle' || snapshot.meta.status === 'running') {
          setLastDurationMs(null);
          setLastRunOk(null);
        }
      },
    });

    sessionRef.current = nextSession;
    setSession(nextSession);

    if (initialKeyB64) {
      void importRoomKey(initialKeyB64).then((cryptoKey) => {
        if (!active) return;
        if (cryptoKey) {
          nextSession.setRoomKey(cryptoKey);
        } else {
          setGateState('missing-key');
        }
      });
    }

    const ctrl = new AccessController({
      roomId,
      isHost,
      userName: localUser.name,
      userColor: localUser.color,
      onPendingChange: (reqs) => {
        if (!active) return;
        setPendingRequests(reqs);
        if (reqs.length > 0) {
          showStatus(`${reqs[reqs.length - 1].name} is requesting access`);
        }
      },
      onApprovedMembersChange: (members) => {
        if (active) setApprovedMembers(members);
      },
      onGuestGranted: ({ roomKeyB64: grantedKey, role: grantedRole }) => {
        if (!active) return;
        setRoomKeyB64(grantedKey);
        roomKeyB64Ref.current = grantedKey;
        setRole(grantedRole);
        setGateState('granted');
        void importRoomKey(grantedKey).then((cryptoKey) => {
          if (active && cryptoKey) {
            nextSession.setRoomKey(cryptoKey);
            showStatus(
              grantedRole === 'viewer'
                ? 'Approved (View-only) — synced via E2EE'
                : 'Approved (Editor) — synced via E2EE',
            );
          }
        });
      },
      onGuestDenied: () => {
        if (!active) return;
        setGateState('denied');
      },
      onGuestRoleChanged: (nextRole) => {
        if (!active) return;
        setRole(nextRole);
        showStatus(nextRole === 'viewer' ? 'Host changed your role to View-only' : 'Host granted Edit access');
      },
      onGuestRekeyed: (rotatedKeyB64) => {
        if (!active) return;
        setRoomKeyB64(rotatedKeyB64);
        roomKeyB64Ref.current = rotatedKeyB64;
        void importRoomKey(rotatedKeyB64).then((cryptoKey) => {
          if (active && cryptoKey) {
            nextSession.setRoomKey(cryptoKey);
            showStatus('Room encryption key rotated by host');
          }
        });
      },
      onGuestRevoked: () => {
        if (!active) return;
        setRoomKeyB64(null);
        roomKeyB64Ref.current = null;
        nextSession.setRoomKey(null);
        setGateState('revoked');
      },
    });
    accessCtrlRef.current = ctrl;

    // Auto-knock immediately when a guest lands in waiting state (?access=approval)
    if (!isHost && gateState === 'waiting') {
      void ctrl.startKnocking(localUser.name);
    }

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
        const persistedOut = nextSession.getOutputSnapshot();
        if (persistedOut.entries.length > 0 || persistedOut.meta.status !== 'idle') {
          setEntries(persistedOut.entries);
          setOutputMeta(persistedOut.meta);
          if (persistedOut.meta.status === 'ok' || persistedOut.meta.status === 'error') {
            setLastDurationMs(persistedOut.meta.durationMs);
            setLastRunOk(persistedOut.meta.status === 'ok');
          }
        }
      }
    });

    return () => {
      active = false;
      ctrl.destroy();
      accessCtrlRef.current = null;
      nextSession.destroy();
    };
    // Re-create only when switching rooms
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

  const localUserRef = useRef(localUser);
  localUserRef.current = localUser;

  const roleRef = useRef(role);
  roleRef.current = role;

  const handleClear = useCallback(() => {
    if (roleRef.current !== 'viewer' && sessionRef.current) {
      sessionRef.current.clearSharedOutput();
    } else {
      setEntries([]);
      setOutputMeta(EMPTY_OUTPUT_META);
      setLastDurationMs(null);
      setLastRunOk(null);
    }
  }, []);

  const languageRef = useRef(language);
  languageRef.current = language;

  const handleRun = useCallback(() => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    const code = activeSession.getCode();
    const lang = languageRef.current;
    const canShare = roleRef.current !== 'viewer';
    const user = localUserRef.current;

    setActiveRightTab('output');

    let sharedRunToken: string | undefined;
    if (canShare) {
      sharedRunToken = activeSession.startSharedRun({
        runnerName: user.name,
        runnerColor: user.color,
        language: lang,
      });
    } else {
      setEntries([]);
      setOutputMeta({
        runToken: null,
        runnerName: `${user.name} (local)`,
        runnerColor: user.color,
        language: lang,
        status: 'running',
        durationMs: null,
      });
      setLastDurationMs(null);
      setLastRunOk(null);
    }

    runnerRef.current?.run(lang, code, {
      onLog: (level, text) => {
        const entry: ConsoleEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          level,
          text,
          timestamp: Date.now(),
        };
        if (canShare) {
          activeSession.appendSharedOutput(entry, sharedRunToken);
        } else {
          appendLog(level, text);
        }
      },
      onClear: () => {
        if (canShare) {
          activeSession.clearSharedOutput();
        } else {
          setEntries([]);
        }
      },
      onRuntimeState: (state, detail) => {
        setRuntimeState(state);
        setRuntimeDetail(detail ?? '');
      },
      onComplete: ({ ok, durationMs, aborted }) => {
        if (canShare) {
          activeSession.finishSharedRun({ ok, durationMs, aborted }, sharedRunToken);
        } else {
          setLastDurationMs(durationMs);
          setLastRunOk(ok);
          setOutputMeta((prev) => ({
            ...prev,
            status: aborted ? 'aborted' : ok ? 'ok' : 'error',
            durationMs,
          }));
        }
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
      if (role === 'viewer') return;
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
    [role, showStatus],
  );

  const handleCopyRoomLink = useCallback(async () => {
    const url = buildRoomUrl(window.location.href, roomId, {
      keyB64: roomKeyB64Ref.current,
      accessMode: accessModeRef.current,
    });
    window.history.replaceState(null, '', url);
    setSnapshotBanner(false);
    const ok = await copyText(url);
    showStatus(
      ok
        ? accessModeRef.current === 'approval'
          ? 'Invite link copied (host approval required)'
          : 'Encrypted room link copied (#k=...)'
        : 'Failed to copy room link',
    );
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
    const nextKey = generateRoomKeyBase64Url();
    saveHostRoomRecord(nextRoom, { roomKeyB64: nextKey, accessMode: 'approval' });

    pendingSeedRef.current = { isNewRoom: true, snapshot: null };
    roomKeyB64Ref.current = nextKey;
    accessModeRef.current = 'approval';

    const nextUrl = buildRoomUrl(window.location.href, nextRoom, {
      keyB64: nextKey,
      accessMode: 'approval',
    });
    window.history.pushState(null, '', nextUrl);

    setRoomKeyB64(nextKey);
    setAccessMode('approval');
    setRole('host');
    setGateState('granted');
    setPendingRequests([]);
    setApprovedMembers([]);
    setSnapshotBanner(false);
    setEntries([]);
    setOutputMeta(EMPTY_OUTPUT_META);
    setLastDurationMs(null);
    setLastRunOk(null);
    setRoomId(nextRoom);
    showStatus(`Created private room ${nextRoom} (Host Approval)`);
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

  // --- Host privacy & approval handlers ---

  const handleChangeAccessMode = useCallback(
    (nextMode: AccessMode) => {
      if (role !== 'host' || nextMode === accessModeRef.current) return;

      let activeKeyB64 = roomKeyB64Ref.current ?? generateRoomKeyBase64Url();

      if (nextMode === 'approval') {
        // Rotate key when switching from open E2EE link -> Approval so previously shared #k= links lose future access
        activeKeyB64 = generateRoomKeyBase64Url();
        roomKeyB64Ref.current = activeKeyB64;
        setRoomKeyB64(activeKeyB64);
        void importRoomKey(activeKeyB64).then((cryptoKey) => {
          if (cryptoKey) {
            sessionRef.current?.setRoomKey(cryptoKey);
          }
        });
        void accessCtrlRef.current?.distributeNewKeyToApproved(activeKeyB64);
      }

      accessModeRef.current = nextMode;
      setAccessMode(nextMode);
      saveHostRoomRecord(roomId, { roomKeyB64: activeKeyB64, accessMode: nextMode });

      const nextUrl = buildRoomUrl(window.location.href, roomId, {
        keyB64: activeKeyB64,
        accessMode: nextMode,
      });
      window.history.replaceState(null, '', nextUrl);

      showStatus(
        nextMode === 'approval'
          ? 'Host Approval enabled & room key rotated'
          : 'Switched to E2EE Link mode (#k= restored)',
      );
    },
    [role, roomId, showStatus],
  );

  const handleApproveRequest = useCallback(
    (guestId: string, guestRole: GuestRole) => {
      const key = roomKeyB64Ref.current;
      if (!key) return;
      void accessCtrlRef.current?.approveRequest(guestId, guestRole, key).then((ok) => {
        if (ok) {
          showStatus(`Approved guest as ${guestRole === 'viewer' ? 'View-only' : 'Editor'}`);
        }
      });
    },
    [showStatus],
  );

  const handleDenyRequest = useCallback(
    (guestId: string) => {
      if (accessCtrlRef.current?.denyRequest(guestId)) {
        showStatus('Access request denied');
      }
    },
    [showStatus],
  );

  const handleUpdateMemberRole = useCallback(
    (guestId: string, nextRole: GuestRole) => {
      if (accessCtrlRef.current?.updateMemberRole(guestId, nextRole)) {
        showStatus(`Updated member role to ${nextRole === 'viewer' ? 'View-only' : 'Editor'}`);
      }
    },
    [showStatus],
  );

  const handleRevokeMember = useCallback(
    (guestId: string) => {
      const rotatedKey = generateRoomKeyBase64Url();
      roomKeyB64Ref.current = rotatedKey;
      setRoomKeyB64(rotatedKey);
      saveHostRoomRecord(roomId, { roomKeyB64: rotatedKey, accessMode: accessModeRef.current });

      void importRoomKey(rotatedKey).then((cryptoKey) => {
        if (cryptoKey) {
          sessionRef.current?.setRoomKey(cryptoKey);
        }
      });
      void accessCtrlRef.current?.revokeMemberAndRekey(guestId, rotatedKey).then((ok) => {
        if (ok) {
          showStatus('Member revoked & room key rotated');
        }
      });
    },
    [roomId, showStatus],
  );

  const handleGuestRequestAccess = useCallback(
    (displayName: string) => {
      setLocalUser((prev) => {
        const updated = { ...prev, name: displayName };
        saveLocalUserName(updated.name, updated.color);
        sessionRef.current?.updateLocalUser(updated.name, updated.color);
        return updated;
      });
      setGateState('waiting');
      void accessCtrlRef.current?.startKnocking(displayName);
      showStatus('Access request sent to host');
    },
    [showStatus],
  );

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

  const isLockedOut = gateState !== 'granted';
  const leadRequest = pendingRequests[0];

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
          accessMode={accessMode}
          role={role}
          pendingCount={pendingRequests.length}
          isLockedOut={isLockedOut}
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

        {/* Host inline approval banner when a guest knocks */}
        {role === 'host' && leadRequest && (
          <div
            className="flex flex-wrap shrink-0 items-center justify-between gap-2 border-b border-[var(--attention-muted)] bg-[var(--attention-subtle)] px-3 py-2 text-[12.5px] text-[var(--fg-default)]"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: leadRequest.color }}
                aria-hidden="true"
              />
              <span>
                <strong>{leadRequest.name}</strong> is requesting access to this room
                {pendingRequests.length > 1 ? ` (+${pendingRequests.length - 1} more)` : ''}.
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleApproveRequest(leadRequest.guestId, 'editor')}
              >
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Approve · Edit</span>
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={() => handleApproveRequest(leadRequest.guestId, 'viewer')}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View-only</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDenyRequest(leadRequest.guestId)}
                className="text-[var(--danger-fg)] hover:text-[var(--danger-fg)]"
              >
                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Deny</span>
              </Button>
            </div>
          </div>
        )}

        {snapshotBanner && !isLockedOut && (
          <div
            className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--accent-muted)] bg-[var(--accent-subtle)] px-3 py-2 text-[12.5px] text-[var(--fg-default)]"
            role="note"
          >
            <span>
              Loaded from shared snapshot. Edits stay in a fresh encrypted live room you can share
              anytime.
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

        {isLockedOut ? (
          <WaitingRoom
            roomId={roomId}
            gateState={gateState}
            userName={localUser.name}
            onRequestAccess={handleGuestRequestAccess}
            onCreateNewRoom={handleNewRoom}
          />
        ) : (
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
                  readOnly={role === 'viewer'}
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
              outputMeta={outputMeta}
              language={language}
              runtimeState={runtimeState}
              runtimeDetail={runtimeDetail}
              lastDurationMs={lastDurationMs}
              lastRunOk={lastRunOk}
              roomId={roomId}
              userName={localUser.name}
              peers={peers}
              accessMode={accessMode}
              role={role}
              pendingRequests={pendingRequests}
              approvedMembers={approvedMembers}
              onClear={handleClear}
              onCopyOutput={handleCopyOutput}
              onCopyRoomLink={handleCopyRoomLink}
              onCopySnapshotLink={handleCopySnapshotLink}
              onRenameUser={handleRenameUser}
              onChangeAccessMode={handleChangeAccessMode}
              onApproveRequest={handleApproveRequest}
              onDenyRequest={handleDenyRequest}
              onUpdateMemberRole={handleUpdateMemberRole}
              onRevokeMember={handleRevokeMember}
            />
          </main>
        )}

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
