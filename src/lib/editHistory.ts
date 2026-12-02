import { randomId } from './crypto';
import { computeLineDiff, computeShortHash } from './lineDiff';
import { addRevision, listRevisions } from './sessionStore';
import type { EditRevision, EditRevisionTrigger, Language } from '@/types';

export const DEFAULT_IDLE_RECORD_MS = 3_000;

export interface RevisionSnapshotInput {
  code: string;
  language: Language;
  authorName: string;
  authorColor: string;
}

export function buildRevisionSummary(
  trigger: EditRevisionTrigger,
  additions: number,
  deletions: number,
  customSummary?: string,
): string {
  const cleanCustom = customSummary?.trim().slice(0, 80);
  if (cleanCustom) return cleanCustom;

  switch (trigger) {
    case 'initial':
      return 'Initial buffer';
    case 'checkpoint':
      return 'Manual checkpoint';
    case 'run':
      return `Before run (+${additions} -${deletions})`;
    case 'restore':
      return 'Restored version';
    case 'idle':
    default:
      if (additions > 0 && deletions === 0) {
        return `Added ${additions} ${additions === 1 ? 'line' : 'lines'}`;
      }
      if (deletions > 0 && additions === 0) {
        return `Removed ${deletions} ${deletions === 1 ? 'line' : 'lines'}`;
      }
      return `Edited (+${additions} -${deletions})`;
  }
}

export function createRevisionEntry(params: {
  roomId: string;
  previousCode: string | null;
  snapshot: RevisionSnapshotInput;
  trigger: EditRevisionTrigger;
  customSummary?: string;
  timestamp?: number;
}): EditRevision {
  const ts = params.timestamp ?? Date.now();
  const diff =
    params.previousCode === null
      ? {
          additions: params.snapshot.code ? params.snapshot.code.split('\n').length : 0,
          deletions: 0,
        }
      : computeLineDiff(params.previousCode, params.snapshot.code);

  return {
    id: `${ts}-${randomId(6)}`,
    roomId: params.roomId,
    shortHash: computeShortHash(params.snapshot.language, params.snapshot.code, ts),
    timestamp: ts,
    authorName: params.snapshot.authorName,
    authorColor: params.snapshot.authorColor,
    language: params.snapshot.language,
    code: params.snapshot.code,
    trigger: params.trigger,
    summary: buildRevisionSummary(
      params.trigger,
      diff.additions,
      diff.deletions,
      params.customSummary,
    ),
    additions: diff.additions,
    deletions: diff.deletions,
  };
}

export interface EditHistoryTrackerOptions {
  roomId: string;
  idleMs?: number;
  onChange?: (revisions: EditRevision[]) => void;
}

/**
 * Git-like idle-debounced edit history tracker persisted per room in IndexedDB.
 *
 * Automatically records an immutable revision after `idleMs` (default 3s) of typing
 * inactivity, before code runs, on manual checkpoints, and on restores—skipping
 * recording whenever there are no actual changes compared to the latest revision.
 */
export class EditHistoryTracker {
  readonly roomId: string;
  private readonly idleMs: number;
  private readonly onChange?: (revisions: EditRevision[]) => void;

  private revisions: EditRevision[] = [];
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSnapshot: RevisionSnapshotInput | null = null;
  private destroyed = false;

  constructor(options: EditHistoryTrackerOptions) {
    this.roomId = options.roomId;
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_RECORD_MS;
    this.onChange = options.onChange;
  }

  async load(): Promise<EditRevision[]> {
    this.cancelPending();
    const loaded = await listRevisions(this.roomId);
    if (this.destroyed) return [];
    this.revisions = loaded;
    this.onChange?.(this.revisions);
    return this.revisions;
  }

  getRevisions(): EditRevision[] {
    return this.revisions;
  }

  getLatest(): EditRevision | null {
    return this.revisions[0] ?? null;
  }

  hasUnrecordedChanges(code: string, language: Language): boolean {
    const latest = this.revisions[0] ?? null;
    if (!latest) return code.length > 0;
    if (latest.code === code && latest.language === language) return false;
    if (latest.language !== language) return true;
    return computeLineDiff(latest.code, code).hasChanges;
  }

  scheduleIdleRecord(snapshot: RevisionSnapshotInput): void {
    if (this.destroyed) return;
    // If buffer matches latest recorded revision (e.g. user undid back to HEAD), cancel pending timer
    if (!this.hasUnrecordedChanges(snapshot.code, snapshot.language)) {
      this.cancelPending();
      return;
    }

    this.pendingSnapshot = snapshot;
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      const pending = this.pendingSnapshot;
      this.pendingSnapshot = null;
      if (pending && !this.destroyed) {
        void this.recordNow('idle', pending);
      }
    }, this.idleMs);
  }

  cancelPending(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.pendingSnapshot = null;
  }

  async recordNow(
    trigger: EditRevisionTrigger,
    snapshot: RevisionSnapshotInput,
    customSummary?: string,
  ): Promise<EditRevision | null> {
    if (this.destroyed) return null;
    this.cancelPending();

    const latest = this.revisions[0] ?? null;
    // Skip recording whenever there are no actual changes compared to HEAD
    if (latest && !this.hasUnrecordedChanges(snapshot.code, snapshot.language)) {
      return null;
    }

    const rev = createRevisionEntry({
      roomId: this.roomId,
      previousCode: latest ? latest.code : null,
      snapshot,
      trigger,
      customSummary,
    });

    const updated = await addRevision(rev);
    if (this.destroyed) return null;
    this.revisions = updated;
    this.onChange?.(this.revisions);
    return rev;
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelPending();
  }
}
