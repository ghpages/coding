import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  CornerDownLeft,
  Info,
  XCircle,
} from 'lucide-react';
import { LANGUAGE_META } from '@/lib/defaults';
import type { ConsoleEntry, ConsoleLevel, Language } from '@/types';

interface OutputTabProps {
  entries: ConsoleEntry[];
  language: Language;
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

export function OutputTab({ entries, language }: OutputTabProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [entries]);

  return (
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
            <p className="font-sans text-[12.5px] text-[var(--fg-muted)] max-w-[42ch]">
              {LANGUAGE_META[language].privacySummary}
            </p>
          </div>

          <div className="flex flex-col gap-2 text-[12px] text-[var(--fg-muted)] font-sans">
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <kbd className="primer-kbd">Ctrl</kbd>
              <span>+</span>
              <kbd className="primer-kbd">Enter</kbd>
              <span>(or</span>
              <kbd className="primer-kbd">:w</kbd>
              <span>in Vim) to execute</span>
            </div>
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <kbd className="primer-kbd">Ctrl</kbd>
              <span>+</span>
              <kbd className="primer-kbd">K</kbd>
              <span>to clear console</span>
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
  );
}
