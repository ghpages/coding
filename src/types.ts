export type Language = 'javascript' | 'typescript' | 'python' | 'kotlin' | 'dart';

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

export type RuntimeState = 'idle' | 'loading' | 'ready' | 'running' | 'error';

export interface CursorPosition {
  line: number;
  col: number;
}

export interface SnapshotPayload {
  v: 1;
  lang: Language;
  code: string;
}

export type AccessMode = 'e2ee-link' | 'approval';

export type ParticipantRole = 'host' | 'editor' | 'viewer';

export type GuestRole = 'editor' | 'viewer';

export type AccessGateState = 'granted' | 'waiting' | 'denied' | 'revoked' | 'missing-key';

export interface JoinRequest {
  requestId: string;
  guestId: string;
  name: string;
  color: string;
  guestPubJwk: JsonWebKey;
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
