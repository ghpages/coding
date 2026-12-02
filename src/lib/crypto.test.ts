import { describe, expect, it } from 'vitest';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  computeKeyFingerprint,
  computeSasCode,
  decryptBytes,
  deriveOpaqueTopic,
  encryptBytes,
  generateEcdhKeyPair,
  generateHostSigningKeyPair,
  generateRoomKeyBase64Url,
  importHostSigningKeyPair,
  importRoomKey,
  signCanonicalString,
  unwrapSecretFromPeer,
  verifyCanonicalString,
  wrapSecretForPeer,
} from './crypto';

describe('Web Crypto E2EE, HKDF key wrapping & ECDSA host signing', () => {
  it('round-trips base64url bytes cleanly and rejects invalid strings', () => {
    const sample = new Uint8Array([0, 1, 2, 253, 254, 255]);
    const b64 = bytesToBase64Url(sample);
    expect(b64).not.toContain('+');
    expect(b64).not.toContain('/');
    expect(b64).not.toContain('=');
    expect(base64UrlToBytes(b64)).toEqual(sample);
    expect(base64UrlToBytes('')).toBeNull();
    expect(base64UrlToBytes('not valid!!')).toBeNull();
  });

  it('encrypts and decrypts payloads with AES-256-GCM + AAD and rejects wrong keys, wrong AAD, or truncated packets', async () => {
    const keyB64A = generateRoomKeyBase64Url();
    const keyB64B = generateRoomKeyBase64Url();
    expect(keyB64A.length).toBe(43);

    const keyA = await importRoomKey(keyB64A);
    const keyB = await importRoomKey(keyB64B);
    expect(keyA).not.toBeNull();
    expect(keyB).not.toBeNull();

    const plaintext = new TextEncoder().encode('fun main() { println("secret") }');
    const cipher = await encryptBytes(keyA!, plaintext, 'room-alpha');
    expect(cipher.byteLength).toBeGreaterThan(plaintext.byteLength);

    // Correct key + AAD decrypts identically
    const decrypted = await decryptBytes(keyA!, cipher, 'room-alpha');
    expect(decrypted).toEqual(plaintext);

    // Wrong AAD fails authentication
    expect(await decryptBytes(keyA!, cipher, 'room-beta')).toBeNull();

    // Wrong key fails authentication
    expect(await decryptBytes(keyB!, cipher, 'room-alpha')).toBeNull();

    // Truncated packet (< 1 + 12 + 16 bytes) rejected immediately
    expect(await decryptBytes(keyA!, new Uint8Array(20), 'room-alpha')).toBeNull();

    // Tampered ciphertext fails authentication
    const tampered = cipher.slice();
    tampered[tampered.length - 1] ^= 0xff;
    expect(await decryptBytes(keyA!, tampered, 'room-alpha')).toBeNull();
  });

  it('wraps and unwraps secrets using ECDH P-256 + HKDF-SHA-256 + AAD', async () => {
    const guest = await generateEcdhKeyPair();
    const otherGuest = await generateEcdhKeyPair();
    const secret = { roomKeyB64: generateRoomKeyBase64Url(), role: 'editor' as const };
    const aad = 'approve|room-1|guest-1|req-1';

    const wrapped = await wrapSecretForPeer(guest.publicJwk, secret, aad);
    const unwrapped = await unwrapSecretFromPeer<typeof secret>(guest.privateKey, wrapped, aad);
    expect(unwrapped).toEqual(secret);

    // Wrong AAD fails unwrap
    expect(
      await unwrapSecretFromPeer<typeof secret>(guest.privateKey, wrapped, 'approve|other'),
    ).toBeNull();

    // Another guest cannot unwrap a secret meant for the first guest
    expect(
      await unwrapSecretFromPeer<typeof secret>(otherGuest.privateKey, wrapped, aad),
    ).toBeNull();
  });

  it('signs and verifies host control messages with ECDSA P-256 and produces matching SAS & opaque topics', async () => {
    const hostPair = await generateHostSigningKeyPair();
    const restored = await importHostSigningKeyPair(hostPair.publicJwk, hostPair.privateJwk);
    expect(restored).not.toBeNull();
    expect(restored!.fingerprint).toBe(hostPair.fingerprint);
    expect(await computeKeyFingerprint(hostPair.publicJwk)).toBe(hostPair.fingerprint);

    const payload = JSON.stringify({ roomId: 'r-1', seq: 1, type: 'approve' });
    const sig = await signCanonicalString(restored!.privateKey, payload);
    expect(await verifyCanonicalString(hostPair.publicJwk, payload, sig)).toBe(true);
    expect(await verifyCanonicalString(hostPair.publicJwk, payload + 'x', sig)).toBe(false);

    // SAS code is deterministic and formatted XXX-XXX
    const guest = await generateEcdhKeyPair();
    const sas1 = await computeSasCode(hostPair.fingerprint, guest.publicJwk, 'r-1');
    const sas2 = await computeSasCode(hostPair.fingerprint, guest.publicJwk, 'r-1');
    expect(sas1).toBe(sas2);
    expect(sas1).toMatch(/^[2-9A-HJ-NP-Z]{3}-[2-9A-HJ-NP-Z]{3}$/);

    // Opaque topic hides plaintext room ID
    const topic = await deriveOpaqueTopic('room', 'secret-room-name', 'key-123');
    expect(topic).not.toContain('secret-room-name');
    expect(topic.startsWith('coding-pages/v1/t/')).toBe(true);
  });
});
