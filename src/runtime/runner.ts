import { deriveMarkdownFilenameFromSource } from '@/lib/markdownOutline';
import type { ConsoleLevel, Language, RuntimeState } from '@/types';
import { DartSandbox } from './dartSandbox';
import {
  CPP_COMPILER_CONFIG,
  ExternalCompilerSandbox,
  RUST_COMPILER_CONFIG,
} from './externalCompilerSandbox';
import { GoSandbox } from './goSandbox';
import { JsSandbox } from './jsSandbox';
import { runKotlinCode } from './kotlinRunner';
import { PySandbox } from './pySandbox';
import { SwiftSandbox } from './swiftSandbox';

export interface RunCallbacks {
  onLog: (level: ConsoleLevel, text: string) => void;
  onClear: () => void;
  onRuntimeState: (state: RuntimeState, detail?: string) => void;
  onComplete: (result: { ok: boolean; durationMs: number; aborted?: boolean }) => void;
}

type ActiveKind = 'js' | 'py' | 'dart' | 'swift' | 'go' | 'rust' | 'cpp' | 'kotlin';

export class RuntimeRunner {
  private jsSandbox: JsSandbox | null = null;
  private pySandbox: PySandbox | null = null;
  private dartSandbox: DartSandbox | null = null;
  private swiftSandbox: SwiftSandbox | null = null;
  private goSandbox: GoSandbox | null = null;
  private rustSandbox: ExternalCompilerSandbox | null = null;
  private cppSandbox: ExternalCompilerSandbox | null = null;
  private runSeq = 0;
  private activeRun: {
    runId: number;
    kind: ActiveKind;
    abortController?: AbortController;
    callbacks: RunCallbacks;
  } | null = null;

  private getJsSandbox(): JsSandbox {
    if (!this.jsSandbox) {
      this.jsSandbox = new JsSandbox();
    }
    return this.jsSandbox;
  }

  private getPySandbox(): PySandbox {
    if (!this.pySandbox) {
      this.pySandbox = new PySandbox();
    }
    return this.pySandbox;
  }

  private getDartSandbox(): DartSandbox {
    if (!this.dartSandbox) {
      this.dartSandbox = new DartSandbox();
    }
    return this.dartSandbox;
  }

  private getSwiftSandbox(): SwiftSandbox {
    if (!this.swiftSandbox) {
      this.swiftSandbox = new SwiftSandbox();
    }
    return this.swiftSandbox;
  }

  private getGoSandbox(): GoSandbox {
    if (!this.goSandbox) {
      this.goSandbox = new GoSandbox();
    }
    return this.goSandbox;
  }

  private getRustSandbox(): ExternalCompilerSandbox {
    if (!this.rustSandbox) {
      this.rustSandbox = new ExternalCompilerSandbox(RUST_COMPILER_CONFIG);
    }
    return this.rustSandbox;
  }

  private getCppSandbox(): ExternalCompilerSandbox {
    if (!this.cppSandbox) {
      this.cppSandbox = new ExternalCompilerSandbox(CPP_COMPILER_CONFIG);
    }
    return this.cppSandbox;
  }

  private finishActiveRun(result: { ok: boolean; durationMs: number; aborted?: boolean }): void {
    const active = this.activeRun;
    if (!active) return;
    this.activeRun = null;
    active.callbacks.onRuntimeState(result.ok ? 'ready' : 'error');
    active.callbacks.onComplete(result);
  }

  run(language: Language, code: string, callbacks: RunCallbacks): void {
    if (this.activeRun) {
      this.stop();
    }

    const runId = ++this.runSeq;

    if (language === 'markdown') {
      const start = performance.now();
      callbacks.onClear();
      callbacks.onRuntimeState('running', 'Analyzing Markdown...');
      const lines = code ? code.split('\n') : [];
      const words = code.trim() ? code.trim().split(/\s+/).length : 0;
      const headings = lines.filter((l) => /^#{1,6}\s+/.test(l)).length;
      const gists = lines.filter((l) => /^https:\/\/gist\.github\.com\//.test(l.trim())).length;
      const mdFilename = deriveMarkdownFilenameFromSource(code);
      callbacks.onLog(
        'info',
        `${mdFilename} — ${words} words · ${lines.length} lines · ${headings} headings${gists > 0 ? ` · ${gists} GitHub Gist${gists === 1 ? '' : 's'}` : ''}`,
      );
      callbacks.onRuntimeState('ready');
      callbacks.onComplete({ ok: true, durationMs: Math.max(1, Math.round(performance.now() - start)) });
      return;
    }

    if (language === 'javascript' || language === 'typescript') {
      this.activeRun = { runId, kind: 'js', callbacks };
      callbacks.onRuntimeState(
        'running',
        language === 'typescript' ? 'Transpiling & running TS...' : 'Running JS...',
      );
      this.getJsSandbox().run(runId, language, code, {
        onLog: (level, text) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onLog(level, text);
        },
        onClear: () => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onClear();
        },
        onDone: ({ ok, durationMs }) => {
          if (this.activeRun?.runId !== runId) return;
          this.finishActiveRun({ ok, durationMs });
        },
      });
      return;
    }

    if (language === 'python') {
      this.activeRun = { runId, kind: 'py', callbacks };
      void this.getPySandbox().run(runId, code, {
        onStatus: (status, message) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onRuntimeState(status, message);
        },
        onLog: (level, text) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onLog(level, text);
        },
        onDone: ({ ok, durationMs }) => {
          if (this.activeRun?.runId !== runId) return;
          this.finishActiveRun({ ok, durationMs });
        },
      });
      return;
    }

    if (language === 'flutter') {
      const start = performance.now();
      callbacks.onClear();
      callbacks.onRuntimeState('running', 'Launching Flutter Web preview...');
      callbacks.onLog('info', 'Flutter Web Live Preview synced.');
      callbacks.onRuntimeState('ready');
      callbacks.onComplete({
        ok: true,
        durationMs: Math.max(1, Math.round(performance.now() - start)),
      });
      return;
    }

    if (language === 'dart') {
      this.activeRun = { runId, kind: 'dart', callbacks };
      void this.getDartSandbox().run(runId, code, {
        onStatus: (status, message) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onRuntimeState(status, message);
        },
        onLog: (level, text) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onLog(level, text);
        },
        onDone: ({ ok, durationMs }) => {
          if (this.activeRun?.runId !== runId) return;
          this.finishActiveRun({ ok, durationMs });
        },
      });
      return;
    }

    if (language === 'swift') {
      this.activeRun = { runId, kind: 'swift', callbacks };
      void this.getSwiftSandbox().run(runId, code, {
        onStatus: (status, message) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onRuntimeState(status, message);
        },
        onLog: (level, text) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onLog(level, text);
        },
        onDone: ({ ok, durationMs }) => {
          if (this.activeRun?.runId !== runId) return;
          this.finishActiveRun({ ok, durationMs });
        },
      });
      return;
    }

    if (language === 'go' || language === 'rust' || language === 'cpp') {
      this.activeRun = { runId, kind: language, callbacks };
      const sandbox =
        language === 'go'
          ? this.getGoSandbox()
          : language === 'rust'
            ? this.getRustSandbox()
            : this.getCppSandbox();
      void sandbox.run(runId, code, {
        onStatus: (status, message) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onRuntimeState(status, message);
        },
        onLog: (level, text) => {
          if (this.activeRun?.runId !== runId) return;
          callbacks.onLog(level, text);
        },
        onDone: ({ ok, durationMs }) => {
          if (this.activeRun?.runId !== runId) return;
          this.finishActiveRun({ ok, durationMs });
        },
      });
      return;
    }

    // Kotlin via official JetBrains Kotlin Compiler Server API
    const abortController = new AbortController();
    this.activeRun = { runId, kind: 'kotlin', abortController, callbacks };
    callbacks.onRuntimeState('loading', 'Compiling & running Kotlin...');
    callbacks.onLog('system', 'Compiling via JetBrains Kotlin API...');

    runKotlinCode(code, abortController.signal)
      .then((res) => {
        if (this.activeRun?.runId !== runId) return;
        for (const entry of res.entries) {
          callbacks.onLog(entry.level, entry.text);
        }
        this.finishActiveRun({ ok: res.ok, durationMs: res.durationMs });
      })
      .catch((err) => {
        if (this.activeRun?.runId !== runId) return;
        if (abortController.signal.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        callbacks.onLog('error', message);
        this.finishActiveRun({ ok: false, durationMs: 0 });
      });
  }

  stop(): void {
    const active = this.activeRun;
    if (!active) return;

    if (active.kind === 'js' && this.jsSandbox) {
      this.jsSandbox.stop();
    } else if (active.kind === 'py' && this.pySandbox) {
      this.pySandbox.stop();
    } else if (active.kind === 'dart' && this.dartSandbox) {
      this.dartSandbox.stop();
    } else if (active.kind === 'swift' && this.swiftSandbox) {
      this.swiftSandbox.stop();
    } else if (active.kind === 'go' && this.goSandbox) {
      this.goSandbox.stop();
    } else if (active.kind === 'rust' && this.rustSandbox) {
      this.rustSandbox.stop();
    } else if (active.kind === 'cpp' && this.cppSandbox) {
      this.cppSandbox.stop();
    } else if (active.kind === 'kotlin' && active.abortController) {
      active.abortController.abort();
    }

    active.callbacks.onLog('system', 'Execution terminated by user.');
    this.activeRun = null;
    active.callbacks.onRuntimeState('idle', 'Stopped');
    active.callbacks.onComplete({ ok: false, durationMs: 0, aborted: true });
  }

  destroy(): void {
    this.activeRun?.abortController?.abort();
    this.activeRun = null;
    if (this.jsSandbox) {
      this.jsSandbox.destroy();
      this.jsSandbox = null;
    }
    if (this.pySandbox) {
      this.pySandbox.destroy();
      this.pySandbox = null;
    }
    if (this.dartSandbox) {
      this.dartSandbox.destroy();
      this.dartSandbox = null;
    }
    if (this.swiftSandbox) {
      this.swiftSandbox.destroy();
      this.swiftSandbox = null;
    }
    if (this.goSandbox) {
      this.goSandbox.destroy();
      this.goSandbox = null;
    }
    if (this.rustSandbox) {
      this.rustSandbox.destroy();
      this.rustSandbox = null;
    }
    if (this.cppSandbox) {
      this.cppSandbox.destroy();
      this.cppSandbox = null;
    }
  }
}
