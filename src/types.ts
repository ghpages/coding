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
