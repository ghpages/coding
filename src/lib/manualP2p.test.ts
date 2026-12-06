import { describe, expect, it } from 'vitest';
import { generateRoomKeyBase64Url } from './crypto';
import {
  buildManualP2pOfferUrl,
  decodeManualP2pSignal,
  encodeManualP2pSignal,
} from './manualP2p';

describe('manualP2p signal encoding', () => {
  it('round-trips compressed SDP offer URLs and raw answer codes safely', () => {
    const key = generateRoomKeyBase64Url();
    const offerSignal = {
      v: 1 as const,
      type: 'offer' as const,
      sdp: 'v=0\r\no=- 123456 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n',
      roomId: 'amber-falcon-123456',
      roomKeyB64: key,
      role: 'viewer' as const,
    };

    const url = buildManualP2pOfferUrl('https://ghpages.github.io/coding/index.html', offerSignal);
    expect(url).toContain('?room=amber-falcon-123456#p2p=');
    expect(url).not.toContain(key); // compressed inside #p2p= hash, never plaintext in query

    const decodedFromUrl = decodeManualP2pSignal(url);
    expect(decodedFromUrl).toEqual(offerSignal);

    const answerCode = encodeManualP2pSignal({
      v: 1,
      type: 'answer',
      sdp: offerSignal.sdp,
      roomId: 'amber-falcon-123456',
    });
    expect(decodeManualP2pSignal(answerCode)).toEqual({
      v: 1,
      type: 'answer',
      sdp: offerSignal.sdp,
      roomId: 'amber-falcon-123456',
      roomKeyB64: undefined,
    });
  });

  it('rejects malformed or oversized signals', () => {
    expect(decodeManualP2pSignal('')).toBeNull();
    expect(decodeManualP2pSignal('not-valid-lz')).toBeNull();
    expect(decodeManualP2pSignal('a'.repeat(40_000))).toBeNull();
  });
});
