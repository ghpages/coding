import { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  GitCommitHorizontal,
  GitCompare,
  History,
  RotateCcw,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LANGUAGE_META } from '@/lib/defaults';
import { collapseDiffContext, computeLineDiff } from '@/lib/lineDiff';
import type { EditRevision, EditRevisionTrigger } from '@/types';

interface HistoryTabProps {
  revisions: EditRevision[];
  currentCode: string;
  readOnly: boolean;
  onSaveCheckpoint: (note?: string) => Promise<void>;
  onRestoreRevision: (rev: EditRevision) => Promise<void>;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(timestamp).toLocaleDateString();
}

function triggerLabel(trigger: EditRevisionTrigger): string {
  switch (trigger) {
    case 'checkpoint':
      return 'Checkpoint';
    case 'run':
      return 'Pre-run';
    case 'restore':
      return 'Restored';
    case 'initial':
      return 'Initial';
    case 'idle':
    default:
      return 'Auto';
  }
}

export function HistoryTab({
  revisions,
  currentCode,
  readOnly,
  onSaveCheckpoint,
  onRestoreRevision,
}: HistoryTabProps) {
  const [checkpointNote, setCheckpointNote] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<'vs-current' | 'vs-parent'>('vs-parent');

  const latestRevision = revisions[0] ?? null;
  const hasWorkingChanges = latestRevision ? latestRevision.code !== currentCode : currentCode.length > 0;

  const selectedIndex = useMemo(
    () => (selectedId ? revisions.findIndex((r) => r.id === selectedId) : -1),
    [revisions, selectedId],
  );
  const selectedRevision = selectedIndex >= 0 ? revisions[selectedIndex] : null;
  const parentRevision =
    selectedIndex >= 0 && selectedIndex + 1 < revisions.length
      ? revisions[selectedIndex + 1]
      : null;

  const diffData = useMemo(() => {
    if (!selectedRevision) return null;
    if (compareMode === 'vs-current') {
      const result = computeLineDiff(selectedRevision.code, currentCode);
      return {
        label: `${selectedRevision.shortHash} → Working buffer`,
        result,
        items: collapseDiffContext(result.lines, 2),
      };
    }
    const baseText = parentRevision ? parentRevision.code : '';
    const result = computeLineDiff(baseText, selectedRevision.code);
    return {
      label: parentRevision
        ? `${parentRevision.shortHash} → ${selectedRevision.shortHash}`
        : `Empty → ${selectedRevision.shortHash}`,
      result,
      items: collapseDiffContext(result.lines, 2),
    };
  }, [compareMode, currentCode, parentRevision, selectedRevision]);

  const handleCreateCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    await onSaveCheckpoint(checkpointNote.trim() || undefined);
    setCheckpointNote('');
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      {/* Checkpoint composer bar */}
      <form
        onSubmit={(e) => void handleCreateCheckpoint(e)}
        className="flex shrink-0 items-center gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2"
      >
        <Input
          value={checkpointNote}
          onChange={(e) => setCheckpointNote(e.target.value)}
          maxLength={80}
          disabled={readOnly || !hasWorkingChanges}
          placeholder={
            readOnly
              ? 'View-only mode — inspect history below'
              : !hasWorkingChanges
                ? 'No changes since latest revision'
                : 'Checkpoint message (optional)...'
          }
          aria-label="Checkpoint message"
          className="h-[26px] text-[12px]"
        />
        <Button type="submit" variant="default" size="sm" disabled={readOnly || !hasWorkingChanges}>
          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Checkpoint</span>
        </Button>
      </form>

      {/* Diff comparison drawer when a commit is selected */}
      {selectedRevision && diffData && (
        <div className="flex max-h-[52%] shrink-0 flex-col border-b border-[var(--border-default)] bg-[var(--bg-canvas-default)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] px-3 py-1.5 text-[12px]">
            <div className="flex items-center gap-2 min-w-0">
              <GitCompare className="h-3.5 w-3.5 shrink-0 text-[var(--accent-fg)]" aria-hidden="true" />
              <span className="font-mono font-semibold text-[var(--fg-default)] truncate">
                {diffData.label}
              </span>
              <span className="font-mono text-[11px] text-[var(--success-fg)] tabular-nums">
                +{diffData.result.additions}
              </span>
              <span className="font-mono text-[11px] text-[var(--danger-fg)] tabular-nums">
                -{diffData.result.deletions}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <Button
                variant="toggle"
                size="sm"
                aria-pressed={compareMode === 'vs-parent'}
                onClick={() => setCompareMode('vs-parent')}
                className="h-[22px] px-1.5 text-[11px]"
              >
                Commit diff
              </Button>
              <Button
                variant="toggle"
                size="sm"
                aria-pressed={compareMode === 'vs-current'}
                onClick={() => setCompareMode('vs-current')}
                className="h-[22px] px-1.5 text-[11px]"
              >
                vs Current
              </Button>
              {!readOnly && (
                <Button
                  variant="accent"
                  size="sm"
                  onClick={() => void onRestoreRevision(selectedRevision)}
                  className="h-[22px] px-2 text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Restore</span>
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSelectedId(null)}
                aria-label="Close diff viewer"
                className="h-[22px] w-[22px]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-[1.5]">
            {!diffData.result.hasChanges ? (
              <div className="px-3 py-4 text-center font-sans text-[12px] text-[var(--fg-muted)]">
                No line differences between these versions.
              </div>
            ) : (
              <div className="divide-y divide-transparent">
                {diffData.items.map((item, idx) => {
                  if (item.type === 'hunk') {
                    return (
                      <div
                        key={`hunk-${idx}`}
                        className="bg-[var(--accent-subtle)] px-3 py-0.5 text-[11px] text-[var(--fg-muted)] tabular-nums select-none"
                      >
                        @@ … {item.hiddenCount} unchanged{' '}
                        {item.hiddenCount === 1 ? 'line' : 'lines'} … @@
                      </div>
                    );
                  }
                  const rowBg =
                    item.type === 'add'
                      ? 'bg-[var(--success-subtle)] text-[var(--fg-default)]'
                      : item.type === 'del'
                        ? 'bg-[var(--danger-subtle)] text-[var(--fg-default)]'
                        : 'text-[var(--fg-muted)]';
                  const signColor =
                    item.type === 'add'
                      ? 'text-[var(--success-fg)]'
                      : item.type === 'del'
                        ? 'text-[var(--danger-fg)]'
                        : 'text-[var(--fg-subtle)]';
                  const sign = item.type === 'add' ? '+' : item.type === 'del' ? '-' : ' ';

                  return (
                    <div key={`line-${idx}`} className={`flex items-stretch ${rowBg}`}>
                      <span className="w-[34px] shrink-0 select-none border-r border-[var(--border-muted)] px-1 text-right text-[11px] text-[var(--fg-subtle)] tabular-nums">
                        {item.oldLine ?? ''}
                      </span>
                      <span className="w-[34px] shrink-0 select-none border-r border-[var(--border-muted)] px-1 text-right text-[11px] text-[var(--fg-subtle)] tabular-nums">
                        {item.newLine ?? ''}
                      </span>
                      <span
                        className={`w-[18px] shrink-0 select-none text-center font-semibold ${signColor}`}
                      >
                        {sign}
                      </span>
                      <pre className="m-0 flex-1 whitespace-pre-wrap break-all pr-2 font-mono text-[12px] leading-[1.5]">
                        {item.text || ' '}
                      </pre>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Commit timeline */}
      <div className="flex-1 min-h-0 overflow-auto p-3">
        {revisions.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <History className="h-5 w-5 text-[var(--fg-subtle)]" aria-hidden="true" />
            <p className="m-0 text-[13px] font-medium text-[var(--fg-default)]">
              No edit records yet
            </p>
            <p className="m-0 max-w-[38ch] text-[12px] text-[var(--fg-muted)]">
              Revisions are recorded automatically in IndexedDB after 3 seconds of idle typing,
              before runs, or whenever you click Checkpoint.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="m-0 text-[11.5px] text-[var(--fg-muted)]">
              Auto-recorded on 3s idle &amp; before runs · Stored locally in IndexedDB
            </p>
            <div className="divide-y divide-[var(--border-muted)] rounded-[6px] border border-[var(--border-default)] overflow-hidden">
              {revisions.map((rev, index) => {
                const isSelected = rev.id === selectedId;
                const isLatest = index === 0;
                return (
                  <div
                    key={rev.id}
                    className={`flex flex-col gap-1.5 px-3 py-2.5 transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent-subtle)]'
                        : 'bg-[var(--bg-canvas-default)] hover:bg-[var(--bg-canvas-subtle)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <GitCommitHorizontal
                          className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]"
                          aria-hidden="true"
                        />
                        <code className="font-mono text-[11.5px] font-semibold text-[var(--accent-fg)]">
                          {rev.shortHash}
                        </code>
                        <span className="text-[12.5px] font-medium text-[var(--fg-default)] truncate">
                          {rev.summary}
                        </span>
                        <Badge
                          variant={rev.trigger === 'checkpoint' ? 'accent' : 'default'}
                          className="text-[11px]"
                        >
                          {triggerLabel(rev.trigger)}
                        </Badge>
                        {isLatest && (
                          <Badge variant="success" className="text-[11px]">
                            HEAD
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="default"
                          size="sm"
                          onClick={() => setSelectedId(isSelected ? null : rev.id)}
                          className="h-[22px] px-2 text-[11px]"
                        >
                          <GitCompare className="h-3 w-3" aria-hidden="true" />
                          <span>{isSelected ? 'Hide' : 'Compare'}</span>
                        </Button>
                        {!readOnly && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void onRestoreRevision(rev)}
                            className="h-[22px] px-2 text-[11px]"
                            title={`Restore ${rev.shortHash}`}
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span className="hidden sm:inline">Restore</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--fg-muted)]">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: rev.authorColor }}
                            aria-hidden="true"
                          />
                          <span>{rev.authorName}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{LANGUAGE_META[rev.language].short}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatRelativeTime(rev.timestamp)}</span>
                      </div>

                      <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                        <span className="text-[var(--success-fg)]">+{rev.additions}</span>
                        <span className="text-[var(--danger-fg)]">-{rev.deletions}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
