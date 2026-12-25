import {
  bytesToBase64Url,
  computeKeyFingerprint,
  computeSasCode,
  deriveOpaqueTopic,
  extractPublicP256Jwk,
  generateEcdhKeyPair,
  generateHostSigningKeyPair,
  importHostSigningKeyPair,
  isValidP256Jwk,
  randomId,
  randomUint32,
  sha256Bytes,
  signCanonicalString,
  unwrapSecretFromPeer,
  verifyCanonicalString,
  wrapSecretForPeer,
  type EcdhKeyPair,
  type HostSigningKeyPair,
  type WrappedSecret,
} from './crypto';
import { isSupportedLanguage, sanitizeDisplayName, sanitizeHexColor } from './defaults';
import {
  createRelayTransport,
  type RelayTransport,
  type RelayTransportOptions,
} from './relayTransport';
import type {
  AccessMode,
  ApprovedMember,
  GuestRole,
  JoinRequest,
  RoomBootstrapPreview,
  SyncTransportMode,
} from '@/types';

const HOST_STORAGE_PREFIX = 'coding-pages:host:';
const MAX_PENDING_REQUESTS = 25;
const PENDING_TTL_MS = 5 * 60 * 1000;
const MAX_CONTROL_MESSAGE_BYTES = 32_768;
const MAX_WRAPPED_CIPHER_B64_LEN = 24_576;
// Keep Host-emitted approve ciphertext <= 8000 chars so even legacy clients with the old
// 8192-char validator can decode and unlock immediately.
const MAX_APPROVE_COMPAT_CIPHER_B64_LEN = 8_000;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface HostRoomRecord {
  roomKeyB64: string;
  accessMode: AccessMode;
  timedMode?: boolean;
  hostSigningPublicJwk?: JsonWebKey;
  hostSigningPrivateJwk?: JsonWebKey;
  hostFingerprint?: string;
  hostSeq?: number;
  approvedMembers?: ApprovedMember[];
}

export function saveHostRoomRecord(roomId: string, record: HostRoomRecord): void {
  try {
    localStorage.setItem(`${HOST_STORAGE_PREFIX}${roomId}`, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

export function deleteHostRoomRecord(roomId: string): void {
  try {
    localStorage.removeItem(`${HOST_STORAGE_PREFIX}${roomId}`);
  } catch {
    // ignore
  }
}

export function clearAllHostRoomRecords(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(HOST_STORAGE_PREFIX)) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

function isValidApprovedMember(value: unknown): value is ApprovedMember {
  if (!value || typeof value !== 'object') return false;
  const m = value as Partial<ApprovedMember>;
  return (
    typeof m.guestId === 'string' &&
    m.guestId.length > 0 &&
    m.guestId.length <= 64 &&
    typeof m.name === 'string' &&
    typeof m.color === 'string' &&
    (m.role === 'editor' || m.role === 'viewer') &&
    isValidP256Jwk(m.guestPubJwk) &&
    typeof m.approvedAt === 'number'
  );
}

export function loadHostRoomRecord(roomId: string): HostRoomRecord | null {
  try {
    const raw = localStorage.getItem(`${HOST_STORAGE_PREFIX}${roomId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HostRoomRecord>;
    if (
      typeof parsed.roomKeyB64 === 'string' &&
      (parsed.accessMode === 'e2ee-link' ||
        parsed.accessMode === 'e2ee-view' ||
        parsed.accessMode === 'approval')
    ) {
      return {
        roomKeyB64: parsed.roomKeyB64,
        accessMode: parsed.accessMode,
        timedMode: parsed.timedMode === true,
        hostSigningPublicJwk: isValidP256Jwk(parsed.hostSigningPublicJwk)
          ? parsed.hostSigningPublicJwk
          : undefined,
        hostSigningPrivateJwk:
          isValidP256Jwk(parsed.hostSigningPrivateJwk) &&
          typeof parsed.hostSigningPrivateJwk.d === 'string'
            ? parsed.hostSigningPrivateJwk
            : undefined,
        hostFingerprint:
          typeof parsed.hostFingerprint === 'string' ? parsed.hostFingerprint : undefined,
        hostSeq:
          typeof parsed.hostSeq === 'number' &&
          Number.isInteger(parsed.hostSeq) &&
          parsed.hostSeq > 0
            ? parsed.hostSeq
            : undefined,
        approvedMembers: Array.isArray(parsed.approvedMembers)
          ? parsed.approvedMembers.filter(isValidApprovedMember)
          : [],
      };
    }
    return null;
  } catch {
    return null;
  }
}

interface HostAuthEnvelope {
  seq: number;
  hostPubJwk: JsonWebKey;
  sig: string;
}

export type ControlMessage =
  | {
      type: 'knock';
      requestId: string;
      guestId: string;
      name: string;
      color: string;
      guestPubJwk: JsonWebKey;
      keyProof?: string;
    }
  | ({
      type: 'approve';
      requestId: string;
      targetGuestId: string;
      wrapped: WrappedSecret;
    } & HostAuthEnvelope)
  | ({
      type: 'deny';
      requestId: string;
      targetGuestId: string;
    } & HostAuthEnvelope)
  | ({
      type: 'rekey';
      targetGuestId: string;
      wrapped: WrappedSecret;
    } & HostAuthEnvelope)
  | ({
      type: 'role-update';
      targetGuestId: string;
      role: GuestRole;
    } & HostAuthEnvelope)
  | ({
      type: 'revoked';
      targetGuestId: string;
    } & HostAuthEnvelope)
  | ({
      type: 'room-closed';
      closeProof?: string;
    } & HostAuthEnvelope);

type UnsignedHostMessage =
  | {
      type: 'approve';
      seq: number;
      requestId: string;
      targetGuestId: string;
      wrapped: WrappedSecret;
    }
  | {
      type: 'deny';
      seq: number;
      requestId: string;
      targetGuestId: string;
    }
  | {
      type: 'rekey';
      seq: number;
      targetGuestId: string;
      wrapped: WrappedSecret;
    }
  | {
      type: 'role-update';
      seq: number;
      targetGuestId: string;
      role: GuestRole;
    }
  | {
      type: 'revoked';
      seq: number;
      targetGuestId: string;
    }
  | {
      type: 'room-closed';
      seq: number;
      closeProof?: string;
    };

export async function computeRoomCloseProof(roomId: string, roomKeyB64: string): Promise<string> {
  const digest = await sha256Bytes(`coding-pages:room-closed:v1|${roomId}|${roomKeyB64}`);
  return bytesToBase64Url(digest);
}

/**
 * Computes an HMAC-SHA256 proof demonstrating possession of `roomKeyB64` bound to a specific
 * knock (`roomId`, `guestId`, `requestId`). Prevents anyone who merely knows `roomId` (or was
 * previously revoked + rekeyed) from obtaining the room key via auto-approve.
 */
export async function computeKnockKeyProof(
  roomId: string,
  guestId: string,
  requestId: string,
  roomKeyB64: string,
): Promise<string> {
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(roomKeyB64),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    hmacKey,
    textEncoder.encode(`coding-pages:knock-proof:v1|${roomId}|${guestId}|${requestId}`),
  );
  return bytesToBase64Url(new Uint8Array(sig));
}

export interface ApprovedSecretPayload {
  roomKeyB64: string;
  role: GuestRole;
  bootstrap?: RoomBootstrapPreview;
}

function sanitizeApprovedBootstrap(raw: unknown): RoomBootstrapPreview | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Partial<RoomBootstrapPreview>;
  if (!isSupportedLanguage(p.lang) || typeof p.code !== 'string') return undefined;
  if (p.code.length === 0 || p.code.length > 8_000) return undefined;
  return {
    lang: p.lang,
    code: p.code,
    truncated: Boolean(p.truncated),
    ...(typeof p.filename === 'string' && p.filename.trim()
      ? { filename: p.filename.trim().slice(0, 128) }
      : {}),
  };
}

function isNonEmptyId(value: unknown, maxLen = 64): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLen;
}

function isValidWrappedSecret(value: unknown): value is WrappedSecret {
  if (!value || typeof value !== 'object') return false;
  const w = value as Partial<WrappedSecret>;
  return (
    isValidP256Jwk(w.senderPubJwk) &&
    typeof w.ivB64 === 'string' &&
    w.ivB64.length >= 12 &&
    w.ivB64.length <= 32 &&
    typeof w.cipherB64 === 'string' &&
    w.cipherB64.length >= 16 &&
    w.cipherB64.length <= MAX_WRAPPED_CIPHER_B64_LEN
  );
}

function hasValidHostEnvelope(raw: Record<string, unknown>): boolean {
  return (
    typeof raw.seq === 'number' &&
    Number.isInteger(raw.seq) &&
    raw.seq > 0 &&
    isValidP256Jwk(raw.hostPubJwk) &&
    typeof raw.sig === 'string' &&
    raw.sig.length >= 64 &&
    raw.sig.length <= 128
  );
}

export function canonicalHostPayload(roomId: string, msg: UnsignedHostMessage): string {
  switch (msg.type) {
    case 'approve':
      return JSON.stringify({
        v: 1,
        roomId,
        type: msg.type,
        seq: msg.seq,
        requestId: msg.requestId,
        targetGuestId: msg.targetGuestId,
        wrapped: {
          senderPubJwk: extractPublicP256Jwk(msg.wrapped.senderPubJwk),
          ivB64: msg.wrapped.ivB64,
          cipherB64: msg.wrapped.cipherB64,
        },
      });
    case 'deny':
      return JSON.stringify({
        v: 1,
        roomId,
        type: msg.type,
        seq: msg.seq,
        requestId: msg.requestId,
        targetGuestId: msg.targetGuestId,
      });
    case 'rekey':
      return JSON.stringify({
        v: 1,
        roomId,
        type: msg.type,
        seq: msg.seq,
        targetGuestId: msg.targetGuestId,
        wrapped: {
          senderPubJwk: extractPublicP256Jwk(msg.wrapped.senderPubJwk),
          ivB64: msg.wrapped.ivB64,
          cipherB64: msg.wrapped.cipherB64,
        },
      });
    case 'role-update':
      return JSON.stringify({
        v: 1,
        roomId,
        type: msg.type,
        seq: msg.seq,
        targetGuestId: msg.targetGuestId,
        role: msg.role,
      });
    case 'revoked':
      return JSON.stringify({
        v: 1,
        roomId,
        type: msg.type,
        seq: msg.seq,
        targetGuestId: msg.targetGuestId,
      });
    case 'room-closed':
      return JSON.stringify({
        v: 1,
        roomId,
        type: msg.type,
        seq: msg.seq,
        closeProof: msg.closeProof ?? null,
      });
  }
}

export function encodeControlMessage(msg: ControlMessage): Uint8Array {
  return textEncoder.encode(JSON.stringify(msg));
}

export function decodeControlMessage(bytes: Uint8Array): ControlMessage | null {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_CONTROL_MESSAGE_BYTES) return null;
  try {
    const parsed = JSON.parse(textDecoder.decode(bytes)) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') return null;

    switch (parsed.type) {
      case 'knock': {
        if (
          !isNonEmptyId(parsed.requestId) ||
          !isNonEmptyId(parsed.guestId) ||
          !isValidP256Jwk(parsed.guestPubJwk)
        ) {
          return null;
        }
        return {
          type: 'knock',
          requestId: parsed.requestId,
          guestId: parsed.guestId,
          name: sanitizeDisplayName(parsed.name, 'Guest'),
          color: sanitizeHexColor(parsed.color),
          guestPubJwk: extractPublicP256Jwk(parsed.guestPubJwk),
          keyProof:
            typeof parsed.keyProof === 'string' &&
            parsed.keyProof.length >= 32 &&
            parsed.keyProof.length <= 64
              ? parsed.keyProof
              : undefined,
        };
      }

      case 'approve': {
        if (
          !hasValidHostEnvelope(parsed) ||
          !isNonEmptyId(parsed.requestId) ||
          !isNonEmptyId(parsed.targetGuestId) ||
          !isValidWrappedSecret(parsed.wrapped)
        ) {
          return null;
        }
        return {
          type: 'approve',
          requestId: parsed.requestId,
          targetGuestId: parsed.targetGuestId,
          wrapped: {
            senderPubJwk: extractPublicP256Jwk(parsed.wrapped.senderPubJwk),
            ivB64: parsed.wrapped.ivB64,
            cipherB64: parsed.wrapped.cipherB64,
          },
          seq: parsed.seq as number,
          hostPubJwk: extractPublicP256Jwk(parsed.hostPubJwk as JsonWebKey),
          sig: parsed.sig as string,
        };
      }

      case 'deny': {
        if (
          !hasValidHostEnvelope(parsed) ||
          !isNonEmptyId(parsed.requestId) ||
          !isNonEmptyId(parsed.targetGuestId)
        ) {
          return null;
        }
        return {
          type: 'deny',
          requestId: parsed.requestId,
          targetGuestId: parsed.targetGuestId,
          seq: parsed.seq as number,
          hostPubJwk: extractPublicP256Jwk(parsed.hostPubJwk as JsonWebKey),
          sig: parsed.sig as string,
        };
      }

      case 'rekey': {
        if (
          !hasValidHostEnvelope(parsed) ||
          !isNonEmptyId(parsed.targetGuestId) ||
          !isValidWrappedSecret(parsed.wrapped)
        ) {
          return null;
        }
        return {
          type: 'rekey',
          targetGuestId: parsed.targetGuestId,
          wrapped: {
            senderPubJwk: extractPublicP256Jwk(parsed.wrapped.senderPubJwk),
            ivB64: parsed.wrapped.ivB64,
            cipherB64: parsed.wrapped.cipherB64,
          },
          seq: parsed.seq as number,
          hostPubJwk: extractPublicP256Jwk(parsed.hostPubJwk as JsonWebKey),
          sig: parsed.sig as string,
        };
      }

      case 'role-update': {
        if (
          !hasValidHostEnvelope(parsed) ||
          !isNonEmptyId(parsed.targetGuestId) ||
          (parsed.role !== 'editor' && parsed.role !== 'viewer')
        ) {
          return null;
        }
        return {
          type: 'role-update',
          targetGuestId: parsed.targetGuestId,
          role: parsed.role,
          seq: parsed.seq as number,
          hostPubJwk: extractPublicP256Jwk(parsed.hostPubJwk as JsonWebKey),
          sig: parsed.sig as string,
        };
      }

      case 'revoked': {
        if (!hasValidHostEnvelope(parsed) || !isNonEmptyId(parsed.targetGuestId)) {
          return null;
        }
        return {
          type: 'revoked',
          targetGuestId: parsed.targetGuestId,
          seq: parsed.seq as number,
          hostPubJwk: extractPublicP256Jwk(parsed.hostPubJwk as JsonWebKey),
          sig: parsed.sig as string,
        };
      }

      case 'room-closed': {
        if (!hasValidHostEnvelope(parsed)) {
          return null;
        }
        const closeProof =
          typeof parsed.closeProof === 'string' &&
          parsed.closeProof.length >= 16 &&
          parsed.closeProof.length <= 128
            ? parsed.closeProof
            : undefined;
        return {
          type: 'room-closed',
          closeProof,
          seq: parsed.seq as number,
          hostPubJwk: extractPublicP256Jwk(parsed.hostPubJwk as JsonWebKey),
          sig: parsed.sig as string,
        };
      }

      default:
        return null;
    }
  } catch {
    return null;
  }
}

function samePublicKey(a: JsonWebKey, b: JsonWebKey): boolean {
  return a.kty === b.kty && a.crv === b.crv && a.x === b.x && a.y === b.y;
}

function publicKeyIdentity(jwk: JsonWebKey): string {
  return `${jwk.kty ?? ''}|${jwk.crv ?? ''}|${jwk.x ?? ''}|${jwk.y ?? ''}`;
}

export interface RoomControlBridge {
  /** Sends an encoded control envelope over the already-connected room P2P session. Returns true when delivered over active P2P. */
  sendOverRoomP2p: (encoded: Uint8Array) => Promise<boolean>;
  /** Returns true when the room session currently has active P2P peer connection(s). */
  hasRoomP2pPeers: () => boolean;
}

export interface AccessControllerOptions {
  roomId: string;
  isHost: boolean;
  guestId?: string;
  userName: string;
  userColor: string;
  hostSigningKeyPair?: HostSigningKeyPair | null;
  pinnedHostFingerprint?: string | null;
  initialHostSeq?: number;
  initialApprovedMembers?: ApprovedMember[];
  initialAutoApproveRole?: GuestRole | null;
  enableNetwork?: boolean;
  syncMode?: SyncTransportMode;
  /**
   * When true for an already-granted guest, defer opening a separate `ctrl` network relay
   * so normal `#k=` guests ride exclusively on the room P2P DataChannel (zero extra WS/MQTT).
   * Falls back after 5s only if no room P2P peers connect (e.g. to detect offline `room-closed`).
   */
  deferNetworkWhenGranted?: boolean;
  /** Optional override for deferred ctrl relay timeout (defaults to 5000ms). */
  deferredRelayTimeoutMs?: number;
  roomBridge?: RoomControlBridge | null;
  createRelay?: (options: RelayTransportOptions) => RelayTransport;
  onHostReady?: (keyPair: HostSigningKeyPair) => void;
  onHostSeqChange?: (seq: number) => void;
  onSasCodeReady?: (sasCode: string) => void;
  onPendingChange?: (requests: JoinRequest[]) => void;
  onApprovedMembersChange?: (members: ApprovedMember[]) => void;
  onGuestGranted?: (payload: ApprovedSecretPayload) => void;
  onGuestDenied?: () => void;
  onGuestRoleChanged?: (role: GuestRole) => void;
  onGuestRekeyed?: (roomKeyB64: string) => void;
  onGuestRevoked?: () => void;
  onRoomClosed?: () => void;
  getRoomKeyB64?: () => string | null;
  /** Optional Host hook returning a bounded above-the-fold preview piggybacked inside ECDH-wrapped `approve`. */
  getBootstrapPreview?: () => RoomBootstrapPreview | null;
}

export class AccessController {
  readonly roomId: string;
  readonly isHost: boolean;
  readonly guestId: string;
  readonly ready: Promise<void>;

  private readonly senderId: number;
  private userName: string;
  private readonly userColor: string;
  private readonly networkEnabled: boolean;
  private readonly deferNetworkWhenGranted: boolean;
  private readonly deferredRelayTimeoutMs: number;
  private readonly createRelayFn: (options: RelayTransportOptions) => RelayTransport;
  private syncMode: SyncTransportMode;
  private opaqueControlTopic: string | null = null;
  private relay: RelayTransport | null = null;
  private roomBridge: RoomControlBridge | null = null;
  private deferredRelayTimer: ReturnType<typeof setTimeout> | null = null;
  private channel: BroadcastChannel | null = null;
  private destroyed = false;

  // Host state
  private hostSigningKeyPair: HostSigningKeyPair | null = null;
  private hostSeq = 0;
  private pendingMap = new Map<string, JoinRequest>();
  private approvedMap = new Map<string, ApprovedMember>();
  private revokedGuestIds = new Set<string>();
  private revokedPubKeys = new Set<string>();
  private autoApproveRole: GuestRole | null = null;
  private lastApproveEnvelopes = new Map<string, { requestId: string; envelope: ControlMessage }>();
  private approveRetryTimers = new Set<ReturnType<typeof setTimeout>>();

  // Guest state
  private pinnedHostFingerprint: string | null = null;
  private lastHostSeq = 0;
  private guestKeyPairPromise: Promise<EcdhKeyPair> | null = null;
  private activeRequestId: string | null = null;
  private knockRetryTimer: ReturnType<typeof setInterval> | null = null;
  private isWaiting = false;
  private ctrlUsedMqttFallback = false;

  private readonly onHostReady?: (keyPair: HostSigningKeyPair) => void;
  private readonly onHostSeqChange?: (seq: number) => void;
  private readonly onSasCodeReady?: (sasCode: string) => void;
  private readonly onPendingChange?: (requests: JoinRequest[]) => void;
  private readonly onApprovedMembersChange?: (members: ApprovedMember[]) => void;
  private readonly onGuestGranted?: (payload: ApprovedSecretPayload) => void;
  private readonly onGuestDenied?: () => void;
  private readonly onGuestRoleChanged?: (role: GuestRole) => void;
  private readonly onGuestRekeyed?: (roomKeyB64: string) => void;
  private readonly onGuestRevoked?: () => void;
  private readonly onRoomClosed?: () => void;
  private readonly getRoomKeyB64?: () => string | null;
  private readonly getBootstrapPreview?: () => RoomBootstrapPreview | null;

  constructor(options: AccessControllerOptions) {
    this.roomId = options.roomId;
    this.isHost = options.isHost;
    this.guestId = options.guestId ?? `g-${randomId(9)}`;
    this.userName = sanitizeDisplayName(options.userName);
    this.userColor = sanitizeHexColor(options.userColor);
    this.networkEnabled = options.enableNetwork !== false;
    this.deferNetworkWhenGranted = options.deferNetworkWhenGranted === true;
    this.deferredRelayTimeoutMs = options.deferredRelayTimeoutMs ?? 5000;
    this.createRelayFn = options.createRelay ?? createRelayTransport;
    this.roomBridge = options.roomBridge ?? null;
    this.syncMode = options.syncMode ?? 'p2p';
    this.senderId = (randomUint32() % 0x7ffffffe) + 1;
    this.hostSigningKeyPair = options.hostSigningKeyPair ?? null;
    this.hostSeq =
      typeof options.initialHostSeq === 'number' &&
      Number.isInteger(options.initialHostSeq) &&
      options.initialHostSeq > 0
        ? options.initialHostSeq
        : 0;
    this.pinnedHostFingerprint = options.pinnedHostFingerprint ?? null;
    this.autoApproveRole = options.initialAutoApproveRole ?? null;
    this.onHostSeqChange = options.onHostSeqChange;

    if (options.initialApprovedMembers) {
      for (const m of options.initialApprovedMembers) {
        this.approvedMap.set(m.guestId, m);
      }
    }

    this.onHostReady = options.onHostReady;
    this.onSasCodeReady = options.onSasCodeReady;
    this.onPendingChange = options.onPendingChange;
    this.onApprovedMembersChange = options.onApprovedMembersChange;
    this.onGuestGranted = options.onGuestGranted;
    this.onGuestDenied = options.onGuestDenied;
    this.onGuestRoleChanged = options.onGuestRoleChanged;
    this.onGuestRekeyed = options.onGuestRekeyed;
    this.onGuestRevoked = options.onGuestRevoked;
    this.onRoomClosed = options.onRoomClosed;
    this.getRoomKeyB64 = options.getRoomKeyB64;
    this.getBootstrapPreview = options.getBootstrapPreview;

    this.setupBroadcastChannel();

    this.ready = this.initAsync(options.enableNetwork !== false);
  }

  private async initAsync(enableNetwork: boolean): Promise<void> {
    if (this.isHost) {
      if (!this.hostSigningKeyPair) {
        this.hostSigningKeyPair = await generateHostSigningKeyPair();
      }
      if (this.destroyed) return;
      this.onHostReady?.(this.hostSigningKeyPair);
      if (this.approvedMap.size > 0) {
        this.emitApproved();
      }
    }

    if (this.destroyed) return;

    if (enableNetwork) {
      const opaqueTopic = await deriveOpaqueTopic('ctrl', this.roomId, 'v1-ctrl');
      if (this.destroyed) return;
      this.opaqueControlTopic = opaqueTopic;
      if (this.deferNetworkWhenGranted && !this.isHost && !this.isWaiting) {
        // Already-granted guests receive in-room control directives (role-update, rekey,
        // revoked, room-closed) directly over the connected room P2P DataChannel.
        // Only open a standby ctrl relay if no room P2P peers appear within 5s (e.g. offline room-closed).
        if (typeof setTimeout !== 'undefined') {
          this.deferredRelayTimer = setTimeout(() => {
            this.deferredRelayTimer = null;
            if (
              !this.destroyed &&
              !this.relay &&
              this.opaqueControlTopic &&
              !this.roomBridge?.hasRoomP2pPeers()
            ) {
              this.setupNetworkRelay(this.opaqueControlTopic);
            }
          }, this.deferredRelayTimeoutMs);
        }
      } else {
        this.setupNetworkRelay(opaqueTopic);
      }
    }
  }

  attachRoomControlBridge(bridge: RoomControlBridge | null): void {
    this.roomBridge = bridge;
  }

  handleIncomingControlBytes(payload: Uint8Array): void {
    if (this.destroyed) return;
    const msg = decodeControlMessage(payload);
    if (msg) {
      void this.handleControlMessage(msg);
    }
  }

  setSyncMode(mode: SyncTransportMode): void {
    if (this.destroyed || this.syncMode === mode) return;
    this.syncMode = mode;
    if (this.networkEnabled && this.opaqueControlTopic && this.relay) {
      this.setupNetworkRelay(this.opaqueControlTopic);
    }
  }

  reconnectRelay(): void {
    if (this.destroyed || !this.networkEnabled || !this.opaqueControlTopic || !this.relay) return;
    this.setupNetworkRelay(this.opaqueControlTopic);
  }

  getHostFingerprint(): string | null {
    return this.isHost
      ? this.hostSigningKeyPair?.fingerprint ?? null
      : this.pinnedHostFingerprint;
  }

  /** Returns true if the control channel fell back to MQTT (WebRTC ICE failed on this path). */
  didUseMqttFallback(): boolean {
    return this.ctrlUsedMqttFallback;
  }

  async getGuestSasCode(): Promise<string | null> {
    if (this.isHost || !this.pinnedHostFingerprint) return null;
    const pair = await this.getGuestKeyPair();
    return computeSasCode(this.pinnedHostFingerprint, pair.publicJwk, this.roomId);
  }

  private setupBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const ch = new BroadcastChannel(`coding-pages:ctrl:${this.roomId}`);
      this.channel = ch;
      ch.onmessage = (event: MessageEvent<Uint8Array>) => {
        if (this.destroyed || !(event.data instanceof Uint8Array)) return;
        const msg = decodeControlMessage(event.data);
        if (msg) void this.handleControlMessage(msg);
      };
    } catch {
      // ignore
    }
  }

  private setupNetworkRelay(topic: string): void {
    if (this.deferredRelayTimer) {
      clearTimeout(this.deferredRelayTimer);
      this.deferredRelayTimer = null;
    }
    if (this.relay) {
      this.relay.destroy();
      this.relay = null;
    }
    // P2P-first control channel:
    //  - In default `p2p` mode, uses our dedicated Cloudflare Worker signaling to open a direct
    //    WebRTC P2P DataChannel between Host and knocking Guest (zero public MQTT traffic!).
    //  - Automatically falls back to MQTT WSS only if the Worker is unreachable, ICE/UDP is
    //    blocked by a strict firewall, or no P2P peer joins within the fallback timeout.
    //  - `deferRetainedSubscribe: true` ensures public MQTT is NOT opened at t=0 when P2P succeeds.
    this.relay = this.createRelayFn({
      mode: this.syncMode,
      topic,
      retainedTopic: `${topic}/cmd`,
      deferRetainedSubscribe: true,
      webrtcTimeoutMs: 1_800,
      fallbackTimeoutMs: this.isHost ? 4_500 : 1_800,
      shouldSkipStandbyMqtt: () =>
        this.isHost && this.autoApproveRole !== null && Boolean(this.roomBridge?.hasRoomP2pPeers()),
      senderId: this.senderId,
      onTransportChange: (active) => {
        if (!this.destroyed) {
          this.ctrlUsedMqttFallback = active === 'mqtt' || active === 'p2p+mqtt';
        }
      },
      onConnected: () => {
        if (!this.destroyed && !this.isHost && this.isWaiting) {
          void this.publishKnock();
        }
      },
      onPeerConnected: () => {
        if (!this.destroyed && !this.isHost && this.isWaiting) {
          void this.publishKnock();
        }
      },
      onMessage: (payload) => {
        if (this.destroyed) return;
        const msg = decodeControlMessage(payload);
        if (msg) void this.handleControlMessage(msg);
      },
      onRetainedMessage: (payload) => {
        if (this.destroyed) return;
        const msg = decodeControlMessage(payload);
        if (msg && msg.type === 'room-closed') {
          void this.handleControlMessage(msg);
        }
      },
    });
  }

  private async sendAsync(msg: ControlMessage): Promise<void> {
    if (this.destroyed) return;
    const encoded = encodeControlMessage(msg);
    if (this.channel) {
      try {
        this.channel.postMessage(encoded);
      } catch {
        // ignore
      }
    }

    // Tier 1: Prefer already-connected E2EE room WebRTC P2P DataChannel for in-room directives
    // (`role-update`, `rekey`, `revoked`, `room-closed`) so active sessions never touch public MQTT!
    const isInRoomDirective =
      msg.type === 'role-update' ||
      msg.type === 'rekey' ||
      msg.type === 'revoked' ||
      msg.type === 'room-closed';
    if (isInRoomDirective && this.roomBridge) {
      const deliveredOverRoomP2p = await this.roomBridge.sendOverRoomP2p(encoded);
      if (this.destroyed) return;
      if (deliveredOverRoomP2p && msg.type !== 'room-closed') {
        if (this.relay?.hasP2pPeer) {
          this.relay.publish(encoded);
        }
        return;
      }
    }

    // Tier 2: AccessController's own P2P-first control relay (CF Worker WebRTC -> MQTT fallback)
    this.relay?.publish(encoded);
  }

  private send(msg: ControlMessage): void {
    void this.sendAsync(msg);
  }

  private async signHostMessage(unsigned: UnsignedHostMessage): Promise<ControlMessage | null> {
    await this.ready;
    if (this.destroyed || !this.hostSigningKeyPair) return null;
    const canonical = canonicalHostPayload(this.roomId, unsigned);
    const sig = await signCanonicalString(this.hostSigningKeyPair.privateKey, canonical);
    if (this.destroyed) return null;
    return {
      ...unsigned,
      hostPubJwk: this.hostSigningKeyPair.publicJwk,
      sig,
    } as ControlMessage;
  }

  private async signAndSendHostMessage(unsigned: UnsignedHostMessage): Promise<ControlMessage | null> {
    const signed = await this.signHostMessage(unsigned);
    if (!signed) return null;
    await this.sendAsync(signed);
    return signed;
  }

  private async verifyHostMessage(
    msg: Extract<ControlMessage, { hostPubJwk: JsonWebKey }>,
  ): Promise<boolean> {
    const incomingFp = await computeKeyFingerprint(msg.hostPubJwk);

    // Pinning check: if invite link carried #h=<hostFingerprint>, reject any other host key
    if (this.pinnedHostFingerprint && incomingFp !== this.pinnedHostFingerprint) {
      return false;
    }

    const unsigned = { ...msg } as Record<string, unknown>;
    delete unsigned.hostPubJwk;
    delete unsigned.sig;

    const canonical = canonicalHostPayload(this.roomId, unsigned as UnsignedHostMessage);
    const validSig = await verifyCanonicalString(msg.hostPubJwk, canonical, msg.sig);
    if (!validSig) return false;

    // Monotonic sequence check blocks replayed host control messages
    if (msg.seq <= this.lastHostSeq) return false;
    this.lastHostSeq = msg.seq;

    if (!this.pinnedHostFingerprint) {
      this.pinnedHostFingerprint = incomingFp;
    }
    return true;
  }

  private pruneExpiredPending(): void {
    const cutoff = Date.now() - PENDING_TTL_MS;
    let changed = false;
    for (const [id, req] of this.pendingMap) {
      if (req.requestedAt < cutoff) {
        this.pendingMap.delete(id);
        changed = true;
      }
    }
    if (changed) {
      this.emitPending();
    }
  }

  private async handleControlMessage(msg: ControlMessage): Promise<void> {
    if (this.destroyed) return;

    if (this.isHost) {
      if (msg.type !== 'knock') return;
      await this.ready;
      if (this.destroyed || !this.hostSigningKeyPair) return;

      this.pruneExpiredPending();

      // Security [C-2] & Spec bug #3: NEVER mutate approvedMap on an unauthenticated knock.
      // Reject key-substitution spoofing; if the EXACT same approved guest keypair retries its
      // knock (e.g. initial approve packet dropped, guest clicked "Resend request" generating a
      // new requestId, or host reloaded with an empty envelope cache), re-send or re-issue a
      // signed approve using the already-approved role and keypair.
      const existingApproved = this.approvedMap.get(msg.guestId);
      if (existingApproved) {
        if (samePublicKey(existingApproved.guestPubJwk, msg.guestPubJwk)) {
          const cached = this.lastApproveEnvelopes.get(msg.guestId);
          if (cached && cached.requestId === msg.requestId) {
            this.send(cached.envelope);
          } else {
            const keyB64 = this.getRoomKeyB64?.();
            if (keyB64) {
              void this.reissueApproveForMember(existingApproved, msg.requestId, keyB64);
            }
          }
        }
        return;
      }

      // Security [C-1]: Never allow an attacker to overwrite a pending guest's public key
      const existingPending = this.pendingMap.get(msg.guestId);
      if (existingPending && !samePublicKey(existingPending.guestPubJwk, msg.guestPubJwk)) {
        return;
      }

      // Security [H-2]: Enforce max pending queue capacity
      if (!existingPending && this.pendingMap.size >= MAX_PENDING_REQUESTS) {
        return;
      }

      const sasCode = await computeSasCode(
        this.hostSigningKeyPair.fingerprint,
        msg.guestPubJwk,
        this.roomId,
      );
      if (this.destroyed) return;

      this.pendingMap.set(msg.guestId, {
        requestId: msg.requestId,
        guestId: msg.guestId,
        name: msg.name,
        color: msg.color,
        guestPubJwk: msg.guestPubJwk,
        sasCode,
        requestedAt: Date.now(),
      });

      // Anyone-with-link mode (Anyone Edit / Anyone View): automatically admit non-revoked
      // knockers who know the roomId (even when #k= was stripped from ?room=...),
      // while keeping explicitly revoked guests blocked in the manual approval queue.
      if (
        this.autoApproveRole &&
        !this.revokedGuestIds.has(msg.guestId) &&
        !this.revokedPubKeys.has(publicKeyIdentity(msg.guestPubJwk))
      ) {
        const keyB64 = this.getRoomKeyB64?.();
        if (keyB64) {
          void this.approveRequest(msg.guestId, this.autoApproveRole, keyB64);
          return;
        }
      }

      this.emitPending();
      return;
    }

    // Guest handlers — all host messages MUST pass ECDSA signature + fingerprint + seq verification
    if (msg.type === 'knock') return;

    // Room-wide session deletion signal from Host (broadcast to all guests/clients)
    if (msg.type === 'room-closed') {
      if (!this.pinnedHostFingerprint) {
        const localKey = this.getRoomKeyB64?.();
        if (!localKey || !msg.closeProof) return;
        const expectedProof = await computeRoomCloseProof(this.roomId, localKey);
        if (msg.closeProof !== expectedProof || this.destroyed) return;
      }
      const authentic = await this.verifyHostMessage(msg);
      if (!authentic || this.destroyed) return;
      this.stopKnocking();
      this.onRoomClosed?.();
      return;
    }

    if (msg.targetGuestId !== this.guestId) return;

    const authentic = await this.verifyHostMessage(msg);
    if (!authentic || this.destroyed) return;

    if (msg.type === 'approve') {
      if (!this.isWaiting || msg.requestId !== this.activeRequestId) return;
      const pair = await this.getGuestKeyPair();
      const aad = `approve|${this.roomId}|${this.guestId}|${msg.requestId}`;
      const secret = await unwrapSecretFromPeer<ApprovedSecretPayload>(
        pair.privateKey,
        msg.wrapped,
        aad,
      );
      if (!secret || typeof secret.roomKeyB64 !== 'string') return;
      if (secret.role !== 'editor' && secret.role !== 'viewer') return;
      const cleanBootstrap = sanitizeApprovedBootstrap(secret.bootstrap);
      this.stopKnocking();
      this.onGuestGranted?.({
        roomKeyB64: secret.roomKeyB64,
        role: secret.role,
        ...(cleanBootstrap ? { bootstrap: cleanBootstrap } : {}),
      });
      return;
    }

    if (msg.type === 'deny') {
      if (!this.isWaiting || msg.requestId !== this.activeRequestId) return;
      this.stopKnocking();
      this.onGuestDenied?.();
      return;
    }

    if (msg.type === 'rekey') {
      const pair = await this.getGuestKeyPair();
      const aad = `rekey|${this.roomId}|${this.guestId}|${msg.seq}`;
      const secret = await unwrapSecretFromPeer<ApprovedSecretPayload>(
        pair.privateKey,
        msg.wrapped,
        aad,
      );
      if (secret?.roomKeyB64) {
        this.onGuestRekeyed?.(secret.roomKeyB64);
      }
      return;
    }

    if (msg.type === 'role-update') {
      this.onGuestRoleChanged?.(msg.role);
      return;
    }

    if (msg.type === 'revoked') {
      this.stopKnocking();
      this.onGuestRevoked?.();
    }
  }

  private getGuestKeyPair(): Promise<EcdhKeyPair> {
    if (!this.guestKeyPairPromise) {
      this.guestKeyPairPromise = generateEcdhKeyPair();
    }
    return this.guestKeyPairPromise;
  }

  // --- Guest actions ---

  async startKnocking(displayName?: string): Promise<void> {
    if (this.isHost || this.destroyed) return;
    await this.ready;
    if (this.destroyed) return;
    if (displayName) this.userName = sanitizeDisplayName(displayName);
    this.isWaiting = true;
    this.activeRequestId = `req-${randomId(9)}`;

    // Ensure network control relay is active if it was deferred while granted
    if (this.networkEnabled && this.opaqueControlTopic && !this.relay) {
      this.setupNetworkRelay(this.opaqueControlTopic);
    }

    const sas = await this.getGuestSasCode();
    if (sas && !this.destroyed) {
      this.onSasCodeReady?.(sas);
    }

    await this.publishKnock();

    if (this.knockRetryTimer) clearInterval(this.knockRetryTimer);
    this.knockRetryTimer = setInterval(() => {
      if (!this.destroyed && this.isWaiting) {
        void this.publishKnock();
      }
    }, 1800);
  }

  private async publishKnock(): Promise<void> {
    if (!this.activeRequestId || this.destroyed) return;
    const pair = await this.getGuestKeyPair();
    const localKey = this.getRoomKeyB64?.();
    const keyProof = localKey
      ? await computeKnockKeyProof(this.roomId, this.guestId, this.activeRequestId, localKey)
      : undefined;
    if (this.destroyed || !this.activeRequestId) return;
    this.send({
      type: 'knock',
      requestId: this.activeRequestId,
      guestId: this.guestId,
      name: this.userName,
      color: this.userColor,
      guestPubJwk: pair.publicJwk,
      ...(keyProof ? { keyProof } : {}),
    });
  }

  stopKnocking(): void {
    this.isWaiting = false;
    if (this.knockRetryTimer) {
      clearInterval(this.knockRetryTimer);
      this.knockRetryTimer = null;
    }
  }

  // --- Host actions ---

  private nextHostSeq(): number {
    const next = Math.max(this.hostSeq + 1, Date.now());
    this.hostSeq = next;
    this.onHostSeqChange?.(next);
    return next;
  }

  /**
   * Configures automatic approval in Anyone-with-link modes (Anyone Edit / Anyone View).
   * Admits all non-revoked guests currently waiting in the pending queue as well as future
   * knockers who know the roomId (even without #k=), while keeping explicitly
   * revoked guests gated in the manual approval queue.
   */
  setAutoApprove(role: GuestRole | null, roomKeyB64?: string | null): number {
    if (!this.isHost) return 0;
    this.autoApproveRole = role;
    if (!role) return 0;
    const keyB64 = roomKeyB64 ?? this.getRoomKeyB64?.();
    if (!keyB64) return 0;
    let admittedCount = 0;
    for (const [guestId, req] of Array.from(this.pendingMap.entries())) {
      if (
        this.revokedGuestIds.has(guestId) ||
        this.revokedPubKeys.has(publicKeyIdentity(req.guestPubJwk))
      ) {
        continue;
      }
      admittedCount += 1;
      void this.approveRequest(guestId, role, keyB64);
    }
    return admittedCount;
  }

  private async wrapApproveSecret(
    guestPubJwk: JsonWebKey,
    roomKeyB64: string,
    role: GuestRole,
    aad: string,
    bootstrap?: RoomBootstrapPreview,
  ): Promise<WrappedSecret> {
    const initial = await wrapSecretForPeer<ApprovedSecretPayload>(
      guestPubJwk,
      { roomKeyB64, role, ...(bootstrap ? { bootstrap } : {}) },
      aad,
    );
    if (!bootstrap || initial.cipherB64.length <= MAX_APPROVE_COMPAT_CIPHER_B64_LEN) {
      return initial;
    }

    // Shrink bootstrap preview to stay safely within MAX_APPROVE_COMPAT_CIPHER_B64_LEN
    // (including JSON escaping & UTF-8 multibyte expansion) so approve is never dropped.
    const ratio = Math.max(
      0.2,
      (MAX_APPROVE_COMPAT_CIPHER_B64_LEN - 512) / initial.cipherB64.length,
    );
    const maxChars = Math.max(1, Math.floor(bootstrap.code.length * ratio));
    let trimmed = bootstrap.code.slice(0, maxChars);
    const lastNl = trimmed.lastIndexOf('\n');
    if (lastNl >= Math.floor(maxChars * 0.5)) {
      trimmed = trimmed.slice(0, lastNl);
    }
    if (trimmed.length > 0) {
      const compact = await wrapSecretForPeer<ApprovedSecretPayload>(
        guestPubJwk,
        {
          roomKeyB64,
          role,
          bootstrap: { ...bootstrap, code: trimmed, truncated: true },
        },
        aad,
      );
      if (compact.cipherB64.length <= MAX_APPROVE_COMPAT_CIPHER_B64_LEN) {
        return compact;
      }
    }

    return wrapSecretForPeer<ApprovedSecretPayload>(guestPubJwk, { roomKeyB64, role }, aad);
  }

  private async reissueApproveForMember(
    member: ApprovedMember,
    requestId: string,
    roomKeyB64: string,
  ): Promise<void> {
    if (!this.isHost || this.destroyed) return;
    const bootstrap = sanitizeApprovedBootstrap(this.getBootstrapPreview?.());
    const aad = `approve|${this.roomId}|${member.guestId}|${requestId}`;
    const wrapped = await this.wrapApproveSecret(
      member.guestPubJwk,
      roomKeyB64,
      member.role,
      aad,
      bootstrap,
    );
    if (this.destroyed) return;
    const current = this.approvedMap.get(member.guestId);
    if (!current || !samePublicKey(current.guestPubJwk, member.guestPubJwk)) return;

    const seq = this.nextHostSeq();
    const signedApprove = await this.signAndSendHostMessage({
      type: 'approve',
      seq,
      requestId,
      targetGuestId: member.guestId,
      wrapped,
    });
    if (signedApprove && !this.destroyed) {
      this.lastApproveEnvelopes.set(member.guestId, {
        requestId,
        envelope: signedApprove,
      });
    }
  }

  async approveRequest(
    guestId: string,
    role: GuestRole,
    roomKeyB64: string,
  ): Promise<boolean> {
    if (!this.isHost) return false;
    const req = this.pendingMap.get(guestId);
    if (!req) return false;
    this.pendingMap.delete(guestId);

    const bootstrap = sanitizeApprovedBootstrap(this.getBootstrapPreview?.());
    const aad = `approve|${this.roomId}|${req.guestId}|${req.requestId}`;
    const wrapped = await this.wrapApproveSecret(
      req.guestPubJwk,
      roomKeyB64,
      role,
      aad,
      bootstrap,
    );
    if (this.destroyed) return false;

    this.revokedGuestIds.delete(guestId);
    this.revokedPubKeys.delete(publicKeyIdentity(req.guestPubJwk));
    this.approvedMap.set(guestId, {
      guestId: req.guestId,
      name: req.name,
      color: req.color,
      role,
      guestPubJwk: req.guestPubJwk,
      approvedAt: Date.now(),
    });

    const seq = this.nextHostSeq();
    const signedApprove = await this.signAndSendHostMessage({
      type: 'approve',
      seq,
      requestId: req.requestId,
      targetGuestId: req.guestId,
      wrapped,
    });

    if (signedApprove && !this.destroyed) {
      this.lastApproveEnvelopes.set(req.guestId, {
        requestId: req.requestId,
        envelope: signedApprove,
      });
      if (typeof setTimeout !== 'undefined') {
        const timer = setTimeout(() => {
          this.approveRetryTimers.delete(timer);
          if (!this.destroyed && this.approvedMap.has(req.guestId)) {
            this.send(signedApprove);
          }
        }, 600);
        this.approveRetryTimers.add(timer);
      }
    }

    this.emitPending();
    this.emitApproved();
    return true;
  }

  denyRequest(guestId: string): boolean {
    if (!this.isHost) return false;
    const req = this.pendingMap.get(guestId);
    if (!req) return false;

    this.pendingMap.delete(guestId);
    const seq = this.nextHostSeq();
    void this.signAndSendHostMessage({
      type: 'deny',
      seq,
      requestId: req.requestId,
      targetGuestId: req.guestId,
    });
    this.emitPending();
    return true;
  }

  updateMemberRole(guestId: string, role: GuestRole): boolean {
    if (!this.isHost) return false;
    const member = this.approvedMap.get(guestId);
    if (!member) return false;
    this.approvedMap.set(guestId, { ...member, role });
    const seq = this.nextHostSeq();
    void this.signAndSendHostMessage({
      type: 'role-update',
      seq,
      targetGuestId: guestId,
      role,
    });
    this.emitApproved();
    return true;
  }

  async revokeMemberAndRekey(guestId: string, newRoomKeyB64: string): Promise<boolean> {
    if (!this.isHost) return false;
    const member = this.approvedMap.get(guestId);
    if (!member) return false;

    this.revokedGuestIds.add(guestId);
    this.revokedPubKeys.add(publicKeyIdentity(member.guestPubJwk));
    this.approvedMap.delete(guestId);
    this.lastApproveEnvelopes.delete(guestId);
    const seq = this.nextHostSeq();
    await this.signAndSendHostMessage({
      type: 'revoked',
      seq,
      targetGuestId: guestId,
    });

    // Re-wrap the rotated room key for every remaining approved member
    await this.distributeNewKeyToApproved(newRoomKeyB64);
    this.emitApproved();
    return true;
  }

  async distributeNewKeyToApproved(newRoomKeyB64: string): Promise<void> {
    if (!this.isHost) return;
    for (const member of this.approvedMap.values()) {
      const seq = this.nextHostSeq();
      const aad = `rekey|${this.roomId}|${member.guestId}|${seq}`;
      const wrapped = await wrapSecretForPeer<ApprovedSecretPayload>(
        member.guestPubJwk,
        { roomKeyB64: newRoomKeyB64, role: member.role },
        aad,
      );
      await this.signAndSendHostMessage({
        type: 'rekey',
        seq,
        targetGuestId: member.guestId,
        wrapped,
      });
    }
  }

  async broadcastRoomClosed(roomKeyB64?: string | null): Promise<void> {
    if (!this.isHost || this.destroyed) return;
    await this.ready;
    if (this.destroyed || !this.hostSigningKeyPair) return;

    const closeProof = roomKeyB64
      ? await computeRoomCloseProof(this.roomId, roomKeyB64)
      : undefined;
    const seq = this.nextHostSeq();
    const signed = await this.signAndSendHostMessage({
      type: 'room-closed',
      seq,
      closeProof,
    });
    if (signed) {
      this.relay?.publishRetained?.(encodeControlMessage(signed));
    }
  }

  getApprovedMembers(): ApprovedMember[] {
    return Array.from(this.approvedMap.values());
  }

  private emitPending(): void {
    this.onPendingChange?.(Array.from(this.pendingMap.values()));
  }

  private emitApproved(): void {
    this.onApprovedMembersChange?.(Array.from(this.approvedMap.values()));
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopKnocking();
    if (this.deferredRelayTimer) {
      clearTimeout(this.deferredRelayTimer);
      this.deferredRelayTimer = null;
    }
    for (const timer of this.approveRetryTimers) {
      clearTimeout(timer);
    }
    this.approveRetryTimers.clear();
    this.lastApproveEnvelopes.clear();
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
    if (this.relay) {
      this.relay.destroy();
      this.relay = null;
    }
    this.roomBridge = null;
  }
}

/**
 * Broadcasts a signed `room-closed` signal for a saved room that is NOT currently open
 * in this tab (e.g. deleted by its Host from the Room Switcher or Saved Sessions list).
 */
export async function broadcastRoomClosedForSavedRoom(
  roomId: string,
  record: HostRoomRecord,
  options?: { enableNetwork?: boolean; timeoutMs?: number; syncMode?: SyncTransportMode },
): Promise<void> {
  const signingPair =
    record.hostSigningPublicJwk && record.hostSigningPrivateJwk
      ? await importHostSigningKeyPair(record.hostSigningPublicJwk, record.hostSigningPrivateJwk)
      : await generateHostSigningKeyPair();
  if (!signingPair) return;

  const closeProof = record.roomKeyB64
    ? await computeRoomCloseProof(roomId, record.roomKeyB64)
    : undefined;
  const unsigned: UnsignedHostMessage = {
    type: 'room-closed',
    seq: Date.now(),
    closeProof,
  };
  const sig = await signCanonicalString(
    signingPair.privateKey,
    canonicalHostPayload(roomId, unsigned),
  );
  const encoded = encodeControlMessage({
    ...unsigned,
    hostPubJwk: signingPair.publicJwk,
    sig,
  });

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(`coding-pages:ctrl:${roomId}`);
      ch.postMessage(encoded);
      ch.close();
    } catch {
      // ignore
    }
  }

  if (options?.enableNetwork === false) return;

  const topic = await deriveOpaqueTopic('ctrl', roomId, 'v1-ctrl');
  const senderId = (randomUint32() % 0x7ffffffe) + 1;
  await new Promise<void>((resolve) => {
    let settled = false;
    let relay: RelayTransport | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      relay?.destroy();
      resolve();
    };
    const timer = setTimeout(finish, options?.timeoutMs ?? 1200);
    relay = createRelayTransport({
      mode: options?.syncMode ?? 'p2p',
      topic,
      retainedTopic: `${topic}/cmd`,
      deferRetainedSubscribe: true,
      senderId,
      onConnected: () => {
        relay?.publish(encoded);
        relay?.publishRetained?.(encoded);
        setTimeout(finish, 180);
      },
      onPeerConnected: () => {
        relay?.publish(encoded);
      },
      onMessage: () => {
        // write-only one-shot broadcast
      },
    });
  });
}
