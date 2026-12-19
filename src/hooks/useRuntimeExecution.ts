import { useCallback, useEffect, useRef, useState } from 'react';
import { copyText } from '@/lib/clipboard';
import { EMPTY_OUTPUT_META, type CollabSession } from '@/lib/collab';
import { randomId } from '@/lib/crypto';
import { LANGUAGE_META } from '@/lib/defaults';
import type { RuntimeRunner } from '@/runtime/runner';
import type {
  ConsoleEntry,
  ConsoleLevel,
  Language,
  ParticipantRole,
  RightPanelTab,
  RuntimeState,
  SharedOutputMeta,
} from '@/types';

const EXTERNAL_CONFIRM_PREFIX = 'coding-pages:ext-confirmed:';

export function markExternalLangConfirmed(roomId: string, lang: Language): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${EXTERNAL_CONFIRM_PREFIX}${roomId}:${lang}`, '1');
  } catch {
    // ignore storage errors
  }
}

export function isExternalLangConfirmed(roomId: string, lang: Language): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  try {
    return sessionStorage.getItem(`${EXTERNAL_CONFIRM_PREFIX}${roomId}:${lang}`) === '1';
  } catch {
    return false;
  }
}

interface UseRuntimeExecutionParams {
  roomId: string;
  sessionRef: React.RefObject<CollabSession | null>;
  languageRef: React.RefObject<Language>;
  roleRef: React.RefObject<ParticipantRole>;
  localUser: { name: string; color: string };
  isLockedOut: boolean;
  remoteExternalLangFlag: boolean;
  clearRemoteExternalLangFlag: () => void;
  entries: ConsoleEntry[];
  setEntries: React.Dispatch<React.SetStateAction<ConsoleEntry[]>>;
  setOutputMeta: React.Dispatch<React.SetStateAction<SharedOutputMeta>>;
  setLastDurationMs: React.Dispatch<React.SetStateAction<number | null>>;
  setLastRunOk: React.Dispatch<React.SetStateAction<boolean | null>>;
  setActiveRightTab: React.Dispatch<React.SetStateAction<RightPanelTab>>;
  recordBeforeRun: () => void;
  showStatus: (msg: string) => void;
}

export function useRuntimeExecution({
  roomId,
  sessionRef,
  languageRef,
  roleRef,
  localUser,
  isLockedOut,
  remoteExternalLangFlag,
  clearRemoteExternalLangFlag,
  entries,
  setEntries,
  setOutputMeta,
  setLastDurationMs,
  setLastRunOk,
  setActiveRightTab,
  recordBeforeRun,
  showStatus,
}: UseRuntimeExecutionParams) {
  const [runtimeState, setRuntimeState] = useState<RuntimeState>('idle');
  const [runtimeDetail, setRuntimeDetail] = useState('');
  const [pendingExternalConfirm, setPendingExternalConfirm] = useState<Language | null>(null);

  const runnerRef = useRef<RuntimeRunner | null>(null);
  const runnerPromiseRef = useRef<Promise<RuntimeRunner> | null>(null);
  const unmountedRef = useRef(false);

  const ensureRunner = useCallback((): Promise<RuntimeRunner> => {
    if (runnerRef.current) return Promise.resolve(runnerRef.current);
    if (!runnerPromiseRef.current) {
      runnerPromiseRef.current = import('@/runtime/runner').then(({ RuntimeRunner: RunnerCls }) => {
        const instance = new RunnerCls();
        if (unmountedRef.current) {
          instance.destroy();
        } else {
          runnerRef.current = instance;
        }
        return instance;
      });
    }
    return runnerPromiseRef.current;
  }, []);

  const localUserRef = useRef(localUser);
  localUserRef.current = localUser;

  const remoteExternalFlagRef = useRef(remoteExternalLangFlag);
  remoteExternalFlagRef.current = remoteExternalLangFlag;

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      runnerRef.current?.destroy();
      runnerRef.current = null;
    };
  }, []);

  const appendLocalLog = useCallback(
    (level: ConsoleLevel, text: string) => {
      setEntries((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${randomId(4)}`,
          level,
          text,
          timestamp: Date.now(),
        },
      ]);
    },
    [setEntries],
  );

  const handleClear = useCallback(() => {
    if (roleRef.current !== 'viewer' && sessionRef.current) {
      sessionRef.current.clearSharedOutput();
    } else {
      setEntries([]);
      setOutputMeta(EMPTY_OUTPUT_META);
      setLastDurationMs(null);
      setLastRunOk(null);
    }
  }, [roleRef, sessionRef, setEntries, setLastDurationMs, setLastRunOk, setOutputMeta]);

  const executeNow = useCallback(() => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;
    const code = activeSession.getCode();
    const lang = languageRef.current;
    const canShare = roleRef.current !== 'viewer';
    const user = localUserRef.current;

    recordBeforeRun();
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

    void ensureRunner().then((runner) => {
      if (unmountedRef.current) return;
      runner.run(lang, code, {
      onLog: (level, text) => {
        const entry: ConsoleEntry = {
          id: `${Date.now()}-${randomId(4)}`,
          level,
          text,
          timestamp: Date.now(),
        };
        if (canShare) {
          activeSession.appendSharedOutput(entry, sharedRunToken);
        } else {
          appendLocalLog(level, text);
        }
      },
      onClear: () => {
        if (canShare) {
          // Spec fix: clear entries ONLY while preserving runToken & status:'running'
          activeSession.clearSharedOutputEntries(sharedRunToken);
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
    });
  }, [
    appendLocalLog,
    ensureRunner,
    languageRef,
    recordBeforeRun,
    roleRef,
    sessionRef,
    setActiveRightTab,
    setEntries,
    setLastDurationMs,
    setLastRunOk,
    setOutputMeta,
    showStatus,
  ]);

  const handleRun = useCallback(() => {
    const lang = languageRef.current;
    // Security [#11 / L-4]: Require one-time local confirmation per (roomId, lang) before
    // transmitting code to an external compiler API (survives page reloads).
    if (
      LANGUAGE_META[lang].locality === 'external' &&
      (remoteExternalFlagRef.current || !isExternalLangConfirmed(roomId, lang))
    ) {
      setPendingExternalConfirm(lang);
      return;
    }
    executeNow();
  }, [executeNow, languageRef, roomId]);

  const confirmExternalRun = useCallback(() => {
    const lang = languageRef.current;
    markExternalLangConfirmed(roomId, lang);
    setPendingExternalConfirm(null);
    clearRemoteExternalLangFlag();
    executeNow();
  }, [clearRemoteExternalLangFlag, executeNow, languageRef, roomId]);

  const cancelExternalRun = useCallback(() => {
    setPendingExternalConfirm(null);
  }, []);

  const handleStop = useCallback(() => {
    runnerRef.current?.stop();
    showStatus('Execution stopped');
  }, [showStatus]);

  const handleCopyOutput = useCallback(async () => {
    if (entries.length === 0) return false;
    const text = entries.map((e) => e.text).join('\n');
    const ok = await copyText(text);
    showStatus(ok ? 'Output copied to clipboard' : 'Copy failed');
    return ok;
  }, [entries, showStatus]);

  // Spec fix: Global Ctrl/Cmd+Enter (Run) and Ctrl/Cmd+K (Clear) shortcuts work everywhere
  useEffect(() => {
    if (isLockedOut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        handleRun();
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClear, handleRun, isLockedOut]);

  return {
    runtimeState,
    runtimeDetail,
    setRuntimeState,
    setRuntimeDetail,
    pendingExternalConfirm,
    confirmExternalRun,
    cancelExternalRun,
    handleRun,
    handleStop,
    handleClear,
    handleCopyOutput,
  };
}
