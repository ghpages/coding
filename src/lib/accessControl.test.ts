import { describe, expect, it } from 'vitest';
import {
  AccessController,
  decodeControlMessage,
  encodeControlMessage,
  type ControlMessage,
} from './accessControl';
import { generateRoomKeyBase64Url } from './crypto';
import type { ApprovedMember, JoinRequest } from '@/types';

describe('AccessController protocol & Host Approval flow', () => {
  it('encodes and decodes control messages cleanly', () => {
    const msg: ControlMessage = {
      type: 'role-update',
      targetGuestId: 'g-123',
      role: 'viewer',
    };
    const encoded = encodeControlMessage(msg);
    expect(decodeControlMessage(encoded)).toEqual(msg);
    expect(decodeControlMessage(new Uint8Array([0xff, 0xfe]))).toBeNull();
  });

  it('completes end-to-end ECDH knock -> host approve (viewer) -> role update -> revoke & rekey over BroadcastChannel', async () => {
    // Node 22 supports BroadcastChannel natively!
    const roomId = `ctrl-test-${Date.now()}`;
    const initialKey = generateRoomKeyBase64Url();
    const rotatedKey = generateRoomKeyBase64Url();

    let hostPending: JoinRequest[] = [];
    let hostApproved: ApprovedMember[] = [];
    let guestGranted: { roomKeyB64: string; role: string } | null = null;
    let guestRole: string | null = null;
    let guestRevoked = false;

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

    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-bob',
      userName: 'GuestBob',
      userColor: '#3fb950',
      enableNetwork: false,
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

    // 1. Guest knocks
    await guest.startKnocking('GuestBob');
    await new Promise((r) => setTimeout(r, 80));

    expect(hostPending).toHaveLength(1);
    expect(hostPending[0].guestId).toBe('guest-bob');
    expect(hostPending[0].name).toBe('GuestBob');

    // 2. Host approves Guest as viewer (ECDH-wrapped roomKey)
    const ok = await host.approveRequest('guest-bob', 'viewer', initialKey);
    expect(ok).toBe(true);
    await new Promise((r) => setTimeout(r, 80));

    expect(hostPending).toHaveLength(0);
    expect(hostApproved).toHaveLength(1);
    expect(guestGranted).toEqual({ roomKeyB64: initialKey, role: 'viewer' });

    // 3. Host promotes Guest to editor
    host.updateMemberRole('guest-bob', 'editor');
    await new Promise((r) => setTimeout(r, 50));
    expect(guestRole).toBe('editor');

    // 4. Host revokes Guest & rotates key
    await host.revokeMemberAndRekey('guest-bob', rotatedKey);
    await new Promise((r) => setTimeout(r, 50));
    expect(hostApproved).toHaveLength(0);
    expect(guestRevoked).toBe(true);

    guest.destroy();
    host.destroy();
  });

  it('delivers denial cleanly to guest when host clicks Deny', async () => {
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

    const guest = new AccessController({
      roomId,
      isHost: false,
      guestId: 'guest-eve',
      userName: 'GuestEve',
      userColor: '#f85149',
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
});
