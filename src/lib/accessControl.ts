import {
  generateEcdhKeyPair,
  unwrapSecretFromPeer,
  wrapSecretForPeer,
  type EcdhKeyPair,
  type WrappedSecret,
} from './crypto';
import { MqttRelayTransport } from './mqttTransport';
import type { AccessMode, ApprovedMember, GuestRole, JoinRequest } from '@/types';

const CTRL_TOPIC_PREFIX = 'coding-pages/v1/ctrl/';
const HOST_STORAGE_PREFIX = 'coding-pages:host:';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface HostRoomRecord {
  roomKeyB64: string;
  accessMode: AccessMode;
}

export function saveHostRoomRecord(roomId: string, record: HostRoomRecord): void {
  try {
    localStorage.setItem(`${HOST_STORAGE_PREFIX}${roomId}`, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

export function loadHostRoomRecord(roomId: string): HostRoomRecord | null {
  try {
    const raw = localStorage.getItem(`${HOST_STORAGE_PREFIX}${roomId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HostRoomRecord>;
    if (
      typeof parsed.roomKeyB64 === 'string' &&
      (parsed.accessMode === 'e2ee-link' || parsed.accessMode === 'approval')
    ) {
      return { roomKeyB64: parsed.roomKeyB64, accessMode: parsed.accessMode };
    }
    return null;
  } catch {
    return null;
  }
}

export type ControlMessage =
  | {
      type: 'knock';
      requestId: string;
      guestId: string;
      name: string;
      color: string;
      guestPubJwk: JsonWebKey;
    }
  | {
      type: 'approve';
      requestId: string;
      targetGuestId: string;
      wrapped: WrappedSecret;
    }
  | {
      type: 'deny';
      requestId: string;
      targetGuestId: string;
    }
  | {
      type: 'rekey';
      targetGuestId: string;
      wrapped: WrappedSecret;
    }
  | {
      type: 'role-update';
      targetGuestId: string;
      role: GuestRole;
    }
  | {
      type: 'revoked';
      targetGuestId: string;
    };

export interface ApprovedSecretPayload {
  roomKeyB64: string;
  role: GuestRole;
}

export function encodeControlMessage(msg: ControlMessage): Uint8Array {
  return textEncoder.encode(JSON.stringify(msg));
}

export function decodeControlMessage(bytes: Uint8Array): ControlMessage | null {
  try {
    const parsed = JSON.parse(textDecoder.decode(bytes)) as Partial<ControlMessage>;
    if (!parsed || typeof parsed.type !== 'string') return null;
    return parsed as ControlMessage;
  } catch {
    return null;
  }
}

export interface AccessControllerOptions {
  roomId: string;
  isHost: boolean;
  guestId?: string;
  userName: string;
  userColor: string;
  enableNetwork?: boolean;
  onPendingChange?: (requests: JoinRequest[]) => void;
  onApprovedMembersChange?: (members: ApprovedMember[]) => void;
  onGuestGranted?: (payload: ApprovedSecretPayload) => void;
  onGuestDenied?: () => void;
  onGuestRoleChanged?: (role: GuestRole) => void;
  onGuestRekeyed?: (roomKeyB64: string) => void;
  onGuestRevoked?: () => void;
}

export class AccessController {
  readonly roomId: string;
  readonly isHost: boolean;
  readonly guestId: string;

  private readonly senderId: number;
  private userName: string;
  private readonly userColor: string;
  private relay: MqttRelayTransport | null = null;
  private channel: BroadcastChannel | null = null;
  private destroyed = false;

  // Host state
  private pendingMap = new Map<string, JoinRequest>();
  private approvedMap = new Map<string, ApprovedMember>();

  // Guest state
  private guestKeyPairPromise: Promise<EcdhKeyPair> | null = null;
  private activeRequestId: string | null = null;
  private knockRetryTimer: ReturnType<typeof setInterval> | null = null;
  private isWaiting = false;

  private readonly onPendingChange?: (requests: JoinRequest[]) => void;
  private readonly onApprovedMembersChange?: (members: ApprovedMember[]) => void;
  private readonly onGuestGranted?: (payload: ApprovedSecretPayload) => void;
  private readonly onGuestDenied?: () => void;
  private readonly onGuestRoleChanged?: (role: GuestRole) => void;
  private readonly onGuestRekeyed?: (roomKeyB64: string) => void;
  private readonly onGuestRevoked?: () => void;

  constructor(options: AccessControllerOptions) {
    this.roomId = options.roomId;
    this.isHost = options.isHost;
    this.guestId = options.guestId ?? `g-${Math.random().toString(36).slice(2, 10)}`;
    this.userName = options.userName;
    this.userColor = options.userColor;
    this.senderId = Math.floor(Math.random() * 0x7fffffff) + 1;

    this.onPendingChange = options.onPendingChange;
    this.onApprovedMembersChange = options.onApprovedMembersChange;
    this.onGuestGranted = options.onGuestGranted;
    this.onGuestDenied = options.onGuestDenied;
    this.onGuestRoleChanged = options.onGuestRoleChanged;
    this.onGuestRekeyed = options.onGuestRekeyed;
    this.onGuestRevoked = options.onGuestRevoked;

    this.setupBroadcastChannel();
    if (options.enableNetwork !== false) {
      this.setupMqttRelay();
    }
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

  private setupMqttRelay(): void {
    this.relay = new MqttRelayTransport({
      topic: `${CTRL_TOPIC_PREFIX}${this.roomId}`,
      senderId: this.senderId,
      onConnected: () => {
        if (!this.destroyed && !this.isHost && this.isWaiting) {
          void this.publishKnock();
        }
      },
      onMessage: (payload) => {
        if (this.destroyed) return;
        const msg = decodeControlMessage(payload);
        if (msg) void this.handleControlMessage(msg);
      },
    });
  }

  private send(msg: ControlMessage): void {
    if (this.destroyed) return;
    const encoded = encodeControlMessage(msg);
    if (this.channel) {
      try {
        this.channel.postMessage(encoded);
      } catch {
        // ignore
      }
    }
    this.relay?.publish(encoded);
  }

  private async handleControlMessage(msg: ControlMessage): Promise<void> {
    if (this.destroyed) return;

    if (this.isHost) {
      if (msg.type === 'knock') {
        // Re-knock from an already-approved member refreshes their latest key
        const existing = this.approvedMap.get(msg.guestId);
        if (existing) {
          this.approvedMap.set(msg.guestId, {
            ...existing,
            name: msg.name,
            guestPubJwk: msg.guestPubJwk,
          });
          this.emitApproved();
        }
        // De-duplicate pending knock per guestId
        this.pendingMap.set(msg.guestId, {
          requestId: msg.requestId,
          guestId: msg.guestId,
          name: msg.name,
          color: msg.color,
          guestPubJwk: msg.guestPubJwk,
          requestedAt: Date.now(),
        });
        this.emitPending();
      }
      return;
    }

    // Guest handlers
    if (msg.type === 'approve' && msg.targetGuestId === this.guestId) {
      const pair = await this.getGuestKeyPair();
      const secret = await unwrapSecretFromPeer<ApprovedSecretPayload>(pair.privateKey, msg.wrapped);
      if (!secret) return;
      this.stopKnocking();
      this.onGuestGranted?.(secret);
      return;
    }

    if (msg.type === 'deny' && msg.targetGuestId === this.guestId) {
      this.stopKnocking();
      this.onGuestDenied?.();
      return;
    }

    if (msg.type === 'rekey' && msg.targetGuestId === this.guestId) {
      const pair = await this.getGuestKeyPair();
      const secret = await unwrapSecretFromPeer<ApprovedSecretPayload>(pair.privateKey, msg.wrapped);
      if (secret?.roomKeyB64) {
        this.onGuestRekeyed?.(secret.roomKeyB64);
      }
      return;
    }

    if (msg.type === 'role-update' && msg.targetGuestId === this.guestId) {
      this.onGuestRoleChanged?.(msg.role);
      return;
    }

    if (msg.type === 'revoked' && msg.targetGuestId === this.guestId) {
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
    if (displayName) this.userName = displayName;
    this.isWaiting = true;
    this.activeRequestId = `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    await this.publishKnock();

    if (this.knockRetryTimer) clearInterval(this.knockRetryTimer);
    this.knockRetryTimer = setInterval(() => {
      if (!this.destroyed && this.isWaiting) {
        void this.publishKnock();
      }
    }, 3500);
  }

  private async publishKnock(): Promise<void> {
    if (!this.activeRequestId || this.destroyed) return;
    const pair = await this.getGuestKeyPair();
    this.send({
      type: 'knock',
      requestId: this.activeRequestId,
      guestId: this.guestId,
      name: this.userName,
      color: this.userColor,
      guestPubJwk: pair.publicJwk,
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

  async approveRequest(
    guestId: string,
    role: GuestRole,
    roomKeyB64: string,
  ): Promise<boolean> {
    if (!this.isHost) return false;
    const req = this.pendingMap.get(guestId);
    if (!req) return false;

    const wrapped = await wrapSecretForPeer<ApprovedSecretPayload>(req.guestPubJwk, {
      roomKeyB64,
      role,
    });

    this.pendingMap.delete(guestId);
    this.approvedMap.set(guestId, {
      guestId: req.guestId,
      name: req.name,
      color: req.color,
      role,
      guestPubJwk: req.guestPubJwk,
      approvedAt: Date.now(),
    });

    this.send({
      type: 'approve',
      requestId: req.requestId,
      targetGuestId: req.guestId,
      wrapped,
    });

    this.emitPending();
    this.emitApproved();
    return true;
  }

  denyRequest(guestId: string): boolean {
    if (!this.isHost) return false;
    const req = this.pendingMap.get(guestId);
    if (!req) return false;

    this.pendingMap.delete(guestId);
    this.send({
      type: 'deny',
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
    this.send({ type: 'role-update', targetGuestId: guestId, role });
    this.emitApproved();
    return true;
  }

  async revokeMemberAndRekey(guestId: string, newRoomKeyB64: string): Promise<boolean> {
    if (!this.isHost) return false;
    if (!this.approvedMap.has(guestId)) return false;

    this.approvedMap.delete(guestId);
    this.send({ type: 'revoked', targetGuestId: guestId });

    // Re-wrap the rotated room key for every remaining approved member
    await this.distributeNewKeyToApproved(newRoomKeyB64);
    this.emitApproved();
    return true;
  }

  async distributeNewKeyToApproved(newRoomKeyB64: string): Promise<void> {
    if (!this.isHost) return;
    for (const member of this.approvedMap.values()) {
      const wrapped = await wrapSecretForPeer<ApprovedSecretPayload>(member.guestPubJwk, {
        roomKeyB64: newRoomKeyB64,
        role: member.role,
      });
      this.send({
        type: 'rekey',
        targetGuestId: member.guestId,
        wrapped,
      });
    }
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
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
    if (this.relay) {
      this.relay.destroy();
      this.relay = null;
    }
  }
}
