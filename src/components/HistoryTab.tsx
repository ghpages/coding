import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  ClipboardPaste,
  EyeOff,
  GitCommitHorizontal,
  GitCompare,
  History,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/hooks/useI18n';
import {
  formatActivityDuration,
  isLargePaste,
  summarizeActivitySignals,
  type ActivitySignalEvent,
} from '@/lib/activitySignals';
import { LANGUAGE_META } from '@/lib/defaults';
import { collapseDiffContext, computeLineDiff } from '@/lib/lineDiff';
import type { EditRevision, EditRevisionTrigger, ParticipantRole } from '@/types';

interface HistoryTabProps {
  revisions: EditRevision[];
  currentCode: string;
  readOnly: boolean;
  role: ParticipantRole;
  activitySignalsEnabled: boolean;
  activityEvents: ActivitySignalEvent[];
  onClearActivityEvents: () => void;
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
  role,
  activitySignalsEnabled,
  activityEvents,
  onClearActivityEvents,
  onSaveCheckpoint,
  onRestoreRevision,
}: HistoryTabProps) {
  const { t } = useI18n();
  const [checkpointNote, setCheckpointNote] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<'vs-current' | 'vs-parent'>('vs-parent');

  // Chronological (oldest -> newest) playback state
  const [playbackOpen, setPlaybackOpen] = useState(false);
  const [playbackIdx, setPlaybackIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 2 | 4>(2);

  const chronologicalRevs = useMemo(() => [...revisions].reverse(), [revisions]);
  const activitySummary = useMemo(
    () => summarizeActivitySignals(activityEvents),
    [activityEvents],
  );
  const showActivityPanel = activitySignalsEnabled || activityEvents.length > 0;

  // Keep playback index in bounds when revisions list updates
  useEffect(() => {
    if (chronologicalRevs.length === 0) {
      setPlaybackOpen(false);
      setIsPlaying(false);
      setPlaybackIdx(0);
    } else if (playbackIdx >= chronologicalRevs.length) {
      setPlaybackIdx(chronologicalRevs.length - 1);
    }
  }, [chronologicalRevs.length, playbackIdx]);

  // Auto-advance playback timer
  useEffect(() => {
    if (!playbackOpen || !isPlaying || chronologicalRevs.length < 2) return;
    const intervalMs = Math.round(1400 / playbackSpeed);
    const timer = window.setInterval(() => {
      setPlaybackIdx((prev) => {
        if (prev >= chronologicalRevs.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [chronologicalRevs.length, isPlaying, playbackOpen, playbackSpeed]);

  const latestRevision = revisions[0] ?? null;
  const hasWorkingChanges = latestRevision
    ? latestRevision.code !== currentCode
    : currentCode.length > 0;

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

  const playbackFrame = useMemo(() => {
    if (!playbackOpen || chronologicalRevs.length === 0) return null;
    const clampedIdx = Math.min(playbackIdx, chronologicalRevs.length - 1);
    const rev = chronologicalRevs[clampedIdx];
    const prev = clampedIdx > 0 ? chronologicalRevs[clampedIdx - 1] : null;
    const diff = computeLineDiff(prev ? prev.code : '', rev.code);
    return {
      idx: clampedIdx,
      total: chronologicalRevs.length,
      rev,
      diff,
      items: collapseDiffContext(diff.lines, 2),
    };
  }, [chronologicalRevs, playbackIdx, playbackOpen]);

  const handleCreateCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    await onSaveCheckpoint(checkpointNote.trim() || undefined);
    setCheckpointNote('');
  };

  const handleTogglePlayback = () => {
    if (playbackOpen) {
      setIsPlaying(false);
      setPlaybackOpen(false);
    } else {
      setSelectedId(null);
      setPlaybackIdx(0);
      setPlaybackOpen(true);
      setIsPlaying(true);
    }
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      {/* Checkpoint composer bar + Playback toggle */}
      <form
        onSubmit={(e) => void handleCreateCheckpoint(e)}
        className="flex shrink-0 items-center gap-1.5 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-2"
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
          <span className="hidden sm:inline">Checkpoint</span>
        </Button>
        {chronologicalRevs.length >= 2 && (
          <Button
            type="button"
            variant={playbackOpen ? 'accent' : 'default'}
            size="sm"
            data-testid="history-playback-toggle"
            onClick={handleTogglePlayback}
            title={playbackOpen ? t('history.closePlayback') : t('history.playback')}
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            <span>{t('history.playback')}</span>
          </Button>
        )}
      </form>

      {/* Interactive Revision Playback Drawer */}
      {playbackOpen && playbackFrame && (
        <div
          data-testid="history-playback-panel"
          className="flex max-h-[54%] shrink-0 flex-col border-b border-[var(--border-default)] bg-[var(--bg-canvas-default)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)] px-3 py-1.5 text-[11.5px]">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-[22px] w-[22px]"
                disabled={playbackFrame.idx <= 0}
                onClick={() => {
                  setIsPlaying(false);
                  setPlaybackIdx((i) => Math.max(0, i - 1));
                }}
                aria-label="Previous revision"
              >
                <SkipBack className="h-3 w-3" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="accent"
                size="icon"
                className="h-[22px] w-[22px]"
                onClick={() => {
                  if (!isPlaying && playbackFrame.idx >= playbackFrame.total - 1) {
                    setPlaybackIdx(0);
                    setIsPlaying(true);
                  } else {
                    setIsPlaying((p) => !p);
                  }
                }}
                aria-label={isPlaying ? 'Pause playback' : 'Play revisions'}
              >
                {isPlaying ? (
                  <Pause className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Play className="h-3 w-3" aria-hidden="true" />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-[22px] w-[22px]"
                disabled={playbackFrame.idx >= playbackFrame.total - 1}
                onClick={() => {
                  setIsPlaying(false);
                  setPlaybackIdx((i) => Math.min(playbackFrame.total - 1, i + 1));
                }}
                aria-label="Next revision"
              >
                <SkipForward className="h-3 w-3" aria-hidden="true" />
              </Button>
              <button
                type="button"
                onClick={() =>
                  setPlaybackSpeed((s) => (s === 1 ? 2 : s === 2 ? 4 : 1))
                }
                className="ml-1 rounded-[4px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--fg-muted)] hover:text-[var(--fg-default)] cursor-pointer tabular-nums"
                title="Playback speed"
              >
                {playbackSpeed}x
              </button>
              <span className="ml-1.5 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                {playbackFrame.idx + 1}/{playbackFrame.total}
              </span>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 truncate text-[11px] text-[var(--fg-default)]">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: playbackFrame.rev.authorColor }}
                  aria-hidden="true"
                />
                <span className="truncate">{playbackFrame.rev.summary}</span>
              </span>
              <span className="font-mono text-[10.5px] text-[var(--success-fg)] tabular-nums">
                +{playbackFrame.diff.additions}
              </span>
              <span className="font-mono text-[10.5px] text-[var(--danger-fg)] tabular-nums">
                -{playbackFrame.diff.deletions}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-[22px] w-[22px]"
                onClick={() => {
                  setIsPlaying(false);
                  setPlaybackOpen(false);
                }}
                aria-label={t('history.closePlayback')}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="border-b border-[var(--border-muted)] bg-[var(--bg-canvas-subtle)]/50 px-3 py-1">
            <input
              type="range"
              aria-label="Revision playback timeline"
              min={0}
              max={Math.max(0, playbackFrame.total - 1)}
              value={playbackFrame.idx}
              onChange={(e) => {
                setIsPlaying(false);
                setPlaybackIdx(Number(e.target.value));
              }}
              className="h-1.5 w-full cursor-pointer accent-[var(--accent-emphasis)]"
            />
          </div>

          <div className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-[1.5]">
            {playbackFrame.items.map((item, idx) => {
              if (item.type === 'hunk') {
                return (
                  <div
                    key={`pb-hunk-${idx}`}
                    className="bg-[var(--accent-subtle)] px-3 py-0.5 text-[11px] text-[var(--fg-muted)] tabular-nums select-none"
                  >
                    @@ … {item.hiddenCount} unchanged … @@
                  </div>
                );
              }
              const rowBg =
                item.type === 'add'
                  ? 'bg-[var(--success-subtle)] text-[var(--fg-default)]'
                  : item.type === 'del'
                    ? 'bg-[var(--danger-subtle)] text-[var(--fg-default)]'
                    : 'text-[var(--fg-muted)]';
              const sign = item.type === 'add' ? '+' : item.type === 'del' ? '-' : ' ';
              return (
                <div key={`pb-line-${idx}`} className={`flex items-stretch ${rowBg}`}>
                  <span className="w-[30px] shrink-0 select-none border-r border-[var(--border-muted)] px-1 text-right text-[10.5px] text-[var(--fg-subtle)] tabular-nums">
                    {item.newLine ?? item.oldLine ?? ''}
                  </span>
                  <span className="w-[16px] shrink-0 select-none text-center font-semibold">
                    {sign}
                  </span>
                  <pre className="m-0 flex-1 whitespace-pre-wrap break-all pr-2 font-mono text-[12px] leading-[1.5]">
                    {item.text || ' '}
                  </pre>
                </div>
              );
            })}
          </div>
        </div>
      )}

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

      {/* Main scrollable body: Activity Signals card + Commit timeline */}
      <div className="flex-1 min-h-0 overflow-auto p-3 space-y-3">
        {showActivityPanel && (
          <section
            data-testid="activity-signals-panel"
            aria-label={t('activity.title')}
            className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)]/70 p-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Activity
                  className={`h-3.5 w-3.5 shrink-0 ${
                    activitySignalsEnabled ? 'text-[var(--accent-fg)]' : 'text-[var(--fg-muted)]'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-[12px] font-semibold text-[var(--fg-default)] truncate">
                  {t('activity.title')}
                </span>
                {activitySignalsEnabled && (
                  <Badge variant="accent" className="text-[10px]">
                    Live
                  </Badge>
                )}
              </div>
              {role === 'host' && activityEvents.length > 0 && (
                <button
                  type="button"
                  onClick={onClearActivityEvents}
                  className="inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--control-bg-hover)] hover:text-[var(--fg-default)] cursor-pointer transition-colors"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>{t('activity.clear')}</span>
                </button>
              )}
            </div>

            {/* Stacked Provenance Bar (Typed vs Pasted vs AI Tab) */}
            {activitySummary.totalChars > 0 && (
              <div className="space-y-1">
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-canvas-inset)]">
                  {activitySummary.typedPct > 0 && (
                    <div
                      style={{ width: `${activitySummary.typedPct}%` }}
                      className="bg-[var(--success-emphasis)] transition-all"
                      title={`${t('activity.typed')}: ${activitySummary.typedPct}%`}
                    />
                  )}
                  {activitySummary.pastedPct > 0 && (
                    <div
                      style={{ width: `${activitySummary.pastedPct}%` }}
                      className="bg-[var(--attention-emphasis)] transition-all"
                      title={`${t('activity.pasted')}: ${activitySummary.pastedPct}%`}
                    />
                  )}
                  {activitySummary.aiPct > 0 && (
                    <div
                      style={{ width: `${activitySummary.aiPct}%` }}
                      className="bg-[var(--accent-emphasis)] transition-all"
                      title={`${t('activity.aiApplied')}: ${activitySummary.aiPct}%`}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-[var(--fg-muted)] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[var(--success-emphasis)]" />
                    {t('activity.typed')} {activitySummary.typedPct}%
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[var(--attention-emphasis)]" />
                    {t('activity.pasted')} {activitySummary.pastedPct}%
                  </span>
                  {activitySummary.aiChars > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[var(--accent-emphasis)]" />
                      {t('activity.aiApplied')} {activitySummary.aiPct}%
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Factual Signal Metric Badges */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <Badge
                variant={activitySummary.largePasteCount > 0 ? 'attention' : 'default'}
                className="font-mono text-[10.5px] tabular-nums"
              >
                {t('activity.largePastes')}: {activitySummary.largePasteCount}
              </Badge>
              <Badge variant="default" className="font-mono text-[10.5px] tabular-nums">
                {t('activity.tabSwitches')}: {activitySummary.blurCount}
                {activitySummary.totalBlurMs > 0
                  ? ` (${formatActivityDuration(activitySummary.totalBlurMs)})`
                  : ''}
              </Badge>
              {activitySummary.blurThenPasteCount > 0 && (
                <Badge variant="attention" className="font-mono text-[10.5px] tabular-nums">
                  {t('activity.blurThenPaste')}: {activitySummary.blurThenPasteCount}
                </Badge>
              )}
              {activitySummary.aiApplyCount > 0 && (
                <Badge variant="accent" className="font-mono text-[10.5px] tabular-nums">
                  {t('activity.aiApplied')}: {activitySummary.aiApplyCount}
                </Badge>
              )}
            </div>

            {/* Chronological Notable Events Feed */}
            {activitySummary.notableEvents.length === 0 ? (
              <p className="m-0 text-[11.5px] text-[var(--fg-muted)]">{t('activity.empty')}</p>
            ) : (
              <div
                data-testid="activity-events-list"
                className="max-h-[170px] divide-y divide-[var(--border-muted)] overflow-auto rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)]"
              >
                {activitySummary.notableEvents.slice(0, 40).map((ev) => {
                  const bigPaste =
                    ev.kind === 'paste' && isLargePaste(ev.chars ?? 0, ev.lines ?? 1);
                  return (
                    <div key={ev.id} className="px-2.5 py-1.5 text-[11.5px] space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          {ev.kind === 'paste' && (
                            <ClipboardPaste
                              className={`h-3 w-3 shrink-0 ${
                                bigPaste ? 'text-[var(--attention-fg)]' : 'text-[var(--fg-muted)]'
                              }`}
                              aria-hidden="true"
                            />
                          )}
                          {ev.kind === 'blur' && (
                            <EyeOff
                              className="h-3 w-3 shrink-0 text-[var(--fg-muted)]"
                              aria-hidden="true"
                            />
                          )}
                          {ev.kind === 'ai-apply' && (
                            <Sparkles
                              className="h-3 w-3 shrink-0 text-[var(--accent-fg)]"
                              aria-hidden="true"
                            />
                          )}
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: ev.actorColor }}
                            aria-hidden="true"
                          />
                          <span className="font-medium text-[var(--fg-default)]">
                            {ev.actorName}
                          </span>
                          {ev.kind === 'paste' && (
                            <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                              +{ev.lines ?? 1}L ({ev.chars ?? 0} chars)
                            </span>
                          )}
                          {ev.kind === 'paste' && ev.afterBlurDurationMs && (
                            <Badge variant="attention" className="font-mono text-[10px] tabular-nums">
                              after {formatActivityDuration(ev.afterBlurDurationMs)} away
                            </Badge>
                          )}
                          {ev.kind === 'blur' && (
                            <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                              away {formatActivityDuration(ev.durationMs ?? 0)}
                            </span>
                          )}
                          {ev.kind === 'ai-apply' && (
                            <span className="font-mono text-[11px] text-[var(--accent-fg)] tabular-nums">
                              AI +{ev.lines ?? 1}L ({ev.chars ?? 0} chars)
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 font-mono text-[10.5px] text-[var(--fg-subtle)] tabular-nums">
                          {formatRelativeTime(ev.timestamp)}
                        </span>
                      </div>
                      {ev.preview && (
                        <div className="truncate font-mono text-[10.5px] text-[var(--fg-subtle)] pl-4">
                          {ev.preview}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {revisions.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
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
                          onClick={() => {
                            setPlaybackOpen(false);
                            setIsPlaying(false);
                            setSelectedId(isSelected ? null : rev.id);
                          }}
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
