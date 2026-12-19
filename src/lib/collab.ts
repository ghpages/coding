import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { IndexeddbPersistence } from 'y-indexeddb';
import {
  MAX_ACTIVITY_EVENTS,
  sanitizeActivityEvent,
  type ActivitySignalEvent,
} from './activitySignals';
import {
  sanitizeAuthorEntry,
  type AuthorDirectoryEntry,
} from './authorAttribution';
import {
  MAX_COMMENT_THREADS,
  sanitizeCommentThread,
  sortCommentThreads,
  type CommentThread,
} from './comments';
import {
  decryptBytes,
  deriveOpaqueTopic,
  encryptBytes,
  extractPacketIvKey,
  randomId,
  sha256Bytes,
} from './crypto';
import { DEFAULT_LANGUAGE, isSupportedLanguage, sanitizeDisplayName, sanitizeHexColor } from './defaults';
import {
  MAX_DRAWING_STROKES,
  encodeCompactDrawingDraft,
  sanitizeDrawingStroke,
} from './drawing';
import { clearMqttRetainedTopic } from './mqttTransport';
import { createRelayTransport, type RelayTransport } from './relayTransport';
import { TIMED_MODE_TTL_MS } from './timedMode';
import type {
  ActiveSyncTransport,
  ConsoleEntry,
  ConsoleLevel,
  DrawingStroke,
  Language,
  PeerUser,
  RoomBootstrapPreview,
  SharedOutputMeta,
  SharedOutputSnapshot,
  SyncState,
  SyncTransportMode,
} from '../types';

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;
export const MSG_QUERY_AWARENESS = 2;
export const MSG_CONTROL = 3;
export const MSG_PREVIEW = 4;

export const MAX_BOOTSTRAP_PREVIEW_CHARS = 4_000;
export const MAX_BOOTSTRAP_PREVIEW_BYTES = 6_000;
const bootstrapTextEncoder = new TextEncoder();
const bootstrapTextDecoder = new TextDecoder();

const REMOTE_ORIGIN = 'collab-remote';
const DRAWING_TX_ORIGIN = 'collab-drawing';
const COMMENT_TX_ORIGIN = 'collab-comment';
const LANG_TX_ORIGIN = 'collab-lang';
export const MARKDOWN_SYNC_ORIGIN = 'markdown-wysiwyg-sync';
const DRAWING_RETRY_DELAY_MS = 350;
const AWARENESS_HEARTBEAT_MS = 20_000;
const PEER_STALE_TIMEOUT_MS = 45_000;
const MAX_SHARED_OUTPUT_ENTRIES = 500;
const MAX_ENTRY_TEXT_CHARS = 16_384;
const MAX_SEEN_IVS = 2_048;
const QUERY_AWARENESS_COOLDOWN_MS = 1_000;

const VALID_CONSOLE_LEVELS: ReadonlySet<string> = new Set([
  'log',
  'info',
  'warn',
  'error',
  'result',
  'system',
]);

export const EMPTY_OUTPUT_META: SharedOutputMeta = {
  runToken: null,
  runnerName: null,
  runnerColor: null,
  language: null,
  status: 'idle',
  durationMs: null,
};

export function truncateEntryText(text: string): string {
  if (text.length <= MAX_ENTRY_TEXT_CHARS) return text;
  return `${text.slice(0, MAX_ENTRY_TEXT_CHARS)}\n… [truncated ${text.length - MAX_ENTRY_TEXT_CHARS} chars]`;
}

/**
 * Returns true only when a Yjs Markdown XmlFragment actually contains visible
 * content (non-whitespace text, image, or horizontal rule) — ignoring empty
 * `<paragraph></paragraph>` placeholders that ProseMirror/y-prosemirror inserts
 * on mount before remote SyncStep2 arrives.
 */
export function hasNonEmptyMarkdownFragment(fragment: Y.XmlFragment): boolean {
  const count = fragment.length;
  if (count === 0) return false;
  const limit = Math.min(count, 32);
  for (let i = 0; i < limit; i += 1) {
    const child = fragment.get(i);
    if (!child) continue;
    const xml = child.toString();
    if (/<(?:image|horizontalRule)\b/i.test(xml)) return true;
    if (xml.replace(/<[^>]*>/g, '').trim().length > 0) return true;
  }
  return false;
}

function sanitizeConsoleEntry(raw: unknown, idx: number): ConsoleEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Partial<ConsoleEntry>;
  if (typeof e.text !== 'string') return null;
  const level: ConsoleLevel =
    typeof e.level === 'string' && VALID_CONSOLE_LEVELS.has(e.level)
      ? (e.level as ConsoleLevel)
      : 'log';
  return {
    id: typeof e.id === 'string' && e.id.length > 0 ? e.id.slice(0, 64) : `entry-${idx}`,
    level,
    text: truncateEntryText(e.text),
    timestamp: typeof e.timestamp === 'number' ? e.timestamp : 0,
  };
}

/**
 * Sanitizes incoming awareness update payloads so untrusted remote peers cannot
 * inject arbitrary CSS/HTML via `user.color` or `user.colorLight` inside
 * `y-codemirror.next` cursor widgets.
 */
export function sanitizeAwarenessUpdate(update: Uint8Array): {
  sanitized: Uint8Array;
  clientIds: number[];
} | null {
  try {
    const dec = decoding.createDecoder(update);
    const enc = encoding.createEncoder();
    const len = decoding.readVarUint(dec);
    if (len > 256) return null;
    encoding.writeVarUint(enc, len);
    const clientIds: number[] = [];

    for (let i = 0; i < len; i++) {
      const clientId = decoding.readVarUint(dec);
      const clock = decoding.readVarUint(dec);
      const rawJson = decoding.readVarString(dec);
      clientIds.push(clientId);

      let sanitizedJson = 'null';
      if (rawJson !== 'null') {
        const parsed = JSON.parse(rawJson) as Record<string, unknown> | null;
        if (parsed && typeof parsed === 'object') {
          const cleanState: Record<string, unknown> = {};
          if (parsed.user && typeof parsed.user === 'object') {
            const u = parsed.user as Record<string, unknown>;
            const color = sanitizeHexColor(u.color);
            cleanState.user = {
              name: sanitizeDisplayName(u.name),
              color,
              colorLight: `${color}33`,
            };
          }
          if (parsed.cursor && typeof parsed.cursor === 'object') {
            cleanState.cursor = parsed.cursor;
          }
          if (parsed.mdSourceCursor && typeof parsed.mdSourceCursor === 'object') {
            cleanState.mdSourceCursor = parsed.mdSourceCursor;
          }
          if (parsed.hostRole && typeof parsed.hostRole === 'object') {
            const hr = parsed.hostRole as Record<string, unknown>;
            const fp =
              typeof hr.fp === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(hr.fp)
                ? hr.fp
                : undefined;
            cleanState.hostRole = {
              isHost: hr.isHost === true,
              ...(fp ? { fp } : {}),
            };
          }
          if (parsed.drawingCursor && typeof parsed.drawingCursor === 'object') {
            const dc = parsed.drawingCursor as Record<string, unknown>;
            if (
              typeof dc.x === 'number' &&
              Number.isFinite(dc.x) &&
              typeof dc.y === 'number' &&
              Number.isFinite(dc.y)
            ) {
              cleanState.drawingCursor = {
                x: Math.round(dc.x * 10) / 10,
                y: Math.round(dc.y * 10) / 10,
                color: sanitizeHexColor(dc.color),
                active: Boolean(dc.active),
              };
            }
          }
          if (parsed.drawingDraft && typeof parsed.drawingDraft === 'object') {
            const cleanDraft = sanitizeDrawingStroke(parsed.drawingDraft, 0);
            if (cleanDraft) {
              cleanState.drawingDraft = encodeCompactDrawingDraft(cleanDraft);
            }
          }
          sanitizedJson = JSON.stringify(cleanState);
        }
      }

      encoding.writeVarUint(enc, clientId);
      encoding.writeVarUint(enc, clock);
      encoding.writeVarString(enc, sanitizedJson);
    }

    return {
      sanitized: encoding.toUint8Array(enc),
      clientIds,
    };
  } catch {
    return null;
  }
}

export function encodeSyncStep1Message(doc: Y.Doc): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

export function encodeDocUpdateMessage(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

export function encodeAwarenessMessage(
  awareness: awarenessProtocol.Awareness,
  clients: number[],
): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(
    encoder,
    awarenessProtocol.encodeAwarenessUpdate(awareness, clients),
  );
  return encoding.toUint8Array(encoder);
}

export function encodeQueryAwarenessMessage(): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_QUERY_AWARENESS);
  return encoding.toUint8Array(encoder);
}

export function encodeControlWireMessage(payload: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_CONTROL);
  encoding.writeVarUint8Array(encoder, payload);
  return encoding.toUint8Array(encoder);
}

/**
 * Builds a bounded, newline-aligned initial content preview for progressive room joins.
 * Caps both character count and UTF-8 byte length so the E2EE frame stays small and fast.
 */
export function buildBootstrapPreview(
  code: string,
  lang: Language,
  filename?: string | null,
  maxChars = MAX_BOOTSTRAP_PREVIEW_CHARS,
  maxBytes = MAX_BOOTSTRAP_PREVIEW_BYTES,
): RoomBootstrapPreview | null {
  if (!code || code.trim().length === 0) return null;
  let truncated = false;
  let slice = code;

  if (slice.length > maxChars) {
    truncated = true;
    slice = slice.slice(0, maxChars);
  }

  // Enforce UTF-8 byte ceiling (important for CJK/emoji-heavy documents)
  if (bootstrapTextEncoder.encode(slice).byteLength > maxBytes) {
    truncated = true;
    let lo = 0;
    let hi = slice.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (bootstrapTextEncoder.encode(slice.slice(0, mid)).byteLength <= maxBytes) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    slice = slice.slice(0, lo);
  }

  if (truncated) {
    // Prefer cutting cleanly at a newline boundary so headings/blocks aren't sliced mid-line
    const lastNewline = slice.lastIndexOf('\n');
    if (lastNewline >= Math.floor(slice.length * 0.55)) {
      slice = slice.slice(0, lastNewline);
    }
  }

  if (slice.trim().length === 0) return null;
  return {
    lang,
    code: slice,
    truncated,
    ...(filename ? { filename: filename.slice(0, 128) } : {}),
  };
}

export function sanitizeBootstrapPreview(raw: unknown): RoomBootstrapPreview | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<RoomBootstrapPreview>;
  if (!isSupportedLanguage(p.lang) || typeof p.code !== 'string') return null;
  if (p.code.length === 0 || p.code.length > MAX_BOOTSTRAP_PREVIEW_CHARS * 2) return null;
  return {
    lang: p.lang,
    code: p.code,
    truncated: Boolean(p.truncated),
    ...(typeof p.filename === 'string' && p.filename.trim()
      ? { filename: p.filename.trim().slice(0, 128) }
      : {}),
  };
}

export function encodeBootstrapPreviewMessage(preview: RoomBootstrapPreview): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_PREVIEW);
  encoding.writeVarUint8Array(encoder, bootstrapTextEncoder.encode(JSON.stringify(preview)));
  return encoding.toUint8Array(encoder);
}

export interface IncomingMessageResult {
  reply?: Uint8Array;
  replies?: Uint8Array[];
  awarenessClientIds?: number[];
  wasQueryAwareness?: boolean;
  wasSyncStep1?: boolean;
  controlPayload?: Uint8Array;
  previewPayload?: RoomBootstrapPreview;
}

export function processCollabMessage(
  data: Uint8Array,
  doc: Y.Doc,
  awareness: awarenessProtocol.Awareness,
  origin: unknown = REMOTE_ORIGIN,
): IncomingMessageResult {
  if (data.byteLength === 0) return {};
  try {
    const decoder = decoding.createDecoder(data);
    const messageType = decoding.readVarUint(decoder);

    switch (messageType) {
      case MSG_SYNC: {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        const syncMsgType = syncProtocol.readSyncMessage(decoder, encoder, doc, origin);
        if (encoding.length(encoder) > 1) {
          const reply = encoding.toUint8Array(encoder);
          return {
            reply,
            replies: [reply],
            wasSyncStep1: syncMsgType === syncProtocol.messageYjsSyncStep1,
          };
        }
        return {};
      }

      case MSG_AWARENESS: {
        const update = decoding.readVarUint8Array(decoder);
        const clean = sanitizeAwarenessUpdate(update);
        if (!clean) return {};
        awarenessProtocol.applyAwarenessUpdate(awareness, clean.sanitized, origin);
        return { awarenessClientIds: clean.clientIds };
      }

      case MSG_QUERY_AWARENESS: {
        const awarenessReply = encodeAwarenessMessage(awareness, [doc.clientID]);
        const syncReply = encodeSyncStep1Message(doc);
        return {
          reply: awarenessReply,
          replies: [awarenessReply, syncReply],
          wasQueryAwareness: true,
        };
      }

      case MSG_CONTROL: {
        const controlPayload = decoding.readVarUint8Array(decoder);
        if (controlPayload.byteLength === 0 || controlPayload.byteLength > 16_384) return {};
        return { controlPayload };
      }

      case MSG_PREVIEW: {
        const bytes = decoding.readVarUint8Array(decoder);
        if (bytes.byteLength === 0 || bytes.byteLength > 12_288) return {};
        const parsed = JSON.parse(bootstrapTextDecoder.decode(bytes)) as unknown;
        const previewPayload = sanitizeBootstrapPreview(parsed);
        return previewPayload ? { previewPayload } : {};
      }

      default:
        return {};
    }
  } catch {
    return {};
  }
}

/**
 * Derives a key-scoped IndexedDB database name (`coding-pages:<roomId>:<16-hex>`)
 * so opening a room link with a different key can NEVER load or exfiltrate cached
 * plaintext belonging to another key for the same `roomId`.
 */
export async function deriveKeyScopedIdbName(
  roomId: string,
  roomKeyB64: string,
): Promise<string> {
  const digest = await sha256Bytes(`coding-pages:idb:v1|${roomId}|${roomKeyB64}`);
  const hex = Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
  return `coding-pages:${roomId}:${hex}`;
}

export async function deleteKeyScopedIdb(
  roomId: string,
  roomKeyB64?: string | null,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    indexedDB.deleteDatabase(`coding-pages:${roomId}`);
  } catch {
    // ignore
  }
  if (roomKeyB64) {
    try {
      const scoped = await deriveKeyScopedIdbName(roomId, roomKeyB64);
      indexedDB.deleteDatabase(scoped);
    } catch {
      // ignore
    }
  }
}

export interface CollabSessionOptions {
  roomId: string;
  userName: string;
  userColor: string;
  isHost?: boolean;
  hostFingerprint?: string | null;
  pinnedHostFingerprint?: string | null;
  roomKey?: CryptoKey | null;
  roomKeyB64?: string | null;
  requireEncryption?: boolean;
  enableNetwork?: boolean;
  syncMode?: SyncTransportMode;
  onSyncStateChange?: (state: SyncState) => void;
  onActiveTransportChange?: (active: ActiveSyncTransport) => void;
  onPeersChange?: (peers: PeerUser[]) => void;
  onHostOnlineChange?: (online: boolean) => void;
  onLanguageChange?: (lang: Language, isRemote: boolean) => void;
  onLinkedGistChange?: (gist: { url: string; filename?: string; owner?: string } | null) => void;
  onLinkAccessModeChange?: (mode: 'e2ee-link' | 'e2ee-view', isRemote: boolean) => void;
  onTimedModeChange?: (enabled: boolean, ttlMs: number, isRemote: boolean) => void;
  onActivitySignalsModeChange?: (enabled: boolean, isRemote: boolean) => void;
  onActivityEventsChange?: (events: ActivitySignalEvent[]) => void;
  onOutputChange?: (snapshot: SharedOutputSnapshot) => void;
  onDrawingsChange?: (strokes: DrawingStroke[]) => void;
  /** Called when an in-band E2EE room control envelope (`MSG_CONTROL`) arrives over the room P2P channel. */
  onControlMessage?: (payload: Uint8Array) => void;
  /** Called when a fast E2EE initial content preview (`MSG_PREVIEW`) arrives before full SyncStep2. */
  onBootstrapPreview?: (preview: RoomBootstrapPreview) => void;
}

export class CollabSession {
  readonly roomId: string;
  readonly doc: Y.Doc;
  readonly yText: Y.Text;
  readonly yMarkdown: Y.XmlFragment;
  readonly yMeta: Y.Map<string>;
  readonly yOutput: Y.Array<ConsoleEntry>;
  readonly yOutputMeta: Y.Map<unknown>;
  readonly yDrawings: Y.Array<DrawingStroke>;
  readonly yActivity: Y.Array<ActivitySignalEvent>;
  readonly yComments: Y.Map<CommentThread>;
  readonly yAuthors: Y.Map<AuthorDirectoryEntry>;
  readonly awareness: awarenessProtocol.Awareness;
  readonly undoManager: Y.UndoManager;
  indexeddbReady: Promise<void>;

  private localUserName: string;
  private localUserColor: string;
  private authorDirectoryRegistered = false;
  private itemArrivalSeq = 0;
  private readonly itemArrivalOrder = new Map<string, number>();

  private roomKey: CryptoKey | null;
  private roomKeyB64: string | null;
  private readonly requireEncryption: boolean;
  private readonly networkEnabled: boolean;
  private syncMode: SyncTransportMode;
  private indexeddb: IndexeddbPersistence | null = null;
  private idbName: string | null = null;
  private idbAttachSeq = 0;
  private channel: BroadcastChannel | null = null;
  private relay: RelayTransport | null = null;
  private relayTopic: string | null = null;
  private relayMode: SyncTransportMode | null = null;
  private relayConnected = false;
  private preferImmediateFallback = false;
  private directTransport: RelayTransport | null = null;
  private peerLastSeen = new Map<number, number>();
  private seenIvs = new Set<string>();
  private lastQueryReplyAt = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private retrySyncTimer: ReturnType<typeof setTimeout> | null = null;
  private retryUpdateTimers = new Set<ReturnType<typeof setTimeout>>();
  private readOnly = false;
  private isHost: boolean;
  private hostFingerprint: string | null;
  private pinnedHostFingerprint: string | null;
  private lastHostOnline = false;
  private localMarkdownSourceDirty = false;
  private unsubscribers: Array<() => void> = [];
  private destroyed = false;

  private readonly onSyncStateChange?: (state: SyncState) => void;
  private readonly onActiveTransportChange?: (active: ActiveSyncTransport) => void;
  private readonly onPeersChange?: (peers: PeerUser[]) => void;
  private readonly onHostOnlineChange?: (online: boolean) => void;
  private readonly onLanguageChange?: (lang: Language, isRemote: boolean) => void;
  private readonly onLinkedGistChange?: (
    gist: { url: string; filename?: string; owner?: string } | null,
  ) => void;
  private readonly onLinkAccessModeChange?: (
    mode: 'e2ee-link' | 'e2ee-view',
    isRemote: boolean,
  ) => void;
  private readonly onTimedModeChange?: (enabled: boolean, ttlMs: number, isRemote: boolean) => void;
  private readonly onActivitySignalsModeChange?: (enabled: boolean, isRemote: boolean) => void;
  private readonly onActivityEventsChange?: (events: ActivitySignalEvent[]) => void;
  private readonly onOutputChange?: (snapshot: SharedOutputSnapshot) => void;
  private readonly onDrawingsChange?: (strokes: DrawingStroke[]) => void;
  private onControlMessage?: (payload: Uint8Array) => void;
  private readonly onBootstrapPreview?: (preview: RoomBootstrapPreview) => void;

  constructor(options: CollabSessionOptions) {
    this.roomId = options.roomId;
    this.isHost = options.isHost === true;
    this.hostFingerprint = options.hostFingerprint ?? null;
    this.pinnedHostFingerprint = options.pinnedHostFingerprint ?? null;
    this.roomKey = options.roomKey ?? null;
    this.roomKeyB64 = options.roomKeyB64 ?? null;
    this.requireEncryption = options.requireEncryption ?? true;
    this.networkEnabled = options.enableNetwork !== false;
    this.syncMode = options.syncMode ?? 'p2p';
    this.onSyncStateChange = options.onSyncStateChange;
    this.onActiveTransportChange = options.onActiveTransportChange;
    this.onPeersChange = options.onPeersChange;
    this.onHostOnlineChange = options.onHostOnlineChange;
    this.onLanguageChange = options.onLanguageChange;
    this.onLinkedGistChange = options.onLinkedGistChange;
    this.onLinkAccessModeChange = options.onLinkAccessModeChange;
    this.onTimedModeChange = options.onTimedModeChange;
    this.onActivitySignalsModeChange = options.onActivitySignalsModeChange;
    this.onActivityEventsChange = options.onActivityEventsChange;
    this.onOutputChange = options.onOutputChange;
    this.onDrawingsChange = options.onDrawingsChange;
    this.onControlMessage = options.onControlMessage;
    this.onBootstrapPreview = options.onBootstrapPreview;

    this.doc = new Y.Doc();
    this.yText = this.doc.getText('codemirror');
    this.yMarkdown = this.doc.getXmlFragment('markdown');
    this.yMeta = this.doc.getMap<string>('meta');
    this.yOutput = this.doc.getArray<ConsoleEntry>('output');
    this.yOutputMeta = this.doc.getMap<unknown>('outputMeta');
    this.yDrawings = this.doc.getArray<DrawingStroke>('drawings');
    this.yActivity = this.doc.getArray<ActivitySignalEvent>('activity');
    this.yComments = this.doc.getMap<CommentThread>('comments');
    this.yAuthors = this.doc.getMap<AuthorDirectoryEntry>('authors');
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    // Unified UndoManager spans BOTH raw code/Markdown source (yText) and WYSIWYG Markdown
    // (yMarkdown) so Undo/Redo works seamlessly across Doc <-> Source switches.
    this.undoManager = new Y.UndoManager([this.yText, this.yMarkdown], {
      captureTransaction: (tr) => tr.meta.get('addToHistory') !== false,
    });

    const cleanName = sanitizeDisplayName(options.userName);
    const cleanColor = sanitizeHexColor(options.userColor);
    this.localUserName = cleanName;
    this.localUserColor = cleanColor;
    this.awareness.setLocalStateField('user', {
      name: cleanName,
      color: cleanColor,
      colorLight: `${cleanColor}33`,
    });
    this.awareness.setLocalStateField('hostRole', {
      isHost: this.isHost,
      ...(this.hostFingerprint ? { fp: this.hostFingerprint } : {}),
    });

    // Track exact live arrival order of inserted CRDT items for Last-Editor attribution
    // and lazily register local author metadata in `yAuthors` when local edits happen.
    this.doc.on('afterTransaction', (tr: Y.Transaction) => {
      if (this.destroyed) return;
      const before = tr.beforeState;
      const after = tr.afterState;
      let touchedContent = false;
      after.forEach((afterClock, client) => {
        const beforeClock = before.get(client) ?? 0;
        if (afterClock > beforeClock) {
          touchedContent = true;
          this.itemArrivalSeq += 1;
          const seq = this.itemArrivalSeq;
          for (let c = beforeClock; c < afterClock; c++) {
            this.itemArrivalOrder.set(`${client}:${c}`, seq);
          }
          if (this.itemArrivalOrder.size > 20_000) {
            const excess = this.itemArrivalOrder.size - 16_000;
            let removed = 0;
            for (const k of this.itemArrivalOrder.keys()) {
              this.itemArrivalOrder.delete(k);
              removed += 1;
              if (removed >= excess) break;
            }
          }
        }
      });
      const changedParents = tr.changedParentTypes as unknown as Map<unknown, unknown>;
      if (
        touchedContent &&
        tr.local &&
        !this.readOnly &&
        !this.authorDirectoryRegistered &&
        (changedParents.has(this.yText) || changedParents.has(this.yMarkdown))
      ) {
        this.registerLocalAuthorIdentity();
      }
    });

    // 1. Key-scoped local IndexedDB persistence (never mounted until room key is known)
    if (typeof indexedDB !== 'undefined' && (!this.requireEncryption || this.roomKeyB64)) {
      this.indexeddbReady = this.attachIndexeddb(this.roomKeyB64);
    } else {
      this.indexeddbReady = Promise.resolve();
    }

    // Observe language & linked Gist metadata synced across peers
    const handleMetaChange = (event: Y.YMapEvent<string>) => {
      if (event.keysChanged.has('language')) {
        const lang = this.yMeta.get('language');
        if (isSupportedLanguage(lang)) {
          const isRemote = event.transaction.origin === REMOTE_ORIGIN;
          this.onLanguageChange?.(lang, isRemote);
        }
      }
      if (
        event.keysChanged.has('gistUrl') ||
        event.keysChanged.has('gistFilename') ||
        event.keysChanged.has('gistOwner')
      ) {
        this.onLinkedGistChange?.(this.getLinkedGist());
      }
      if (event.keysChanged.has('linkAccessMode')) {
        const mode = this.getLinkAccessMode();
        if (mode) {
          const isRemote = event.transaction.origin === REMOTE_ORIGIN;
          this.onLinkAccessModeChange?.(mode, isRemote);
        }
      }
      if (event.keysChanged.has('timedMode') || event.keysChanged.has('timedTtlMs')) {
        const { enabled, ttlMs } = this.getTimedMode();
        const isRemote = event.transaction.origin === REMOTE_ORIGIN;
        this.onTimedModeChange?.(enabled, ttlMs, isRemote);
      }
      if (event.keysChanged.has('activitySignals')) {
        const enabled = this.getActivitySignalsEnabled();
        const isRemote = event.transaction.origin === REMOTE_ORIGIN;
        this.onActivitySignalsModeChange?.(enabled, isRemote);
      }
    };
    this.yMeta.observe(handleMetaChange);
    this.unsubscribers.push(() => this.yMeta.unobserve(handleMetaChange));

    // Track local edits made to yText outside MarkdownEditor (e.g. Raw Source CodeEditor,
    // MCP patch_code/replace_code, or direct yText mutations) so returning to the Doc tab
    // immediately syncs the latest Markdown source into Y.XmlFragment.
    const handleYTextSourceDirty = (_ev: Y.YTextEvent, tr: Y.Transaction) => {
      if (
        tr.origin === REMOTE_ORIGIN ||
        tr.origin === MARKDOWN_SYNC_ORIGIN ||
        tr.origin === LANG_TX_ORIGIN ||
        (this.indexeddb && tr.origin === this.indexeddb)
      ) {
        return;
      }
      if (this.getLanguage() === 'markdown') {
        this.localMarkdownSourceDirty = true;
        if (!this.readOnly && this.yMeta.get('mdAuthoritative') !== 'source') {
          this.doc.transact(() => {
            this.yMeta.set('mdAuthoritative', 'source');
          }, MARKDOWN_SYNC_ORIGIN);
        }
      }
    };
    this.yText.observe(handleYTextSourceDirty);
    this.unsubscribers.push(() => this.yText.unobserve(handleYTextSourceDirty));

    // Observe shared console output & run telemetry synced across peers
    const handleOutputChange = () => {
      this.emitOutput();
    };
    this.yOutput.observe(handleOutputChange);
    this.yOutputMeta.observe(handleOutputChange);
    this.unsubscribers.push(() => {
      this.yOutput.unobserve(handleOutputChange);
      this.yOutputMeta.unobserve(handleOutputChange);
    });

    // Observe collaborative drawing annotations synced across peers
    const handleDrawingsChange = () => {
      this.onDrawingsChange?.(this.getDrawings());
    };
    this.yDrawings.observe(handleDrawingsChange);
    this.unsubscribers.push(() => {
      this.yDrawings.unobserve(handleDrawingsChange);
    });

    // Observe opt-in Activity Signals (paste / blur / AI apply / typed batches) synced across peers
    const handleActivityChange = () => {
      this.onActivityEventsChange?.(this.getActivityEvents());
    };
    this.yActivity.observe(handleActivityChange);
    this.unsubscribers.push(() => {
      this.yActivity.unobserve(handleActivityChange);
    });

    // Broadcast local Y.Doc updates to BroadcastChannel + MQTT WSS relay
    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE_ORIGIN || this.destroyed) return;
      const msg = encodeDocUpdateMessage(update);
      this.broadcast(msg);
      // Drawing & language commits can momentarily trip public MQTT QoS-0 rate limits.
      // Re-broadcast the idempotent Yjs update once after 350ms (fresh AES-GCM IV) so peers
      // never lose a finished stroke or language switch.
      if (
        (origin === DRAWING_TX_ORIGIN || origin === LANG_TX_ORIGIN) &&
        this.networkEnabled &&
        typeof setTimeout !== 'undefined'
      ) {
        const timer = setTimeout(() => {
          this.retryUpdateTimers.delete(timer);
          if (!this.destroyed && this.canTransmit()) {
            this.broadcast(msg);
          }
        }, DRAWING_RETRY_DELAY_MS);
        this.retryUpdateTimers.add(timer);
      }
    };
    this.doc.on('update', handleDocUpdate);
    this.unsubscribers.push(() => this.doc.off('update', handleDocUpdate));

    // Broadcast local Awareness changes & notify UI
    const handleAwarenessUpdate = (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ) => {
      const now = Date.now();
      for (const cid of [...added, ...updated]) {
        if (cid !== this.doc.clientID) {
          this.peerLastSeen.set(cid, now);
        }
      }
      for (const cid of removed) {
        this.peerLastSeen.delete(cid);
      }
      this.emitPeers();
      if (origin === REMOTE_ORIGIN || this.destroyed) return;
      const changedClients = [...added, ...updated, ...removed];
      if (changedClients.length > 0) {
        this.broadcast(encodeAwarenessMessage(this.awareness, changedClients));
      }
    };
    this.awareness.on('update', handleAwarenessUpdate);
    this.unsubscribers.push(() => this.awareness.off('update', handleAwarenessUpdate));

    // 2. Same-browser instant tab sync via BroadcastChannel
    this.setupBroadcastChannel();

    // 3. Cross-device / cross-network real-time sync via MQTT over WSS (AES-256-GCM E2EE)
    if (this.networkEnabled) {
      if (this.canTransmit()) {
        void this.ensureMqttRelay();
      } else {
        this.onSyncStateChange?.('local');
      }
    } else {
      this.onSyncStateChange?.('local');
    }

    // Periodic awareness heartbeat + anti-entropy SyncStep1 (recovers any dropped MQTT QoS 0 frame)
    if (this.networkEnabled && typeof setInterval !== 'undefined') {
      this.heartbeatTimer = setInterval(() => {
        if (this.destroyed || !this.canTransmit()) return;
        this.pruneStalePeers();
        this.broadcast(encodeAwarenessMessage(this.awareness, [this.doc.clientID]));
        this.broadcast(encodeSyncStep1Message(this.doc));
      }, AWARENESS_HEARTBEAT_MS);
    }

    if (typeof window !== 'undefined') {
      const handleUnload = () => {
        awarenessProtocol.removeAwarenessStates(
          this.awareness,
          [this.doc.clientID],
          'window-unload',
        );
      };
      const handleOnline = () => this.updateSyncState();
      const handleOffline = () => this.updateSyncState();
      window.addEventListener('beforeunload', handleUnload);
      window.addEventListener('pagehide', handleUnload);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      this.unsubscribers.push(() => {
        window.removeEventListener('beforeunload', handleUnload);
        window.removeEventListener('pagehide', handleUnload);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      });
    }

    this.emitPeers();
  }

  private canTransmit(): boolean {
    return !this.requireEncryption || this.roomKey !== null;
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
  }

  isIndexeddbOrigin(origin: unknown): boolean {
    return Boolean(this.indexeddb && origin === this.indexeddb);
  }

  /**
   * Best-effort wipe for any legacy MQTT RETAIN=1 `/state` topic left by older clients.
   * Document snapshots stay strictly in the browser (IndexedDB / URL snapshots); MQTT RETAIN
   * is reserved solely for signed control directives (e.g. `room-closed`).
   */
  clearRetainedSnapshot(): void {
    if (this.readOnly || !this.relayTopic) return;
    void clearMqttRetainedTopic(`${this.relayTopic}/state`);
  }

  private async attachIndexeddb(keyB64: string | null, deletePrevious = false): Promise<void> {
    if (this.destroyed || typeof indexedDB === 'undefined') return;
    if (this.requireEncryption && !keyB64) return;

    const seq = ++this.idbAttachSeq;
    const nextName = keyB64
      ? await deriveKeyScopedIdbName(this.roomId, keyB64)
      : `coding-pages:${this.roomId}`;

    if (this.destroyed || seq !== this.idbAttachSeq) return;
    if (this.idbName === nextName && this.indexeddb) return;

    const prevDb = this.indexeddb;
    const prevName = this.idbName;
    this.indexeddb = null;
    this.idbName = nextName;

    if (prevDb) {
      try {
        await prevDb.destroy();
      } catch {
        // ignore
      }
      if (deletePrevious && prevName && prevName !== nextName) {
        try {
          indexedDB.deleteDatabase(prevName);
        } catch {
          // ignore
        }
      }
    }

    if (this.destroyed || seq !== this.idbAttachSeq) return;
    const nextDb = new IndexeddbPersistence(nextName, this.doc);
    this.indexeddb = nextDb;
    try {
      await nextDb.whenSynced;
    } catch {
      // ignore
    }
  }

  setRoomKey(
    key: CryptoKey | null,
    keyB64?: string | null,
    options?: { preferImmediateFallback?: boolean },
  ): void {
    if (this.destroyed) return;
    if (options?.preferImmediateFallback !== undefined) {
      this.preferImmediateFallback = options.preferImmediateFallback;
    }
    const prevKeyB64 = this.roomKeyB64;
    const nextKeyB64 = key ? (keyB64 ?? this.roomKeyB64) : null;
    const rotated = Boolean(prevKeyB64 && nextKeyB64 && prevKeyB64 !== nextKeyB64);
    if (!this.readOnly && rotated && this.relayTopic) {
      this.clearRetainedSnapshot();
    }
    this.roomKey = key;
    this.roomKeyB64 = nextKeyB64;
    this.seenIvs.clear();

    if (key) {
      if (nextKeyB64) {
        this.indexeddbReady = this.attachIndexeddb(nextKeyB64, rotated);
      }
      if (this.networkEnabled) {
        void this.ensureMqttRelay();
      }
      this.initiateHandshake();
      if (this.retrySyncTimer) {
        clearTimeout(this.retrySyncTimer);
      }
      this.retrySyncTimer = setTimeout(() => {
        if (!this.destroyed && this.roomKey && this.peerLastSeen.size === 0) {
          this.initiateHandshake();
        }
      }, 1200);
    } else {
      // Revoked: tear down room relay & clear remote peers immediately
      if (this.relay) {
        this.relay.destroy();
        this.relay = null;
        this.relayTopic = null;
        this.relayMode = null;
        this.relayConnected = false;
      }
      if (this.directTransport) {
        this.directTransport.destroy();
        this.directTransport = null;
      }
      const remoteIds = Array.from(this.peerLastSeen.keys());
      if (remoteIds.length > 0) {
        awarenessProtocol.removeAwarenessStates(this.awareness, remoteIds, REMOTE_ORIGIN);
      }
      this.updateSyncState();
    }
  }

  setSyncMode(mode: SyncTransportMode): void {
    if (this.destroyed || this.syncMode === mode) return;
    this.syncMode = mode;
    if (this.networkEnabled && this.canTransmit()) {
      void this.ensureMqttRelay();
    }
  }

  reconnectRelay(): void {
    if (this.destroyed || !this.networkEnabled || !this.canTransmit()) return;
    if (this.relay) {
      this.relay.destroy();
      this.relay = null;
      this.relayTopic = null;
      this.relayMode = null;
      this.relayConnected = false;
    }
    void this.ensureMqttRelay();
  }

  attachDirectTransport(transport: RelayTransport | null): void {
    if (this.destroyed) {
      transport?.destroy();
      return;
    }
    if (this.directTransport && this.directTransport !== transport) {
      this.directTransport.destroy();
    }
    this.directTransport = transport;
    this.updateSyncState();
    if (transport?.isConnected && this.canTransmit()) {
      this.initiateHandshake();
    }
  }

  handleDirectWire(payload: Uint8Array): void {
    if (this.destroyed) return;
    void this.handleIncomingWire(payload, 'direct');
  }

  setControlMessageHandler(handler: ((payload: Uint8Array) => void) | undefined): void {
    this.onControlMessage = handler;
  }

  hasConnectedP2pPeers(): boolean {
    if (this.destroyed) return false;
    return Boolean(this.directTransport?.isConnected || this.relay?.hasP2pPeer);
  }

  /**
   * Sends a signed AccessController envelope in-band over the already-connected E2EE room
   * P2P channel (`MSG_CONTROL`). Returns `true` when delivered over an active P2P link
   * (direct `#p2p=` or open WebRTC DataChannel) so callers can skip redundant MQTT traffic.
   */
  async broadcastControlMessage(payload: Uint8Array): Promise<boolean> {
    if (this.destroyed || !this.canTransmit() || payload.byteLength === 0) return false;
    const hasP2p = this.hasConnectedP2pPeers();
    if (!hasP2p && !this.relayConnected && !this.channel) return false;
    const encoded = await this.encodeWire(encodeControlWireMessage(payload));
    if (!encoded || this.destroyed) return false;
    if (this.channel) {
      try {
        this.channel.postMessage(encoded);
      } catch {
        // ignore closed channel
      }
    }
    if (this.relay) {
      this.relay.publish(encoded);
    }
    if (this.directTransport?.isConnected) {
      this.directTransport.publish(encoded);
    }
    return hasP2p;
  }

  private async encodeWire(plaintext: Uint8Array): Promise<Uint8Array | null> {
    if (this.requireEncryption) {
      if (!this.roomKey) return null;
      return encryptBytes(this.roomKey, plaintext, this.roomId);
    }
    return this.roomKey ? encryptBytes(this.roomKey, plaintext, this.roomId) : plaintext;
  }

  private async decodeWire(wire: Uint8Array): Promise<Uint8Array | null> {
    if (this.roomKey) {
      const ivKey = extractPacketIvKey(wire);
      if (!ivKey) return null;
      if (this.seenIvs.has(ivKey)) {
        return null; // Drop replayed packet
      }
      const plain = await decryptBytes(this.roomKey, wire, this.roomId);
      if (!plain) return null;
      this.recordSeenIv(ivKey);
      return plain;
    }
    return this.requireEncryption ? null : wire;
  }

  private recordSeenIv(ivKey: string): void {
    this.seenIvs.add(ivKey);
    if (this.seenIvs.size > MAX_SEEN_IVS) {
      const oldest = this.seenIvs.values().next().value;
      if (oldest !== undefined) {
        this.seenIvs.delete(oldest);
      }
    }
  }

  private setupBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const channel = new BroadcastChannel(`coding-pages:room:${this.roomId}`);
      this.channel = channel;

      channel.onmessage = (event: MessageEvent<Uint8Array>) => {
        if (this.destroyed || !(event.data instanceof Uint8Array)) return;
        void this.handleIncomingWire(event.data, 'channel');
      };

      if (this.canTransmit()) {
        this.initiateHandshake();
      }
    } catch {
      // BroadcastChannel unavailable in restricted contexts
    }
  }

  private async ensureMqttRelay(): Promise<void> {
    if (this.destroyed || !this.networkEnabled || !this.canTransmit()) return;

    const secret = this.roomKeyB64 ?? 'unencrypted';
    const nextTopic = await deriveOpaqueTopic('room', this.roomId, secret);
    if (this.destroyed) return;

    if (this.relay && this.relayTopic === nextTopic && this.relayMode === this.syncMode) {
      return;
    }

    if (this.relay) {
      this.relay.destroy();
      this.relay = null;
      this.relayConnected = false;
    }

    this.relayTopic = nextTopic;
    this.relayMode = this.syncMode;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.onSyncStateChange?.(this.directTransport?.isConnected ? 'connected' : 'offline');
    } else {
      this.onSyncStateChange?.('connecting');
    }

    this.relay = createRelayTransport({
      mode: this.syncMode,
      topic: nextTopic,
      senderId: this.doc.clientID,
      signalKey: this.roomKey,
      signalSecret: this.roomKeyB64,
      startFallbackImmediately: this.preferImmediateFallback,
      onConnected: () => {
        if (this.destroyed) return;
        this.relayConnected = true;
        this.updateSyncState();
        if (this.canTransmit()) {
          this.initiateHandshake();
          if (this.retrySyncTimer) clearTimeout(this.retrySyncTimer);
          this.retrySyncTimer = setTimeout(() => {
            if (
              !this.destroyed &&
              this.relayConnected &&
              this.canTransmit() &&
              this.peerLastSeen.size === 0
            ) {
              this.initiateHandshake();
            }
          }, 1200);
        }
      },
      onPeerConnected: () => {
        if (this.destroyed || !this.canTransmit()) return;
        this.initiateHandshake();
      },
      onTransportChange: (active) => {
        if (!this.destroyed) {
          this.onActiveTransportChange?.(active);
        }
      },
      onDisconnected: () => {
        if (this.destroyed) return;
        this.relayConnected = false;
        this.updateSyncState();
      },
      onMessage: (payload) => {
        if (this.destroyed) return;
        void this.handleIncomingWire(payload, 'relay');
      },
    });
  }

  private async handleIncomingWire(
    wire: Uint8Array,
    source: 'channel' | 'relay' | 'direct',
  ): Promise<void> {
    if (this.destroyed || !this.canTransmit()) return;
    const plain = await this.decodeWire(wire);
    if (!plain || this.destroyed) return;

    const result = processCollabMessage(plain, this.doc, this.awareness, REMOTE_ORIGIN);
    if (result.controlPayload) {
      this.onControlMessage?.(result.controlPayload);
      return;
    }
    if (result.previewPayload) {
      if (this.yText.length === 0) {
        this.onBootstrapPreview?.(result.previewPayload);
      }
      return;
    }
    if (!result.replies) return;

    // Rate-limit replies to MSG_QUERY_AWARENESS to avoid amplification floods
    if (result.wasQueryAwareness) {
      const now = Date.now();
      if (now - this.lastQueryReplyAt < QUERY_AWARENESS_COOLDOWN_MS) {
        return;
      }
      this.lastQueryReplyAt = now;
    }

    const outgoingReplies = [...result.replies];
    // When replying to a newly joining peer's SyncStep1 with a non-empty document, prepend a
    // compact E2EE MSG_PREVIEW frame so the peer paints above-the-fold content immediately
    // even if full SyncStep2 (drawings, comments, full CRDT history) is large.
    if (result.wasSyncStep1 && this.yText.length > 0) {
      const preview = this.getBootstrapPreview();
      if (preview) {
        outgoingReplies.unshift(encodeBootstrapPreviewMessage(preview));
      }
    }

    for (const reply of outgoingReplies) {
      const encoded = await this.encodeWire(reply);
      if (!encoded || this.destroyed) continue;
      if (source === 'channel') {
        try {
          this.channel?.postMessage(encoded);
        } catch {
          // ignore
        }
      } else if (source === 'direct') {
        this.directTransport?.publish(encoded);
      } else {
        this.relay?.publish(encoded);
      }
    }
  }

  private initiateHandshake(): void {
    if (!this.canTransmit()) return;
    if (this.yText.length > 0) {
      const preview = this.getBootstrapPreview();
      if (preview) {
        this.broadcast(encodeBootstrapPreviewMessage(preview));
      }
    }
    this.broadcast(encodeSyncStep1Message(this.doc));
    this.broadcast(encodeAwarenessMessage(this.awareness, [this.doc.clientID]));
    this.broadcast(encodeQueryAwarenessMessage());
  }

  private pruneStalePeers(): void {
    const cutoff = Date.now() - PEER_STALE_TIMEOUT_MS;
    const stale: number[] = [];
    this.peerLastSeen.forEach((lastSeen, clientId) => {
      if (lastSeen < cutoff && clientId !== this.doc.clientID) {
        stale.push(clientId);
      }
    });
    if (stale.length > 0) {
      awarenessProtocol.removeAwarenessStates(this.awareness, stale, REMOTE_ORIGIN);
    }
  }

  private updateSyncState(): void {
    if (this.directTransport?.isConnected) {
      this.onSyncStateChange?.('connected');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.onSyncStateChange?.('offline');
      return;
    }
    if (this.relayConnected) {
      this.onSyncStateChange?.('connected');
    } else if (this.relay) {
      this.onSyncStateChange?.('connecting');
    } else {
      this.onSyncStateChange?.('local');
    }
  }

  private broadcast(msg: Uint8Array): void {
    if (!this.canTransmit() || this.destroyed) return;
    void this.encodeWire(msg).then((encoded) => {
      if (!encoded || this.destroyed) return;
      if (this.channel) {
        try {
          this.channel.postMessage(encoded);
        } catch {
          // Ignore closed channel
        }
      }
      if (this.relay) {
        this.relay.publish(encoded);
      }
      if (this.directTransport?.isConnected) {
        this.directTransport.publish(encoded);
      }
    });
  }

  private emitPeers(): void {
    const peers: PeerUser[] = [];
    let remoteHostOnline = false;
    this.awareness.getStates().forEach((state, clientId) => {
      const user = state?.user as { name?: string; color?: string } | undefined;
      if (user?.name && user?.color) {
        peers.push({
          clientId,
          name: sanitizeDisplayName(user.name),
          color: sanitizeHexColor(user.color),
          isSelf: clientId === this.doc.clientID,
        });
      }
      if (clientId !== this.doc.clientID) {
        const hostRole = state?.hostRole as { isHost?: boolean; fp?: string } | undefined;
        if (hostRole?.isHost === true) {
          const fpMatches =
            !this.pinnedHostFingerprint ||
            !hostRole.fp ||
            hostRole.fp === this.pinnedHostFingerprint;
          if (fpMatches) {
            remoteHostOnline = true;
          }
        }
      }
    });
    peers.sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || a.clientId - b.clientId);
    this.onPeersChange?.(peers);

    const hostOnline = this.isHost || remoteHostOnline;
    if (hostOnline !== this.lastHostOnline) {
      this.lastHostOnline = hostOnline;
      this.onHostOnlineChange?.(hostOnline);
    }
  }

  isHostOnline(): boolean {
    return this.lastHostOnline;
  }

  updateHostIdentity(isHost: boolean, hostFingerprint?: string | null): void {
    this.isHost = isHost;
    if (hostFingerprint !== undefined) {
      this.hostFingerprint = hostFingerprint;
    }
    this.awareness.setLocalStateField('hostRole', {
      isHost: this.isHost,
      ...(this.hostFingerprint ? { fp: this.hostFingerprint } : {}),
    });
    this.emitPeers();
  }

  setPinnedHostFingerprint(fp: string | null): void {
    this.pinnedHostFingerprint = fp;
    this.emitPeers();
  }

  private registerLocalAuthorIdentity(): void {
    if (this.readOnly || this.destroyed) return;
    this.authorDirectoryRegistered = true;
    const key = String(this.doc.clientID);
    const entry: AuthorDirectoryEntry = {
      name: this.localUserName,
      color: this.localUserColor,
      updatedAt: Date.now(),
    };
    this.doc.transact(() => {
      this.yAuthors.set(key, entry);
    }, 'author-meta');
  }

  resolveAuthorByClientId(clientId: number): AuthorDirectoryEntry | null {
    const raw = this.yAuthors.get(String(clientId));
    const clean = sanitizeAuthorEntry(raw);
    if (clean) return clean;
    const awarenessState = this.awareness.getStates().get(clientId) as
      | { user?: { name?: string; color?: string } }
      | undefined;
    if (awarenessState?.user?.name) {
      return {
        name: sanitizeDisplayName(awarenessState.user.name),
        color: sanitizeHexColor(awarenessState.user.color),
        updatedAt: 0,
      };
    }
    if (clientId === this.doc.clientID) {
      return {
        name: this.localUserName,
        color: this.localUserColor,
        updatedAt: 0,
      };
    }
    return null;
  }

  getItemEditOrder(clientId: number, clock: number): number {
    const liveSeq = this.itemArrivalOrder.get(`${clientId}:${clock}`);
    if (liveSeq !== undefined) {
      // Live arrival order always dominates historical fallback timestamps
      return 1_000_000_000_000 + liveSeq;
    }
    const author = this.resolveAuthorByClientId(clientId);
    return (author?.updatedAt ?? 0) + clock;
  }

  updateLocalUser(name: string, color: string): void {
    const cleanName = sanitizeDisplayName(name);
    const cleanColor = sanitizeHexColor(color);
    this.localUserName = cleanName;
    this.localUserColor = cleanColor;
    this.awareness.setLocalStateField('user', {
      name: cleanName,
      color: cleanColor,
      colorLight: `${cleanColor}33`,
    });
    this.awareness.setLocalStateField('hostRole', {
      isHost: this.isHost,
      ...(this.hostFingerprint ? { fp: this.hostFingerprint } : {}),
    });
    if (
      !this.readOnly &&
      (this.authorDirectoryRegistered || this.yAuthors.has(String(this.doc.clientID)))
    ) {
      this.registerLocalAuthorIdentity();
    }
  }

  setLanguage(lang: Language): void {
    if (this.yMeta.get('language') !== lang) {
      this.doc.transact(() => {
        this.yMeta.set('language', lang);
      }, LANG_TX_ORIGIN);
    }
  }

  getLanguage(): Language | null {
    const lang = this.yMeta.get('language');
    if (isSupportedLanguage(lang)) {
      return lang;
    }
    return null;
  }

  setLinkedGist(gist: { url: string; filename?: string; owner?: string } | null): void {
    this.doc.transact(() => {
      if (!gist) {
        this.yMeta.delete('gistUrl');
        this.yMeta.delete('gistFilename');
        this.yMeta.delete('gistOwner');
      } else {
        this.yMeta.set('gistUrl', gist.url);
        if (gist.filename) this.yMeta.set('gistFilename', gist.filename);
        else this.yMeta.delete('gistFilename');
        if (gist.owner) this.yMeta.set('gistOwner', gist.owner);
        else this.yMeta.delete('gistOwner');
      }
    }, LANG_TX_ORIGIN);
  }

  getLinkedGist(): { url: string; filename?: string; owner?: string } | null {
    const url = this.yMeta.get('gistUrl');
    if (!url) return null;
    return {
      url,
      filename: this.yMeta.get('gistFilename') || undefined,
      owner: this.yMeta.get('gistOwner') || undefined,
    };
  }

  setLinkAccessMode(mode: 'e2ee-link' | 'e2ee-view'): void {
    if (this.yMeta.get('linkAccessMode') !== mode) {
      this.doc.transact(() => {
        this.yMeta.set('linkAccessMode', mode);
      }, LANG_TX_ORIGIN);
    }
  }

  getLinkAccessMode(): 'e2ee-link' | 'e2ee-view' | null {
    const raw = this.yMeta.get('linkAccessMode');
    if (raw === 'e2ee-link' || raw === 'e2ee-view') return raw;
    return null;
  }

  setTimedMode(enabled: boolean, ttlMs = TIMED_MODE_TTL_MS): void {
    const nextFlag = enabled ? '1' : '0';
    const nextTtl = String(Math.max(60_000, Math.round(ttlMs)));
    if (this.yMeta.get('timedMode') !== nextFlag || this.yMeta.get('timedTtlMs') !== nextTtl) {
      this.doc.transact(() => {
        this.yMeta.set('timedMode', nextFlag);
        this.yMeta.set('timedTtlMs', nextTtl);
      }, LANG_TX_ORIGIN);
    }
  }

  getTimedMode(): { enabled: boolean; ttlMs: number } {
    const enabled = this.yMeta.get('timedMode') === '1';
    const parsed = Number(this.yMeta.get('timedTtlMs'));
    const ttlMs = Number.isFinite(parsed) && parsed > 0 ? parsed : TIMED_MODE_TTL_MS;
    return { enabled, ttlMs };
  }

  setActivitySignalsEnabled(enabled: boolean): void {
    const nextFlag = enabled ? '1' : '0';
    if (this.yMeta.get('activitySignals') !== nextFlag) {
      this.doc.transact(() => {
        this.yMeta.set('activitySignals', nextFlag);
      }, LANG_TX_ORIGIN);
    }
  }

  getActivitySignalsEnabled(): boolean {
    return this.yMeta.get('activitySignals') === '1';
  }

  getActivityEvents(): ActivitySignalEvent[] {
    const raw = this.yActivity.toArray().slice(-MAX_ACTIVITY_EVENTS);
    const result: ActivitySignalEvent[] = [];
    for (let i = 0; i < raw.length; i += 1) {
      const clean = sanitizeActivityEvent(raw[i], i);
      if (clean) result.push(clean);
    }
    return result;
  }

  recordActivityEvent(
    input: Omit<ActivitySignalEvent, 'id' | 'timestamp'> & { id?: string; timestamp?: number },
  ): void {
    if (this.destroyed) return;
    const clean = sanitizeActivityEvent(
      {
        ...input,
        id: input.id ?? `${Date.now()}-${randomId(4)}`,
        timestamp: input.timestamp ?? Date.now(),
      },
      this.yActivity.length,
    );
    if (!clean) return;
    this.doc.transact(() => {
      if (this.yActivity.length >= MAX_ACTIVITY_EVENTS) {
        this.yActivity.delete(0, this.yActivity.length - MAX_ACTIVITY_EVENTS + 1);
      }
      this.yActivity.push([clean]);
    }, 'collab-activity');
  }

  clearActivityEvents(): void {
    if (this.destroyed || this.yActivity.length === 0) return;
    this.doc.transact(() => {
      this.yActivity.delete(0, this.yActivity.length);
    }, 'collab-activity');
  }

  seedIfEmpty(initialCode: string, initialLanguage: Language): void {
    this.doc.transact(() => {
      if (this.yText.length === 0) {
        this.yText.insert(0, initialCode);
      }
      if (!this.yMeta.has('language')) {
        this.yMeta.set('language', initialLanguage);
      }
    });
  }

  replaceContent(code: string, lang: Language): void {
    this.doc.transact(() => {
      this.yText.delete(0, this.yText.length);
      this.yText.insert(0, code);
      this.yMeta.set('language', lang);
      if (lang === 'markdown') {
        this.localMarkdownSourceDirty = true;
        this.yMeta.set('mdAuthoritative', 'source');
      }
      if (this.doc.share.has('markdown')) {
        const xml = this.doc.getXmlFragment('markdown');
        if (xml.length > 0) {
          xml.delete(0, xml.length);
        }
      }
    }, LANG_TX_ORIGIN);
  }

  isLocalMarkdownSourceDirty(): boolean {
    return this.localMarkdownSourceDirty;
  }

  isMarkdownSourceDirty(): boolean {
    return this.localMarkdownSourceDirty || this.yMeta.get('mdAuthoritative') === 'source';
  }

  markMarkdownDocSynced(): void {
    this.localMarkdownSourceDirty = false;
    if (!this.readOnly && this.yMeta.get('mdAuthoritative') !== 'doc') {
      this.doc.transact(() => {
        this.yMeta.set('mdAuthoritative', 'doc');
      }, MARKDOWN_SYNC_ORIGIN);
    }
  }

  /**
   * Restores the shared Y.UndoManager if Tiptap's yUndoPlugin detached it on unmount
   * (e.g. after switching language away from Markdown).
   */
  ensureUndoManagerActive(): void {
    if (this.destroyed) return;
    const restorable = this.undoManager as Y.UndoManager & { restore?: () => void };
    if (typeof restorable.restore === 'function') {
      restorable.restore();
      restorable.restore = undefined;
    }
  }

  getCode(): string {
    return this.yText.toString();
  }

  getBootstrapPreview(filename?: string | null): RoomBootstrapPreview | null {
    const code = this.yText.toString();
    const lang = this.getLanguage() ?? DEFAULT_LANGUAGE;
    return buildBootstrapPreview(code, lang, filename ?? this.getLinkedGist()?.filename ?? null);
  }

  getOutputSnapshot(): SharedOutputSnapshot {
    const rawLang = this.yOutputMeta.get('language');
    const rawStatus = this.yOutputMeta.get('status');
    const rawDuration = this.yOutputMeta.get('durationMs');
    const rawRunnerName = this.yOutputMeta.get('runnerName');
    const rawRunnerColor = this.yOutputMeta.get('runnerColor');

    const meta: SharedOutputMeta = {
      runToken:
        typeof this.yOutputMeta.get('runToken') === 'string'
          ? (this.yOutputMeta.get('runToken') as string)
          : null,
      runnerName: typeof rawRunnerName === 'string' ? sanitizeDisplayName(rawRunnerName) : null,
      runnerColor: typeof rawRunnerColor === 'string' ? sanitizeHexColor(rawRunnerColor) : null,
      language: isSupportedLanguage(rawLang) ? rawLang : null,
      status:
        rawStatus === 'running' ||
        rawStatus === 'ok' ||
        rawStatus === 'error' ||
        rawStatus === 'aborted'
          ? rawStatus
          : 'idle',
      durationMs: typeof rawDuration === 'number' ? rawDuration : null,
    };

    const rawEntries = this.yOutput.toArray().slice(-MAX_SHARED_OUTPUT_ENTRIES);
    const entries: ConsoleEntry[] = [];
    for (let i = 0; i < rawEntries.length; i++) {
      const sanitized = sanitizeConsoleEntry(rawEntries[i], i);
      if (sanitized) entries.push(sanitized);
    }

    return { entries, meta };
  }

  private emitOutput(): void {
    this.onOutputChange?.(this.getOutputSnapshot());
  }

  startSharedRun(params: { runnerName: string; runnerColor: string; language: Language }): string {
    const runToken = `${this.doc.clientID}-${randomId(6)}`;
    this.doc.transact(() => {
      if (this.yOutput.length > 0) {
        this.yOutput.delete(0, this.yOutput.length);
      }
      this.yOutputMeta.set('runToken', runToken);
      this.yOutputMeta.set('runnerName', sanitizeDisplayName(params.runnerName));
      this.yOutputMeta.set('runnerColor', sanitizeHexColor(params.runnerColor));
      this.yOutputMeta.set('language', params.language);
      this.yOutputMeta.set('status', 'running');
      this.yOutputMeta.set('durationMs', null);
    });
    return runToken;
  }

  appendSharedOutput(entry: ConsoleEntry, expectedRunToken?: string): void {
    if (expectedRunToken && this.yOutputMeta.get('runToken') !== expectedRunToken) {
      return;
    }
    const safeEntry: ConsoleEntry = {
      ...entry,
      text: truncateEntryText(entry.text),
    };
    this.doc.transact(() => {
      if (this.yOutput.length >= MAX_SHARED_OUTPUT_ENTRIES) {
        this.yOutput.delete(0, this.yOutput.length - MAX_SHARED_OUTPUT_ENTRIES + 1);
      }
      this.yOutput.push([safeEntry]);
    });
  }

  /**
   * Clears only log entries during an active run (e.g. `console.clear()`),
   * preserving `runToken` and `status: 'running'` so subsequent logs & completion
   * from the same run are not dropped.
   */
  clearSharedOutputEntries(expectedRunToken?: string): void {
    if (expectedRunToken && this.yOutputMeta.get('runToken') !== expectedRunToken) {
      return;
    }
    this.doc.transact(() => {
      if (this.yOutput.length > 0) {
        this.yOutput.delete(0, this.yOutput.length);
      }
    });
  }

  finishSharedRun(
    result: { ok: boolean; durationMs: number; aborted?: boolean },
    expectedRunToken?: string,
  ): void {
    if (expectedRunToken && this.yOutputMeta.get('runToken') !== expectedRunToken) {
      return;
    }
    this.doc.transact(() => {
      this.yOutputMeta.set(
        'status',
        result.aborted ? 'aborted' : result.ok ? 'ok' : 'error',
      );
      this.yOutputMeta.set('durationMs', result.durationMs);
    });
  }

  clearSharedOutput(): void {
    this.doc.transact(() => {
      if (this.yOutput.length > 0) {
        this.yOutput.delete(0, this.yOutput.length);
      }
      this.yOutputMeta.set('runToken', null);
      this.yOutputMeta.set('runnerName', null);
      this.yOutputMeta.set('runnerColor', null);
      this.yOutputMeta.set('status', 'idle');
      this.yOutputMeta.set('durationMs', null);
    });
  }

  getDrawings(): DrawingStroke[] {
    const raw = this.yDrawings.toArray().slice(-MAX_DRAWING_STROKES);
    const out: DrawingStroke[] = [];
    for (let i = 0; i < raw.length; i++) {
      const clean = sanitizeDrawingStroke(raw[i], i);
      if (clean) out.push(clean);
    }
    return out;
  }

  addDrawingStroke(stroke: DrawingStroke): void {
    const clean = sanitizeDrawingStroke(stroke, 0);
    if (!clean) return;
    this.doc.transact(() => {
      if (this.yDrawings.length >= MAX_DRAWING_STROKES) {
        this.yDrawings.delete(0, this.yDrawings.length - MAX_DRAWING_STROKES + 1);
      }
      this.yDrawings.push([clean]);
    }, DRAWING_TX_ORIGIN);
  }

  removeDrawingStroke(strokeId: string): boolean {
    return this.removeDrawingStrokes([strokeId]) > 0;
  }

  removeDrawingStrokes(strokeIds: readonly string[]): number {
    if (strokeIds.length === 0) return 0;
    const idSet = new Set(strokeIds);
    const arr = this.yDrawings.toArray();
    const indices: number[] = [];
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] && idSet.has(arr[i].id)) {
        indices.push(i);
      }
    }
    if (indices.length === 0) return 0;
    this.doc.transact(() => {
      for (const idx of indices) {
        this.yDrawings.delete(idx, 1);
      }
    }, DRAWING_TX_ORIGIN);
    return indices.length;
  }

  clearDrawingsByAuthor(authorName: string): number {
    const arr = this.yDrawings.toArray();
    const indices: number[] = [];
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] && arr[i].authorName === authorName) {
        indices.push(i);
      }
    }
    if (indices.length === 0) return 0;
    this.doc.transact(() => {
      for (const idx of indices) {
        this.yDrawings.delete(idx, 1);
      }
    }, DRAWING_TX_ORIGIN);
    return indices.length;
  }

  undoLastDrawingStroke(authorId?: number): boolean {
    const arr = this.yDrawings.toArray();
    for (let i = arr.length - 1; i >= 0; i--) {
      if (authorId === undefined || arr[i]?.authorId === authorId) {
        this.doc.transact(() => {
          this.yDrawings.delete(i, 1);
        }, DRAWING_TX_ORIGIN);
        return true;
      }
    }
    return false;
  }

  clearDrawings(): void {
    if (this.yDrawings.length === 0) return;
    this.doc.transact(() => {
      this.yDrawings.delete(0, this.yDrawings.length);
    }, DRAWING_TX_ORIGIN);
  }

  getComments(): CommentThread[] {
    const threads: CommentThread[] = [];
    this.yComments.forEach((raw) => {
      const clean = sanitizeCommentThread(raw);
      if (clean) threads.push(clean);
    });
    return sortCommentThreads(threads);
  }

  upsertComment(thread: CommentThread): boolean {
    const clean = sanitizeCommentThread(thread);
    if (!clean) return false;
    this.doc.transact(() => {
      if (!this.yComments.has(clean.id) && this.yComments.size >= MAX_COMMENT_THREADS) {
        const oldest = this.getComments()[0];
        if (oldest) {
          this.yComments.delete(oldest.id);
        }
      }
      this.yComments.set(clean.id, clean);
    }, COMMENT_TX_ORIGIN);
    return true;
  }

  deleteComment(commentId: string): boolean {
    if (!this.yComments.has(commentId)) return false;
    this.doc.transact(() => {
      this.yComments.delete(commentId);
    }, COMMENT_TX_ORIGIN);
    return true;
  }

  /**
   * Purges all cached plaintext Yjs state from local IndexedDB and clears the
   * in-memory document. Used when access is revoked or a user deletes a room.
   */
  async purgeLocalData(): Promise<void> {
    this.setRoomKey(null);
    this.doc.transact(() => {
      if (this.yText.length > 0) {
        this.yText.delete(0, this.yText.length);
      }
      if (this.yOutput.length > 0) {
        this.yOutput.delete(0, this.yOutput.length);
      }
      if (this.yDrawings.length > 0) {
        this.yDrawings.delete(0, this.yDrawings.length);
      }
      if (this.yActivity.length > 0) {
        this.yActivity.delete(0, this.yActivity.length);
      }
      if (this.yComments.size > 0) {
        this.yComments.clear();
      }
    }, REMOTE_ORIGIN);
    if (this.indexeddb) {
      try {
        await this.indexeddb.clearData();
      } catch {
        // ignore
      }
    }
    if (typeof indexedDB !== 'undefined') {
      if (this.idbName) {
        try {
          indexedDB.deleteDatabase(this.idbName);
        } catch {
          // ignore
        }
      }
      try {
        indexedDB.deleteDatabase(`coding-pages:${this.roomId}`);
      } catch {
        // ignore
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;

    // Broadcast awareness removal BEFORE setting `destroyed = true` and tearing down transports
    // so peers immediately observe this client going offline (e.g. Host leaving a Timed Mode room).
    const ch = this.channel;
    const rel = this.relay;
    const direct = this.directTransport;
    let goodbyeMsg: Uint8Array | null = null;
    if (this.canTransmit()) {
      awarenessProtocol.removeAwarenessStates(
        this.awareness,
        [this.doc.clientID],
        'session-destroy',
      );
      goodbyeMsg = encodeAwarenessMessage(this.awareness, [this.doc.clientID]);
    }

    this.destroyed = true;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.retrySyncTimer) {
      clearTimeout(this.retrySyncTimer);
      this.retrySyncTimer = null;
    }
    for (const timer of this.retryUpdateTimers) {
      clearTimeout(timer);
    }
    this.retryUpdateTimers.clear();

    for (const unsub of this.unsubscribers) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    this.unsubscribers = [];

    this.channel = null;
    this.relay = null;
    this.directTransport = null;

    const closeTransports = () => {
      if (ch) {
        try {
          ch.close();
        } catch {
          // ignore
        }
      }
      rel?.destroy();
      direct?.destroy();
    };

    if (goodbyeMsg && (ch || rel || direct)) {
      if (!this.requireEncryption) {
        try {
          ch?.postMessage(goodbyeMsg);
        } catch {
          // ignore
        }
        rel?.publish(goodbyeMsg);
        if (direct?.isConnected) direct.publish(goodbyeMsg);
        closeTransports();
      } else {
        void this.encodeWire(goodbyeMsg)
          .then((encoded) => {
            if (!encoded) return;
            try {
              ch?.postMessage(encoded);
            } catch {
              // ignore
            }
            rel?.publish(encoded);
            if (direct?.isConnected) direct.publish(encoded);
          })
          .finally(closeTransports);
      }
    } else {
      closeTransports();
    }

    if (this.indexeddb) {
      this.indexeddb.destroy().catch(() => undefined);
      this.indexeddb = null;
    }

    this.undoManager.destroy();
    this.awareness.destroy();
    this.doc.destroy();
  }
}

/**
 * Wipes the MQTT RETAIN=1 encrypted room snapshot for a saved (non-active) room
 * when its Host deletes it from Saved Sessions or the Room Switcher.
 */
export async function clearRetainedSnapshotForSavedRoom(
  roomId: string,
  roomKeyB64: string,
): Promise<void> {
  if (!roomId || !roomKeyB64) return;
  const topic = await deriveOpaqueTopic('room', roomId, roomKeyB64);
  await clearMqttRetainedTopic(`${topic}/state`);
}
