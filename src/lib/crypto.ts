/**
 * Zero-dependency Web Crypto utilities for coding-pages:
 *  - AES-256-GCM end-to-end encryption for room traffic (key kept in #k=... or distributed via ECDH)
 *  - ECDH P-256 key agreement for Host Approval ("Knock to Join") secret wrapping
 */

const E2EE_VERSION = 1;
const AES_IV_BYTES = 12;

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlToBytes(str: string): Uint8Array | null {
  if (!str || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function generateRoomKeyBase64Url(): string {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64Url(raw);
}

export async function importRoomKey(keyBase64Url: string): Promise<CryptoKey | null> {
  const raw = base64UrlToBytes(keyBase64Url);
  if (!raw || raw.byteLength !== 32) return null;
  try {
    const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    return await crypto.subtle.importKey(
      'raw',
      buffer,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } catch {
    return null;
  }
}

export async function encryptBytes(key: CryptoKey, plaintext: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(AES_IV_BYTES));
  const plainBuf = plaintext.buffer.slice(
    plaintext.byteOffset,
    plaintext.byteOffset + plaintext.byteLength,
  ) as ArrayBuffer;
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBuf);
  const cipher = new Uint8Array(cipherBuf);
  const out = new Uint8Array(1 + AES_IV_BYTES + cipher.byteLength);
  out[0] = E2EE_VERSION;
  out.set(iv, 1);
  out.set(cipher, 1 + AES_IV_BYTES);
  return out;
}

export async function decryptBytes(key: CryptoKey, packet: Uint8Array): Promise<Uint8Array | null> {
  if (packet.byteLength <= 1 + AES_IV_BYTES || packet[0] !== E2EE_VERSION) {
    return null;
  }
  const iv = packet.slice(1, 1 + AES_IV_BYTES);
  const cipher = packet.slice(1 + AES_IV_BYTES);
  try {
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    return new Uint8Array(plainBuf);
  } catch {
    return null;
  }
}

export interface EcdhKeyPair {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
  publicJwk: JsonWebKey;
}

export async function generateEcdhKeyPair(): Promise<EcdhKeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return {
    publicKey: pair.publicKey,
    privateKey: pair.privateKey,
    publicJwk,
  };
}

export interface WrappedSecret {
  senderPubJwk: JsonWebKey;
  ivB64: string;
  cipherB64: string;
}

/**
 * Encrypts a JSON-serializable secret specifically for a peer's ECDH P-256 public key
 * using an ephemeral ECDH keypair + AES-256-GCM.
 */
export async function wrapSecretForPeer<T>(
  peerPublicJwk: JsonWebKey,
  secret: T,
): Promise<WrappedSecret> {
  const ephemeral = await generateEcdhKeyPair();
  const peerPubKey = await crypto.subtle.importKey(
    'jwk',
    peerPublicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const sharedAesKey = await crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPubKey },
    ephemeral.privateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );

  const iv = crypto.getRandomValues(new Uint8Array(AES_IV_BYTES));
  const plainBytes = new TextEncoder().encode(JSON.stringify(secret));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, sharedAesKey, plainBytes);

  return {
    senderPubJwk: ephemeral.publicJwk,
    ivB64: bytesToBase64Url(iv),
    cipherB64: bytesToBase64Url(new Uint8Array(cipherBuf)),
  };
}

/**
 * Unwraps a secret encrypted with `wrapSecretForPeer` using our own ECDH private key.
 */
export async function unwrapSecretFromPeer<T>(
  myPrivateKey: CryptoKey,
  wrapped: WrappedSecret,
): Promise<T | null> {
  const iv = base64UrlToBytes(wrapped.ivB64);
  const cipher = base64UrlToBytes(wrapped.cipherB64);
  if (!iv || !cipher || iv.byteLength !== AES_IV_BYTES) return null;

  try {
    const senderPubKey = await crypto.subtle.importKey(
      'jwk',
      wrapped.senderPubJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const sharedAesKey = await crypto.subtle.deriveKey(
      { name: 'ECDH', public: senderPubKey },
      myPrivateKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    );
    const ivBuf = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;
    const cipherBuf = cipher.buffer.slice(
      cipher.byteOffset,
      cipher.byteOffset + cipher.byteLength,
    ) as ArrayBuffer;
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(ivBuf) },
      sharedAesKey,
      cipherBuf,
    );
    return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
  } catch {
    return null;
  }
}
