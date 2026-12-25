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

  it('auto-approves bare ?room= guests in Anyone Edit/View mode while keeping revoked guests and Host Approval mode gated', async () => {
    const roomId = `auto-approve-${Math.random().toString(36).slice(2, 8)}`;
    const initialKey = generateRoomKeyBase64Url();
    const rotatedKey = generateRoomKeyBase64Url();
    let currentKey = initialKey;
    let hostFp = '';
    let pending: JoinRequest[] = [];

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      enableNetwork: false,
      getRoomKeyB64: () => currentKey,
      onHostReady: (kp) => {
        hostFp = kp.fingerprint;
      },
      onPendingChange: (reqs) => {
        pending = reqs;
      },
    });
    await host.ready;

    // 1. In Host Approval mode, a waiting guest stays pending until Host switches to Anyone Edit
    let waitingGranted: { roomKeyB64: string; role: string } | null = null;
    const waitingGuest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-waiting',
      userName: 'WaitingAlice',
      userColor: '#3fb950',
      pinnedHostFingerprint: null,
      enableNetwork: false,
      onGuestGranted: (payload) => {
        waitingGranted = payload;
      },
    });
    await waitingGuest.ready;
    await waitingGuest.startKnocking('WaitingAlice');
    await new Promise((r) => setTimeout(r, 80));
    expect(waitingGranted).toBeNull();
    expect(pending.map((r) => r.guestId)).toEqual(['guest-waiting']);

    // 2. Host switches to Anyone Edit -> already-waiting guest is immediately admitted
    expect(host.setAutoApprove('editor', initialKey)).toBe(1);
    await new Promise((r) => setTimeout(r, 120));
    expect(waitingGranted).toEqual({ roomKeyB64: initialKey, role: 'editor' });
    expect(pending).toHaveLength(0);

    // 3. New guest joining via bare ?room=... (no #k=, no #h=) is auto-approved immediately
    let bareGranted: { roomKeyB64: string; role: string } | null = null;
    const bareGuest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-bare',
      userName: 'BareUrlGuest',
      userColor: '#d29922',
      pinnedHostFingerprint: null,
      enableNetwork: false,
      onGuestGranted: (payload) => {
        bareGranted = payload;
      },
    });
    await bareGuest.ready;
    await bareGuest.startKnocking('BareUrlGuest');
    await new Promise((r) => setTimeout(r, 120));
    expect(bareGranted).toEqual({ roomKeyB64: initialKey, role: 'editor' });

    // 4. Host revokes bareGuest -> re-knocking in Anyone Edit/View mode does NOT auto-approve them
    currentKey = rotatedKey;
    expect(await host.revokeMemberAndRekey('guest-bare', rotatedKey)).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    bareGranted = null;

    await bareGuest.startKnocking('BareUrlGuest');
    await new Promise((r) => setTimeout(r, 120));
    expect(bareGranted).toBeNull();
    expect(pending.map((r) => r.guestId)).toEqual(['guest-bare']);

    // 5. Switching to Anyone View admits a new bare ?room=... guest as viewer, still blocking revoked guest
    expect(host.setAutoApprove('viewer', rotatedKey)).toBe(0);
    let viewerGranted: { roomKeyB64: string; role: string } | null = null;
    const viewerGuest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-viewer',
      userName: 'ViewerGuest',
      userColor: '#a371f7',
      pinnedHostFingerprint: hostFp,
      enableNetwork: false,
      onGuestGranted: (payload) => {
        viewerGranted = payload;
      },
    });
    await viewerGuest.ready;
    await viewerGuest.startKnocking('ViewerGuest');
    await new Promise((r) => setTimeout(r, 120));
    expect(viewerGranted).toEqual({ roomKeyB64: rotatedKey, role: 'viewer' });
    expect(bareGranted).toBeNull();

    // 6. Switching back to Host Approval stops auto-approving new bare ?room=... guests
    host.setAutoApprove(null);
    let gatedGranted: { roomKeyB64: string; role: string } | null = null;
    const gatedGuest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-gated',
      userName: 'GatedGuest',
      userColor: '#f85149',
      pinnedHostFingerprint: null,
      enableNetwork: false,
      onGuestGranted: (payload) => {
        gatedGranted = payload;
      },
    });
    await gatedGuest.ready;
    await gatedGuest.startKnocking('GatedGuest');
    await new Promise((r) => setTimeout(r, 120));
    expect(gatedGranted).toBeNull();
    expect(pending.map((r) => r.guestId)).toEqual(['guest-bare', 'guest-gated']);

    waitingGuest.destroy();
    bareGuest.destroy();
    viewerGuest.destroy();
    gatedGuest.destroy();
    host.destroy();
  });

  it('persists monotonic hostSeq across Host reloads so role-update & revoke still succeed', async () => {
    const roomId = `seq-reload-${Math.random().toString(36).slice(2, 8)}`;
    const roomKey = generateRoomKeyBase64Url();
    const rotatedKey = generateRoomKeyBase64Url();
    let savedPair: Awaited<ReturnType<typeof generateHostSigningKeyPair>> | null = null;
    let savedSeq = 0;

    const host1 = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      enableNetwork: false,
      onHostReady: (kp) => {
        savedPair = kp;
      },
      onHostSeqChange: (seq) => {
        savedSeq = seq;
      },
    });
    await host1.ready;

    let grantedRole = '';
    let revoked = false;
    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-reload-test',
      userName: 'Guest',
      userColor: '#3fb950',
      pinnedHostFingerprint: host1.getHostFingerprint(),
      enableNetwork: false,
      onGuestGranted: (p) => {
        grantedRole = p.role;
      },
      onGuestRoleChanged: (r) => {
        grantedRole = r;
      },
      onGuestRevoked: () => {
        revoked = true;
      },
    });
    await guest.ready;
    await guest.startKnocking('Guest');
    await new Promise((r) => setTimeout(r, 80));

    expect(await host1.approveRequest('guest-reload-test', 'editor', roomKey)).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    expect(grantedRole).toBe('editor');
    expect(savedSeq).toBeGreaterThan(0);

    const approvedBeforeReload = host1.getApprovedMembers();
    host1.destroy();

    // Simulate Host F5 page reload with restored signing keypair + persisted hostSeq
    const host2 = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      hostSigningKeyPair: savedPair,
      initialHostSeq: savedSeq,
      initialApprovedMembers: approvedBeforeReload,
      enableNetwork: false,
      onHostSeqChange: (seq) => {
        savedSeq = seq;
      },
    });
    await host2.ready;

    expect(host2.updateMemberRole('guest-reload-test', 'viewer')).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    expect(grantedRole).toBe('viewer');

    expect(await host2.revokeMemberAndRekey('guest-reload-test', rotatedKey)).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    expect(revoked).toBe(true);

    guest.destroy();
    host2.destroy();
  });

  it('uses P2P-first Worker signaling by default and routes in-room directives over already-connected room P2P without touching MQTT', async () => {
    const roomId = `ctrl-p2p-first-${Date.now()}`;
    const roomKey = generateRoomKeyBase64Url();
    const rotatedKey = generateRoomKeyBase64Url();

    let hostRelayOptions: { mode: string; deferRetainedSubscribe?: boolean } | null = null;
    let hostRelayPublishCount = 0;
    let guestRelayCreated = 0;
    const roomP2pEnvelopes: Uint8Array[] = [];
    let guestRole: string | null = null;
    let guestRevoked = false;

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      enableNetwork: true,
      createRelay: (opts) => {
        hostRelayOptions = {
          mode: opts.mode,
          deferRetainedSubscribe: opts.deferRetainedSubscribe,
        };
        return {
          isConnected: true,
          hasP2pPeer: false,
          publish: () => {
            hostRelayPublishCount += 1;
          },
          destroy: () => {},
        };
      },
    });
    await host.ready;

    // Default syncMode must be 'p2p' (CF Worker signaling) with deferred MQTT retained subscription
    expect(hostRelayOptions).toEqual({ mode: 'p2p', deferRetainedSubscribe: true });

    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-p2p',
      userName: 'GuestP2P',
      userColor: '#3fb950',
      pinnedHostFingerprint: host.getHostFingerprint(),
      enableNetwork: true,
      deferNetworkWhenGranted: true,
      roomBridge: {
        sendOverRoomP2p: async () => true,
        hasRoomP2pPeers: () => true,
      },
      createRelay: () => {
        guestRelayCreated += 1;
        return { isConnected: true, publish: () => {}, destroy: () => {} };
      },
      onGuestRoleChanged: (r) => {
        guestRole = r;
      },
      onGuestRevoked: () => {
        guestRevoked = true;
      },
    });
    await guest.ready;

    // Granted guest riding on room P2P must NOT open a separate ctrl network relay
    expect(guestRelayCreated).toBe(0);

    // Admit guest via local pair, then attach connected room P2P bridge to Host
    const guestPair = await generateEcdhKeyPair();
    host.handleIncomingControlBytes(
      encodeControlMessage({
        type: 'knock',
        requestId: 'req-p2p-1',
        guestId: 'guest-p2p',
        name: 'GuestP2P',
        color: '#3fb950',
        guestPubJwk: guestPair.publicJwk,
      }),
    );
    await new Promise((r) => setTimeout(r, 40));
    expect(await host.approveRequest('guest-p2p', 'editor', roomKey)).toBe(true);
    const publishesBeforeInRoom = hostRelayPublishCount;

    // Attach already-connected room P2P bridge (delivers in-band MSG_CONTROL to guest)
    host.attachRoomControlBridge({
      sendOverRoomP2p: async (encoded) => {
        roomP2pEnvelopes.push(encoded);
        guest.handleIncomingControlBytes(encoded);
        return true;
      },
      hasRoomP2pPeers: () => true,
    });

    // Role update & revoke must flow purely over already-connected room P2P (0 calls to fallback relay!)
    expect(host.updateMemberRole('guest-p2p', 'viewer')).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    expect(guestRole).toBe('viewer');
    expect(hostRelayPublishCount).toBe(publishesBeforeInRoom);
    expect(roomP2pEnvelopes).toHaveLength(1);

    expect(await host.revokeMemberAndRekey('guest-p2p', rotatedKey)).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    expect(guestRevoked).toBe(true);
    expect(hostRelayPublishCount).toBe(publishesBeforeInRoom);
    expect(roomP2pEnvelopes).toHaveLength(2);

    guest.destroy();
    host.destroy();
  });

  it('falls back to control relay when room P2P is unavailable and wakes deferred relay for offline room-closed', async () => {
    const roomId = `ctrl-fallback-close-${Date.now()}`;
    const roomKey = generateRoomKeyBase64Url();
    let hostRelayPublishes = 0;
    let retainedPayload: Uint8Array | null = null;
    let roomClosedByGuest = false;
    let guestRelayOpened = 0;

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      enableNetwork: true,
      roomBridge: {
        // Simulate room P2P not connected (e.g. corporate firewall)
        sendOverRoomP2p: async () => false,
        hasRoomP2pPeers: () => false,
      },
      createRelay: () => ({
        isConnected: true,
        hasP2pPeer: false,
        publish: () => {
          hostRelayPublishes += 1;
        },
        publishRetained: (payload) => {
          retainedPayload = payload;
        },
        destroy: () => {},
      }),
    });
    await host.ready;

    // Admit a guest and verify updateMemberRole falls through to control relay when room P2P returns false
    const guestPair = await generateEcdhKeyPair();
    host.handleIncomingControlBytes(
      encodeControlMessage({
        type: 'knock',
        requestId: 'req-fb-1',
        guestId: 'guest-fb',
        name: 'FirewallGuest',
        color: '#d29922',
        guestPubJwk: guestPair.publicJwk,
      }),
    );
    await new Promise((r) => setTimeout(r, 40));
    expect(await host.approveRequest('guest-fb', 'editor', roomKey)).toBe(true);
    const beforeRoleUpdate = hostRelayPublishes;

    expect(host.updateMemberRole('guest-fb', 'viewer')).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    expect(hostRelayPublishes).toBeGreaterThan(beforeRoleUpdate);

    // Host closes room -> publishes signed room-closed retained directive
    await host.broadcastRoomClosed(roomKey);
    expect(retainedPayload).not.toBeNull();

    // Offline guest opens old link with deferNetworkWhenGranted=true and 0 room P2P peers
    const offlineGuest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-offline',
      userName: 'OfflineGuest',
      userColor: '#a371f7',
      pinnedHostFingerprint: host.getHostFingerprint(),
      getRoomKeyB64: () => roomKey,
      enableNetwork: true,
      deferNetworkWhenGranted: true,
      deferredRelayTimeoutMs: 25,
      roomBridge: {
        sendOverRoomP2p: async () => false,
        hasRoomP2pPeers: () => false,
      },
      createRelay: (opts) => {
        guestRelayOpened += 1;
        if (retainedPayload) {
          setTimeout(() => opts.onRetainedMessage?.(retainedPayload!, 1), 10);
        }
        return { isConnected: true, publish: () => {}, destroy: () => {} };
      },
      onRoomClosed: () => {
        roomClosedByGuest = true;
      },
    });
    await offlineGuest.ready;
    expect(guestRelayOpened).toBe(0);

    await new Promise((r) => setTimeout(r, 90));
    expect(guestRelayOpened).toBe(1);
    expect(roomClosedByGuest).toBe(true);

    offlineGuest.destroy();
    host.destroy();
  });

  it('piggybacks E2EE bootstrap preview inside ECDH-wrapped approve with zero plaintext leaked on wire', async () => {
    const roomId = `bootstrap-approve-${Date.now()}`;
    const roomKey = generateRoomKeyBase64Url();
    const secretContent = '# Secret Bootstrap Doc\n\nZero-wait E2EE preview content!';
    const rawWirePayloads: string[] = [];

    let hostDeliver: ((data: Uint8Array) => void) | null = null;
    let guestDeliver: ((data: Uint8Array) => void) | null = null;

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      initialAutoApproveRole: 'editor',
      getRoomKeyB64: () => roomKey,
      getBootstrapPreview: () => ({
        lang: 'markdown',
        code: secretContent,
        truncated: false,
        filename: 'Secret Bootstrap Doc.md',
      }),
      enableNetwork: true,
      createRelay: (opts) => {
        hostDeliver = (d) => opts.onMessage(d, 2);
        setTimeout(() => opts.onConnected?.('p2p'), 5);
        return {
          isConnected: true,
          publish: (d) => {
            rawWirePayloads.push(new TextDecoder().decode(d));
            setTimeout(() => guestDeliver?.(d), 5);
          },
          destroy: () => {},
        };
      },
    });
    await host.ready;

    let grantedPayload: {
      roomKeyB64: string;
      role: string;
      bootstrap?: { lang: string; code: string; truncated: boolean; filename?: string | null };
    } | null = null;

    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-boot',
      userName: 'GuestBoot',
      userColor: '#3fb950',
      enableNetwork: true,
      createRelay: (opts) => {
        guestDeliver = (d) => opts.onMessage(d, 1);
        setTimeout(() => opts.onConnected?.('p2p'), 5);
        return {
          isConnected: true,
          publish: (d) => {
            rawWirePayloads.push(new TextDecoder().decode(d));
            setTimeout(() => hostDeliver?.(d), 5);
          },
          destroy: () => {},
        };
      },
      onGuestGranted: (payload) => {
        grantedPayload = payload;
      },
    });
    await guest.ready;
    await guest.startKnocking('GuestBoot');
    await new Promise((r) => setTimeout(r, 120));

    expect(grantedPayload).not.toBeNull();
    expect(grantedPayload!.roomKeyB64).toBe(roomKey);
    expect(grantedPayload!.role).toBe('editor');
    expect(grantedPayload!.bootstrap).toEqual({
      lang: 'markdown',
      code: secretContent,
      truncated: false,
      filename: 'Secret Bootstrap Doc.md',
    });

    // Zero plaintext document content ever leaked on the control wire!
    expect(rawWirePayloads.length).toBeGreaterThan(0);
    for (const raw of rawWirePayloads) {
      expect(raw).not.toContain('Secret Bootstrap Doc');
      expect(raw).not.toContain('Zero-wait E2EE preview content');
      expect(raw).not.toContain(roomKey);
    }

    guest.destroy();
    host.destroy();
  });

  it('keeps large multibyte/escaped bootstrap approve payloads decodable and within legacy 8192-char cipher cap', async () => {
    const roomId = `bootstrap-large-${Date.now()}`;
    const roomKey = generateRoomKeyBase64Url();
    // ~5,985 UTF-8 bytes of CJK + newlines; previously expanded to >8,192 base64 chars and got dropped!
    const largeCjkDoc = '# 協作筆記測試\n'.repeat(300);

    let hostDeliver: ((data: Uint8Array) => void) | null = null;
    let guestDeliver: ((data: Uint8Array) => void) | null = null;
    const approveCipherLens: number[] = [];

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      initialAutoApproveRole: 'editor',
      getRoomKeyB64: () => roomKey,
      getBootstrapPreview: () => ({
        lang: 'markdown',
        code: largeCjkDoc,
        truncated: true,
        filename: '協作筆記.md',
      }),
      enableNetwork: true,
      createRelay: (opts) => {
        hostDeliver = (d) => opts.onMessage(d, 2);
        setTimeout(() => opts.onConnected?.('p2p'), 5);
        return {
          isConnected: true,
          publish: (d) => {
            const decoded = decodeControlMessage(d);
            if (decoded?.type === 'approve') {
              approveCipherLens.push(decoded.wrapped.cipherB64.length);
            }
            setTimeout(() => guestDeliver?.(d), 5);
          },
          destroy: () => {},
        };
      },
    });
    await host.ready;

    let grantedPayload: {
      roomKeyB64: string;
      role: string;
      bootstrap?: { lang: string; code: string; truncated: boolean; filename?: string | null };
    } | null = null;

    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-large-doc',
      userName: 'GuestLarge',
      userColor: '#3fb950',
      enableNetwork: true,
      createRelay: (opts) => {
        guestDeliver = (d) => opts.onMessage(d, 1);
        setTimeout(() => opts.onConnected?.('p2p'), 5);
        return {
          isConnected: true,
          publish: (d) => setTimeout(() => hostDeliver?.(d), 5),
          destroy: () => {},
        };
      },
      onGuestGranted: (payload) => {
        grantedPayload = payload;
      },
    });
    await guest.ready;
    await guest.startKnocking('GuestLarge');
    await new Promise((r) => setTimeout(r, 150));

    expect(approveCipherLens.length).toBeGreaterThan(0);
    expect(approveCipherLens[0]).toBeLessThanOrEqual(8000);
    expect(grantedPayload).not.toBeNull();
    expect(grantedPayload!.roomKeyB64).toBe(roomKey);
    expect(grantedPayload!.role).toBe('editor');
    expect(grantedPayload!.bootstrap?.truncated).toBe(true);

    // Decoder also accepts >8192-char wrapped secrets from older hosts (backwards compat)
    const legacyHostPair = await generateHostSigningKeyPair();
    const fakeCipherB64 = 'A'.repeat(8500);
    const oversizedApprove = encodeControlMessage({
      type: 'approve',
      requestId: 'req-legacy',
      targetGuestId: 'guest-legacy',
      wrapped: {
        senderPubJwk: legacyHostPair.publicJwk,
        ivB64: 'AAAAAAAAAAAAAAAA',
        cipherB64: fakeCipherB64,
      },
      seq: 1,
      hostPubJwk: legacyHostPair.publicJwk,
      sig: 'A'.repeat(86),
    });
    const decodedOversized = decodeControlMessage(oversizedApprove);
    expect(decodedOversized?.type).toBe('approve');

    guest.destroy();
    host.destroy();
  });

  it('re-issues signed approve when an already-approved guest retries with a new requestId (same public key)', async () => {
    const prevBc = globalThis.BroadcastChannel;
    // Simulate separate browser/incognito context (no shared BroadcastChannel)
    (globalThis as unknown as { BroadcastChannel?: unknown }).BroadcastChannel = undefined;
    const roomId = `reissue-approve-${Date.now()}`;
    const roomKey = generateRoomKeyBase64Url();

    let hostDeliver: ((data: Uint8Array) => void) | null = null;
    let guestDeliver: ((data: Uint8Array) => void) | null = null;
    let dropApproveToGuest = true;

    const host = new AccessController({
      roomId,
      isHost: true,
      userName: 'Host',
      userColor: '#2f81f7',
      initialAutoApproveRole: 'editor',
      getRoomKeyB64: () => roomKey,
      enableNetwork: true,
      createRelay: (opts) => {
        hostDeliver = (d) => opts.onMessage(d, 2);
        setTimeout(() => opts.onConnected?.('p2p'), 5);
        return {
          isConnected: true,
          publish: (d) => {
            if (dropApproveToGuest) return;
            setTimeout(() => guestDeliver?.(d), 5);
          },
          destroy: () => {},
        };
      },
    });
    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-retry',
      userName: 'GuestRetry',
      userColor: '#3fb950',
      enableNetwork: true,
      createRelay: (opts) => {
        guestDeliver = (d) => opts.onMessage(d, 1);
        setTimeout(() => opts.onConnected?.('p2p'), 5);
        return {
          isConnected: true,
          publish: (d) => setTimeout(() => hostDeliver?.(d), 5),
          destroy: () => {},
        };
      },
      onGuestGranted: (payload) => {
        granted = payload;
      },
    });
    let granted: { roomKeyB64: string; role: string } | null = null;

    try {
      await host.ready;
      await guest.ready;

      // 1. Initial knock auto-approves on Host, but approve packet is lost in transit
      await guest.startKnocking('GuestRetry');
      await new Promise((r) => setTimeout(r, 120));
      expect(host.getApprovedMembers().map((m) => m.guestId)).toEqual(['guest-retry']);
      expect(granted).toBeNull();

      // 2. Guest clicks "Resend / Request approval" -> generates a NEW requestId with SAME guest keypair
      dropApproveToGuest = false;
      await guest.startKnocking('GuestRetry');
      await new Promise((r) => setTimeout(r, 150));

      expect(granted).toEqual({ roomKeyB64: roomKey, role: 'editor' });
    } finally {
      guest.destroy();
      host.destroy();
      (globalThis as unknown as { BroadcastChannel?: unknown }).BroadcastChannel = prevBc;
    }
  });
});
