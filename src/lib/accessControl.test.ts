import { describe, expect, it } from 'vitest';
import {
  AccessController,
  canonicalHostPayload,
  decodeControlMessage,
  encodeControlMessage,
  type ControlMessage,
} from './accessControl';
import {
  generateEcdhKeyPair,
  generateHostSigningKeyPair,
  generateRoomKeyBase64Url,
  signCanonicalString,
} from './crypto';
import type { ApprovedMember, JoinRequest } from '@/types';

describe('AccessController protocol, ECDSA signing & security defenses', () => {
  it('validates control message schema strictly and rejects malformed or unsigned payloads', async () => {
    const hostPair = await generateHostSigningKeyPair();
    const unsigned = {
      type: 'role-update' as const,
      seq: 1,
      targetGuestId: 'g-123',
      role: 'viewer' as const,
    };
    const sig = await signCanonicalString(
      hostPair.privateKey,
      canonicalHostPayload('room-1', unsigned),
    );
    const msg: ControlMessage = {
      ...unsigned,
      hostPubJwk: hostPair.publicJwk,
      sig,
    };

    const encoded = encodeControlMessage(msg);
    expect(decodeControlMessage(encoded)).toEqual(msg);

    // Unsigned role-update must be rejected by schema validation
    const forgedUnsigned = new TextEncoder().encode(
      JSON.stringify({ type: 'role-update', targetGuestId: 'g-123', role: 'viewer' }),
    );
    expect(decodeControlMessage(forgedUnsigned)).toBeNull();
    expect(decodeControlMessage(new Uint8Array([0xff, 0xfe]))).toBeNull();
  });

  it('completes signed ECDH knock -> SAS match -> host approve -> role update -> revoke & rekey', async () => {
    const roomId = `ctrl-test-${Date.now()}`;
    const initialKey = generateRoomKeyBase64Url();
    const rotatedKey = generateRoomKeyBase64Url();

    let hostPending: JoinRequest[] = [];
    let hostApproved: ApprovedMember[] = [];
    let guestGranted: { roomKeyB64: string; role: string } | null = null;
    let guestRole: string | null = null;
    let guestRevoked = false;
    let guestSas: string | null = null;

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'HostAlice',
      userColor: '#2f81f7',
      enableNetwork: false,
      onPendingChange: (list) => {
        hostPending = list;
      },
      onApprovedMembersChange: (list) => {
        hostApproved = list;
      },
    });
    await host.ready;

    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-bob',
      userName: 'GuestBob',
      userColor: '#3fb950',
      pinnedHostFingerprint: host.getHostFingerprint(),
      enableNetwork: false,
      onSasCodeReady: (sas) => {
        guestSas = sas;
      },
      onGuestGranted: (payload) => {
        guestGranted = payload;
        guestRole = payload.role;
      },
      onGuestRoleChanged: (role) => {
        guestRole = role;
      },
      onGuestRevoked: () => {
        guestRevoked = true;
      },
    });

    // 1. Guest knocks & SAS codes match on both sides
    await guest.startKnocking('GuestBob');
    await new Promise((r) => setTimeout(r, 80));

    expect(hostPending).toHaveLength(1);
    expect(hostPending[0].guestId).toBe('guest-bob');
    expect(hostPending[0].name).toBe('GuestBob');
    expect(guestSas).not.toBeNull();
    expect(hostPending[0].sasCode).toBe(guestSas);

    // 2. Host approves Guest as viewer (ECDH+HKDF wrapped roomKey, ECDSA signed)
    const ok = await host.approveRequest('guest-bob', 'viewer', initialKey);
    expect(ok).toBe(true);
    await new Promise((r) => setTimeout(r, 80));

    expect(hostPending).toHaveLength(0);
    expect(hostApproved).toHaveLength(1);
    expect(guestGranted).toEqual({ roomKeyB64: initialKey, role: 'viewer' });

    // 3. Duplicate knock or attacker knock for already-approved guestId MUST NOT overwrite approvedMap [C-2]
    const attackerPair = await generateEcdhKeyPair();
    const bc = new BroadcastChannel(`coding-pages:ctrl:${roomId}`);
    bc.postMessage(
      encodeControlMessage({
        type: 'knock',
        requestId: 'req-spoof',
        guestId: 'guest-bob',
        name: 'EvilSpoof',
        color: '#ff0000',
        guestPubJwk: attackerPair.publicJwk,
      }),
    );
    await new Promise((r) => setTimeout(r, 60));
    expect(hostPending).toHaveLength(0);
    expect(hostApproved[0].name).toBe('GuestBob');
    expect(hostApproved[0].guestPubJwk.x).not.toBe(attackerPair.publicJwk.x);
    bc.close();

    // 4. Host promotes Guest to editor
    host.updateMemberRole('guest-bob', 'editor');
    await new Promise((r) => setTimeout(r, 50));
    expect(guestRole).toBe('editor');

    // 5. Host revokes Guest & rotates key
    await host.revokeMemberAndRekey('guest-bob', rotatedKey);
    await new Promise((r) => setTimeout(r, 50));
    expect(hostApproved).toHaveLength(0);
    expect(guestRevoked).toBe(true);

    guest.destroy();
    host.destroy();
  });

  it('rejects forged control messages signed by a rogue host key [C-1]', async () => {
    const roomId = `ctrl-forged-${Date.now()}`;
    const realHost = await generateHostSigningKeyPair();
    const rogueHost = await generateHostSigningKeyPair();

    let revoked = false;
    let roleChanged = false;

    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-victim',
      userName: 'Victim',
      userColor: '#2f81f7',
      pinnedHostFingerprint: realHost.fingerprint,
      enableNetwork: false,
      onGuestRevoked: () => {
        revoked = true;
      },
      onGuestRoleChanged: () => {
        roleChanged = true;
      },
    });
    await guest.ready;

    // Rogue host tries to send a signed revoke & role-update
    const bc = new BroadcastChannel(`coding-pages:ctrl:${roomId}`);
    const forgedRevoke = {
      type: 'revoked' as const,
      seq: 1,
      targetGuestId: 'guest-victim',
    };
    const sig = await signCanonicalString(
      rogueHost.privateKey,
      canonicalHostPayload(roomId, forgedRevoke),
    );
    bc.postMessage(
      encodeControlMessage({
        ...forgedRevoke,
        hostPubJwk: rogueHost.publicJwk,
        sig,
      }),
    );

    await new Promise((r) => setTimeout(r, 80));
    expect(revoked).toBe(false);
    expect(roleChanged).toBe(false);

    bc.close();
    guest.destroy();
  });

  it('delivers signed denial cleanly to guest when host clicks Deny', async () => {
    const roomId = `ctrl-deny-${Date.now()}`;
    let denied = false;
    let pendingCount = 0;

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      enableNetwork: false,
      onPendingChange: (list) => {
        pendingCount = list.length;
      },
    });
    await host.ready;

    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-eve',
      userName: 'GuestEve',
      userColor: '#f85149',
      pinnedHostFingerprint: host.getHostFingerprint(),
      enableNetwork: false,
      onGuestDenied: () => {
        denied = true;
      },
    });

    await guest.startKnocking('GuestEve');
    await new Promise((r) => setTimeout(r, 80));
    expect(pendingCount).toBe(1);

    host.denyRequest('guest-eve');
    await new Promise((r) => setTimeout(r, 60));

    expect(pendingCount).toBe(0);
    expect(denied).toBe(true);

    guest.destroy();
    host.destroy();
  });

  it('allows guests arriving without #h= (stripped hash or bare ?room=) to knock and receive signed approval', async () => {
    const roomId = `ctrl-unpinned-${Date.now()}`;
    const roomKey = generateRoomKeyBase64Url();
    let hostPending: JoinRequest[] = [];
    let guestGranted: { roomKeyB64: string; role: string } | null = null;

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      enableNetwork: false,
      onPendingChange: (list) => {
        hostPending = list;
      },
    });
    await host.ready;

    // Guest has pinnedHostFingerprint: null (e.g. opened ?room=id without #h=)
    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-unpinned',
      userName: 'NoHashGuest',
      userColor: '#d29922',
      pinnedHostFingerprint: null,
      enableNetwork: false,
      onGuestGranted: (payload) => {
        guestGranted = payload;
      },
    });

    await guest.startKnocking('NoHashGuest');
    await new Promise((r) => setTimeout(r, 80));

    expect(hostPending).toHaveLength(1);
    expect(hostPending[0].name).toBe('NoHashGuest');

    const ok = await host.approveRequest('guest-unpinned', 'editor', roomKey);
    expect(ok).toBe(true);
    await new Promise((r) => setTimeout(r, 80));

    expect(guestGranted).toEqual({ roomKeyB64: roomKey, role: 'editor' });

    guest.destroy();
    host.destroy();
  });

  it('broadcasts authenticated room-closed to reset both approval and e2ee-link guests while rejecting forged closes', async () => {
    const roomId = `ctrl-close-${Date.now()}`;
    const roomKey = generateRoomKeyBase64Url();

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      enableNetwork: false,
    });
    await host.ready;
    const hostFp = host.getHostFingerprint();
    expect(hostFp).toBeTruthy();

    let approvalGuestClosed = false;
    let e2eeGuestClosed = false;

    const approvalGuest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-approval',
      userName: 'ApprovalGuest',
      userColor: '#3fb950',
      pinnedHostFingerprint: hostFp,
      enableNetwork: false,
      onRoomClosed: () => {
        approvalGuestClosed = true;
      },
    });

    const e2eeGuest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-e2ee',
      userName: 'E2eeGuest',
      userColor: '#d29922',
      pinnedHostFingerprint: null,
      enableNetwork: false,
      getRoomKeyB64: () => roomKey,
      onRoomClosed: () => {
        e2eeGuestClosed = true;
      },
    });

    // 1) Forged attacker without host key AND without roomKey must be rejected by BOTH guests
    const attacker = new AccessController({
      roomId,
      isHost: true,
      userName: 'Attacker',
      userColor: '#f85149',
      enableNetwork: false,
    });
    await attacker.ready;
    await attacker.broadcastRoomClosed('wrong-key');
    await new Promise((r) => setTimeout(r, 80));

    expect(approvalGuestClosed).toBe(false);
    expect(e2eeGuestClosed).toBe(false);

    // 2) Authentic host broadcast resets BOTH approval-mode and e2ee-link guests
    await host.broadcastRoomClosed(roomKey);
    await new Promise((r) => setTimeout(r, 80));

    expect(approvalGuestClosed).toBe(true);
    expect(e2eeGuestClosed).toBe(true);

    attacker.destroy();
    approvalGuest.destroy();
    e2eeGuest.destroy();
    host.destroy();
  });

  it('auto-approves pending and newly knocking guests when Host switches to Anyone Edit / View', async () => {
    const roomId = `auto-approve-${Math.random().toString(36).slice(2, 8)}`;
    const roomKey = generateRoomKeyBase64Url();
    let hostFp = '';

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      enableNetwork: false,
      getRoomKeyB64: () => roomKey,
      onHostReady: (kp) => {
        hostFp = kp.fingerprint;
      },
    });
    await host.ready;

    let guest1Granted: { roomKeyB64: string; role: string } | null = null;
    const guest1 = new AccessController({
      roomId,
      isHost: false,
      userName: 'WaitingGuest',
      userColor: '#3fb950',
      pinnedHostFingerprint: hostFp,
      enableNetwork: false,
      onGuestGranted: (payload) => {
        guest1Granted = payload;
      },
    });
    await guest1.ready;
    await guest1.startKnocking('WaitingGuest');
    await new Promise((r) => setTimeout(r, 80));
    expect(guest1Granted).toBeNull();

    // Host switches to Anyone · Edit -> waiting guest1 is immediately auto-approved!
    host.setAutoApprove('editor', roomKey);
    await new Promise((r) => setTimeout(r, 120));
    expect(guest1Granted).toEqual({ roomKeyB64: roomKey, role: 'editor' });

    // A second guest arriving later on an old approval link is also auto-approved immediately!
    let guest2Granted: { roomKeyB64: string; role: string } | null = null;
    const guest2 = new AccessController({
      roomId,
      isHost: false,
      userName: 'LateGuest',
      userColor: '#a371f7',
      pinnedHostFingerprint: hostFp,
      enableNetwork: false,
      onGuestGranted: (payload) => {
        guest2Granted = payload;
      },
    });
    await guest2.ready;
    await guest2.startKnocking('LateGuest');
    await new Promise((r) => setTimeout(r, 120));
    expect(guest2Granted).toEqual({ roomKeyB64: roomKey, role: 'editor' });

    guest1.destroy();
    guest2.destroy();
    host.destroy();
  });
});
