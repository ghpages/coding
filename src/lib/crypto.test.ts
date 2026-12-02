import { describe, expect, it } from 'vitest';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  decryptBytes,
  encryptBytes,
  generateEcdhKeyPair,
  generateRoomKeyBase64Url,
  importRoomKey,
  unwrapSecretFromPeer,
  wrapSecretForPeer,
} from './crypto';

describe('Web Crypto E2EE & ECDH key wrapping', () => {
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

  it('encrypts and decrypts payloads with AES-256-GCM and rejects wrong keys or tampering', async () => {
    const keyB64A = generateRoomKeyBase64Url();
    const keyB64B = generateRoomKeyBase64Url();
    expect(keyB64A.length).toBe(43); // 32 bytes base64url

    const keyA = await importRoomKey(keyB64A);
    const keyB = await importRoomKey(keyB64B);
    expect(keyA).not.toBeNull();
    expect(keyB).not.toBeNull();

    const plaintext = new TextEncoder().encode('fun main() { println("secret") }');
    const cipher = await encryptBytes(keyA!, plaintext);
    expect(cipher.byteLength).toBeGreaterThan(plaintext.byteLength);

    // Correct key decrypts identically
    const decrypted = await decryptBytes(keyA!, cipher);
    expect(decrypted).toEqual(plaintext);

    // Wrong key fails authentication
    expect(await decryptBytes(keyB!, cipher)).toBeNull();

    // Tampered ciphertext fails authentication
    const tampered = cipher.slice();
    tampered[tampered.length - 1] ^= 0xff;
    expect(await decryptBytes(keyA!, tampered)).toBeNull();
  });

  it('wraps and unwraps a room secret for an approved guest using ECDH P-256', async () => {
    const guest = await generateEcdhKeyPair();
    const otherGuest = await generateEcdhKeyPair();
    const secret = { roomKeyB64: generateRoomKeyBase64Url(), role: 'editor' as const };

    const wrapped = await wrapSecretForPeer(guest.publicJwk, secret);
    const unwrapped = await unwrapSecretFromPeer<typeof secret>(guest.privateKey, wrapped);
    expect(unwrapped).toEqual(secret);

    // Another guest cannot unwrap a secret meant for the first guest
    const unauthorized = await unwrapSecretFromPeer<typeof secret>(otherGuest.privateKey, wrapped);
    expect(unauthorized).toBeNull();
  });
});
