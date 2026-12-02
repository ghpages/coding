/**
 * Zero-dependency Web Crypto utilities for coding-pages:
 *  - CSPRNG identifiers & room keys
 *  - AES-256-GCM end-to-end encryption with optional AAD binding
 *  - ECDH P-256 + HKDF-SHA-256 secret wrapping for Host Approval
 *  - ECDSA P-256 host message authentication & SAS verification codes
 *  - Opaque SHA-256 derived MQTT topics
 */

const E2EE_VERSION = 1;
const AES_IV_BYTES = 12;
const AES_TAG_BYTES = 16;
const HKDF_WRAP_INFO = new TextEncoder().encode('coding-pages:ecdh-wrap:v1');
const SAS_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

const textEncoder = new TextEncoder();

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
    const padded =
      str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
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

export function randomId(byteLength = 9): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return bytesToBase64Url(bytes);
}

export function randomUint32(): number {
  const arr = crypto.getRandomValues(new Uint32Array(1));
  return arr[0] >>> 0;
}

export function generateRoomKeyBase64Url(): string {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64Url(raw);
}

export async function sha256Bytes(input: string | Uint8Array): Promise<Uint8Array> {
  const data = typeof input === 'string' ? textEncoder.encode(input) : input;
  const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return new Uint8Array(digest);
}

export function isValidP256Jwk(value: unknown): value is JsonWebKey {
  if (!value || typeof value !== 'object') return false;
  const jwk = value as JsonWebKey;
  return (
    jwk.kty === 'EC' &&
    jwk.crv === 'P-256' &&
    typeof jwk.x === 'string' &&
    typeof jwk.y === 'string' &&
    /^[A-Za-z0-9_-]{40,48}$/.test(jwk.x) &&
    /^[A-Za-z0-9_-]{40,48}$/.test(jwk.y)
  );
}

export function extractPublicP256Jwk(jwk: JsonWebKey): JsonWebKey {
  return {
    kty: 'EC',
    crv: 'P-256',
    x: jwk.x,
    y: jwk.y,
    ext: true,
  };
}

export async function computeKeyFingerprint(jwk: JsonWebKey): Promise<string> {
  const canonical = JSON.stringify({
    crv: jwk.crv ?? 'P-256',
    kty: jwk.kty ?? 'EC',
    x: jwk.x ?? '',
    y: jwk.y ?? '',
  });
  const hash = await sha256Bytes(canonical);
  // 16 bytes = 128 bits -> 22 base64url characters (compact in URL #h=...)
  return bytesToBase64Url(hash.subarray(0, 16));
}

export async function computeSasCode(
  hostFingerprint: string,
  guestPubJwk: JsonWebKey,
  roomId: string,
): Promise<string> {
  const guestFp = await computeKeyFingerprint(guestPubJwk);
  const digest = await sha256Bytes(`coding-pages:sas:v1|${hostFingerprint}|${guestFp}|${roomId}`);
  const chars: string[] = [];
  for (let i = 0; i < 6; i++) {
    chars.push(SAS_ALPHABET[digest[i] % SAS_ALPHABET.length]);
  }
  return `${chars.slice(0, 3).join('')}-${chars.slice(3, 6).join('')}`;
}

export async function deriveOpaqueTopic(
  scope: 'room' | 'ctrl',
  roomId: string,
  secret: string,
): Promise<string> {
  const digest = await sha256Bytes(`coding-pages:topic:v1|${scope}|${roomId}|${secret}`);
  return `coding-pages/v1/t/${bytesToBase64Url(digest.subarray(0, 24))}`;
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

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function encryptBytes(
  key: CryptoKey,
  plaintext: Uint8Array,
  aad?: string,
): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(AES_IV_BYTES));
  const algorithm: AesGcmParams = aad
    ? { name: 'AES-GCM', iv, additionalData: toArrayBuffer(textEncoder.encode(aad)) }
    : { name: 'AES-GCM', iv };
  const cipherBuf = await crypto.subtle.encrypt(algorithm, key, toArrayBuffer(plaintext));
  const cipher = new Uint8Array(cipherBuf);
  const out = new Uint8Array(1 + AES_IV_BYTES + cipher.byteLength);
  out[0] = E2EE_VERSION;
  out.set(iv, 1);
  out.set(cipher, 1 + AES_IV_BYTES);
  return out;
}

export function extractPacketIvKey(packet: Uint8Array): string | null {
  if (packet.byteLength < 1 + AES_IV_BYTES + AES_TAG_BYTES || packet[0] !== E2EE_VERSION) {
    return null;
  }
  return bytesToBase64Url(packet.subarray(1, 1 + AES_IV_BYTES));
}

export async function decryptBytes(
  key: CryptoKey,
  packet: Uint8Array,
  aad?: string,
): Promise<Uint8Array | null> {
  if (packet.byteLength < 1 + AES_IV_BYTES + AES_TAG_BYTES || packet[0] !== E2EE_VERSION) {
    return null;
  }
  const iv = packet.slice(1, 1 + AES_IV_BYTES);
  const cipher = packet.slice(1 + AES_IV_BYTES);
  try {
    const algorithm: AesGcmParams = aad
      ? { name: 'AES-GCM', iv, additionalData: toArrayBuffer(textEncoder.encode(aad)) }
      : { name: 'AES-GCM', iv };
    const plainBuf = await crypto.subtle.decrypt(algorithm, key, toArrayBuffer(cipher));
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
    ['deriveBits'],
  );
  const rawPub = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return {
    publicKey: pair.publicKey,
    privateKey: pair.privateKey,
    publicJwk: extractPublicP256Jwk(rawPub),
  };
}

export interface WrappedSecret {
  senderPubJwk: JsonWebKey;
  ivB64: string;
  cipherB64: string;
}

async function deriveWrapAesKey(
  privateKey: CryptoKey,
  peerPublicKey: CryptoKey,
  salt: Uint8Array,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    privateKey,
    256,
  );
  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(HKDF_WRAP_INFO),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/**
 * Encrypts a JSON-serializable secret specifically for a peer's ECDH P-256 public key
 * using an ephemeral ECDH keypair + HKDF-SHA-256 + AES-256-GCM (with optional AAD).
 */
export async function wrapSecretForPeer<T>(
  peerPublicJwk: JsonWebKey,
  secret: T,
  aad?: string,
): Promise<WrappedSecret> {
  const ephemeral = await generateEcdhKeyPair();
  const peerPubKey = await crypto.subtle.importKey(
    'jwk',
    extractPublicP256Jwk(peerPublicJwk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  const iv = crypto.getRandomValues(new Uint8Array(AES_IV_BYTES));
  const sharedAesKey = await deriveWrapAesKey(ephemeral.privateKey, peerPubKey, iv, 'encrypt');

  const plainBytes = textEncoder.encode(JSON.stringify(secret));
  const algorithm: AesGcmParams = aad
    ? { name: 'AES-GCM', iv, additionalData: toArrayBuffer(textEncoder.encode(aad)) }
    : { name: 'AES-GCM', iv };
  const cipherBuf = await crypto.subtle.encrypt(algorithm, sharedAesKey, toArrayBuffer(plainBytes));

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
  aad?: string,
): Promise<T | null> {
  if (!wrapped || !isValidP256Jwk(wrapped.senderPubJwk)) return null;
  const iv = base64UrlToBytes(wrapped.ivB64);
  const cipher = base64UrlToBytes(wrapped.cipherB64);
  if (!iv || !cipher || iv.byteLength !== AES_IV_BYTES || cipher.byteLength < AES_TAG_BYTES) {
    return null;
  }

  try {
    const senderPubKey = await crypto.subtle.importKey(
      'jwk',
      extractPublicP256Jwk(wrapped.senderPubJwk),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const sharedAesKey = await deriveWrapAesKey(myPrivateKey, senderPubKey, iv, 'decrypt');
    const algorithm: AesGcmParams = aad
      ? {
          name: 'AES-GCM',
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(textEncoder.encode(aad)),
        }
      : { name: 'AES-GCM', iv: toArrayBuffer(iv) };
    const plainBuf = await crypto.subtle.decrypt(algorithm, sharedAesKey, toArrayBuffer(cipher));
    return JSON.parse(new TextDecoder().decode(plainBuf)) as T;
  } catch {
    return null;
  }
}

export interface HostSigningKeyPair {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
  publicJwk: JsonWebKey;
  privateJwk: JsonWebKey;
  fingerprint: string;
}

export async function generateHostSigningKeyPair(): Promise<HostSigningKeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const rawPub = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const publicJwk = extractPublicP256Jwk(rawPub);
  const fingerprint = await computeKeyFingerprint(publicJwk);
  return {
    publicKey: pair.publicKey,
    privateKey: pair.privateKey,
    publicJwk,
    privateJwk,
    fingerprint,
  };
}

export async function importHostSigningKeyPair(
  publicJwk: JsonWebKey,
  privateJwk: JsonWebKey,
): Promise<HostSigningKeyPair | null> {
  if (!isValidP256Jwk(publicJwk) || !isValidP256Jwk(privateJwk) || typeof privateJwk.d !== 'string') {
    return null;
  }
  try {
    const cleanPub = extractPublicP256Jwk(publicJwk);
    const [publicKey, privateKey] = await Promise.all([
      crypto.subtle.importKey('jwk', cleanPub, { name: 'ECDSA', namedCurve: 'P-256' }, true, [
        'verify',
      ]),
      crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, true, [
        'sign',
      ]),
    ]);
    const fingerprint = await computeKeyFingerprint(cleanPub);
    return {
      publicKey,
      privateKey,
      publicJwk: cleanPub,
      privateJwk,
      fingerprint,
    };
  } catch {
    return null;
  }
}

export async function signCanonicalString(
  privateKey: CryptoKey,
  canonicalData: string,
): Promise<string> {
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    toArrayBuffer(textEncoder.encode(canonicalData)),
  );
  return bytesToBase64Url(new Uint8Array(sig));
}

export async function verifyCanonicalString(
  publicJwk: JsonWebKey,
  canonicalData: string,
  signatureB64: string,
): Promise<boolean> {
  if (!isValidP256Jwk(publicJwk)) return false;
  const sigBytes = base64UrlToBytes(signatureB64);
  if (!sigBytes || sigBytes.byteLength !== 64) return false;
  try {
    const pubKey = await crypto.subtle.importKey(
      'jwk',
      extractPublicP256Jwk(publicJwk),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      toArrayBuffer(sigBytes),
      toArrayBuffer(textEncoder.encode(canonicalData)),
    );
  } catch {
    return false;
  }
}
