export type Language =
  | 'javascript'
  | 'typescript'
  | 'python'
  | 'kotlin'
  | 'dart'
  | 'flutter'
  | 'swift'
  | 'go'
  | 'rust'
  | 'cpp'
  | 'markdown';

export type ThemeMode = 'dark' | 'light';

export type VimMode = 'NORMAL' | 'INSERT' | 'VISUAL' | 'V-LINE' | 'V-BLOCK' | 'REPLACE' | 'OFF';

export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'result' | 'system';

export interface ConsoleEntry {
  id: string;
  level: ConsoleLevel;
  text: string;
  timestamp: number;
}

export interface SharedOutputMeta {
  runToken: string | null;
  runnerName: string | null;
  runnerColor: string | null;
  language: Language | null;
  status: 'idle' | 'running' | 'ok' | 'error' | 'aborted';
  durationMs: number | null;
}

export interface SharedOutputSnapshot {
  entries: ConsoleEntry[];
  meta: SharedOutputMeta;
}

export interface EditorSettings {
  vimEnabled: boolean;
  lineNumbers: boolean;
  relativeLineNumbers: boolean;
  lineWrap: boolean;
  tabSize: number;
  theme: ThemeMode;
}

export interface PeerUser {
  clientId: number;
  name: string;
  color: string;
  isSelf: boolean;
}

export type SyncState = 'connecting' | 'local' | 'connected' | 'offline';

export type SyncTransportMode = 'p2p' | 'mqtt' | 'nostr';

export type ActiveSyncTransport = 'p2p' | 'mqtt' | 'p2p+mqtt';

export type ManualP2pStatus =
  | 'idle'
  | 'creating-offer'
  | 'awaiting-answer'
  | 'creating-answer'
  | 'awaiting-host'
  | 'connected'
  | 'error';

export type RuntimeState = 'idle' | 'loading' | 'ready' | 'running' | 'error';

export type RightPanelTab = 'output' | 'ai' | 'history' | 'info';

export interface CursorPosition {
  line: number;
  col: number;
}

export interface SnapshotPayload {
  v: 1;
  lang: Language;
  code: string;
}

export type AccessMode = 'e2ee-link' | 'e2ee-view' | 'approval';

export type ParticipantRole = 'host' | 'editor' | 'viewer';

export type GuestRole = 'editor' | 'viewer';

export type AccessGateState =
  | 'granted'
  | 'waiting'
  | 'denied'
  | 'revoked'
  | 'missing-key'
  | 'closed'
  | 'expired';

export interface JoinRequest {
  requestId: string;
  guestId: string;
  name: string;
  color: string;
  guestPubJwk: JsonWebKey;
  sasCode: string;
  requestedAt: number;
}

export interface ApprovedMember {
  guestId: string;
  name: string;
  color: string;
  role: GuestRole;
  guestPubJwk: JsonWebKey;
  approvedAt: number;
}

export interface SessionRecord {
  roomId: string;
  title: string;
  language: Language;
  preview: string;
  accessMode: AccessMode;
  syncMode?: SyncTransportMode;
  role: ParticipantRole;
  roomKeyB64: string | null;
  hostFingerprint: string | null;
  timedMode?: boolean;
  lastHostSeenAt?: number;
  expiresAt?: number;
  createdAt: number;
  updatedAt: number;
}

export type EditRevisionTrigger = 'initial' | 'idle' | 'run' | 'checkpoint' | 'restore';

export interface EditRevision {
  id: string;
  roomId: string;
  shortHash: string;
  timestamp: number;
  authorName: string;
  authorColor: string;
  language: Language;
  code: string;
  trigger: EditRevisionTrigger;
  summary: string;
  additions: number;
  deletions: number;
}

export type DrawingTool = 'pen' | 'highlighter' | 'arrow' | 'rect' | 'eraser';

export type DrawingStrokeKind = Exclude<DrawingTool, 'eraser'>;

export interface DrawingPoint {
  x: number;
  y: number;
}

export interface DrawingStroke {
  id: string;
  tool: DrawingStrokeKind;
  color: string;
  width: number;
  points: DrawingPoint[];
  authorId: number;
  authorName: string;
  createdAt: number;
}

/**
 * Lightweight E2EE initial content preview sent ahead of full Yjs CRDT SyncStep2
 * (or piggybacked inside ECDH-wrapped `approve` on bare-URL / Host Approval joins)
 * so joining guests render above-the-fold room content immediately without waiting.
 */
export interface RoomBootstrapPreview {
  lang: Language;
  code: string;
  truncated: boolean;
  filename?: string | null;
}
