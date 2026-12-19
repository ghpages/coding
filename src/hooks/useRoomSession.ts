import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessController,
  broadcastRoomClosedForSavedRoom,
  loadHostRoomRecord,
  saveHostRoomRecord,
} from '@/lib/accessControl';
import {
  buildPastePreview,
  countSnippetLines,
  type ActivitySignalEvent,
} from '@/lib/activitySignals';
import { clearAiChatSession, clearAllAiChatSessions } from '@/lib/aiProxyClient';
import {
  DEFAULT_SIGNALING_WS_URL,
  getSavedSignalingWsUrl,
  resolveSignalingWsBaseUrl,
  saveSignalingWsUrl,
} from '@/lib/workerWebRtcTransport';
import { copyText } from '@/lib/clipboard';
import {
  CollabSession,
  EMPTY_OUTPUT_META,
  clearRetainedSnapshotForSavedRoom,
  deleteKeyScopedIdb,
  hasNonEmptyMarkdownFragment,
} from '@/lib/collab';
import {
  generateRoomKeyBase64Url,
  importHostSigningKeyPair,
  importRoomKey,
  type HostSigningKeyPair,
} from '@/lib/crypto';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_META,
  arePeerColorsTooClose,
  generateRoomId,
  getStarterCode,
  hasCustomUserColor,
  isStarterCode,
  markUserColorCustomized,
  pickDistinctPeerColor,
  sanitizeHexColor,
  saveLocalUserName,
} from '@/lib/defaults';
import { EditHistoryTracker } from '@/lib/editHistory';
import { formatFileSize, readImportedFile, type FileImportResult } from '@/lib/fileImport';
import {
  fetchGitHubGist,
  inferLanguageFromGistFile,
  loadGitHubAuth,
  parseGistInput,
  selectGistFile,
  type GitHubGistData,
} from '@/lib/githubGist';
import {
  clearAllLocalData,
  deleteSessionAndRoomData,
  extractCodePreview,
  getSession,
  listSessions,
  pruneExpiredTimedSessions,
  renameSession,
  upsertSession,
} from '@/lib/sessionStore';
import {
  TIMED_MODE_RECHECK_GRACE_MS,
  TIMED_MODE_TTL_MS,
  evaluateTimedRetention,
} from '@/lib/timedMode';
import {
  ManualP2pTransport,
  decodeManualP2pSignal,
} from '@/lib/manualP2p';
import {
  buildRoomUrl,
  buildSnapshotUrl,
  parseAccessModeFromSearch,
  parseGistFileFromSearch,
  parseGistUrlFromSearch,
  parseHostFingerprintFromHash,
  parseKeyFromHash,
  parseManualP2pFromHash,
  parseRoomFromLocation,
  parseSnapshotFromHash,
  parseSyncModeFromSearch,
  resolveAppBasePath,
} from '@/lib/snapshot';
import type {
  AccessGateState,
  AccessMode,
  ActiveSyncTransport,
  ApprovedMember,
  ConsoleEntry,
  DrawingStroke,
  EditRevision,
  GuestRole,
  JoinRequest,
  Language,
  ManualP2pStatus,
  ParticipantRole,
  PeerUser,
  RoomBootstrapPreview,
  SessionRecord,
  SharedOutputMeta,
  SnapshotPayload,
  SyncState,
  SyncTransportMode,
} from '@/types';

interface InitialRoute {
  roomId: string;
  isNewRoom: boolean;
  snapshot: SnapshotPayload | null;
  roomKeyB64: string | null;
  hostFingerprint: string | null;
  accessMode: AccessMode;
  syncMode: SyncTransportMode;
  role: ParticipantRole;
  gateState: AccessGateState;
  pendingManualOffer: string | null;
  rejectedOfferConflict?: boolean;
  initialGistUrl: string | null;
  initialGistFile: string | null;
}

function resolveInitialRoute(): InitialRoute {
  const urlSyncMode = parseSyncModeFromSearch(window.location.search);
  const initialGistUrl = parseGistUrlFromSearch(window.location.search);
  const initialGistFile = parseGistFileFromSearch(window.location.search);

  // 0. 1-on-1 Direct P2P Offer link (#p2p=...)
  const rawManualOffer = parseManualP2pFromHash(window.location.hash);
  if (rawManualOffer) {
    const decodedOffer = decodeManualP2pSignal(rawManualOffer);
    if (decodedOffer && decodedOffer.type === 'offer') {
      const savedHost = loadHostRoomRecord(decodedOffer.roomId);
      if (savedHost) {
        // Security [#1]: NEVER let an incoming #p2p= offer overwrite the Host's saved key
        // or accessMode. Reject offers carrying a mismatched encryption key!
        const keyMismatch = Boolean(
          decodedOffer.roomKeyB64 && decodedOffer.roomKeyB64 !== savedHost.roomKeyB64,
        );
        return {
          roomId: decodedOffer.roomId,
          isNewRoom: false,
          snapshot: null,
          roomKeyB64: savedHost.roomKeyB64,
          hostFingerprint: savedHost.hostFingerprint ?? null,
          accessMode: savedHost.accessMode,
          syncMode: urlSyncMode,
          role: 'host',
          gateState: 'granted',
          pendingManualOffer: keyMismatch ? null : rawManualOffer,
          rejectedOfferConflict: keyMismatch,
          initialGistUrl,
          initialGistFile,
        };
      }

      const roomKeyB64 = decodedOffer.roomKeyB64 ?? null;
      const offerRole: ParticipantRole = decodedOffer.role === 'viewer' ? 'viewer' : 'editor';
      return {
        roomId: decodedOffer.roomId,
        isNewRoom: false,
        snapshot: null,
        roomKeyB64,
        hostFingerprint: null,
        accessMode: offerRole === 'viewer' ? 'e2ee-view' : 'e2ee-link',
        syncMode: urlSyncMode,
        role: offerRole,
        gateState: roomKeyB64 ? 'granted' : 'missing-key',
        pendingManualOffer: rawManualOffer,
        initialGistUrl,
        initialGistFile,
      };
    }
  }

  // 1. Offline compressed snapshot (#s=...)
  const snapshot = parseSnapshotFromHash(window.location.hash);
  if (snapshot) {
    const roomId = generateRoomId();
    const roomKeyB64 = generateRoomKeyBase64Url();
    saveHostRoomRecord(roomId, { roomKeyB64, accessMode: 'approval' });
    return {
      roomId,
      isNewRoom: true,
      snapshot,
      roomKeyB64,
      hostFingerprint: null,
      accessMode: 'approval',
      syncMode: urlSyncMode,
      role: 'host',
      gateState: 'granted',
      pendingManualOffer: null,
      initialGistUrl: null,
      initialGistFile: null,
    };
  }

  // 2. Joining or reloading an existing /<roomId> path or legacy ?room=<roomId> query
  const existingRoom = parseRoomFromLocation(window.location.pathname, window.location.search);
  if (existingRoom) {
    // Normalize legacy ?room=<id> (or trailing slash /<id>/) immediately into clean /<id> path
    try {
      const currentUrl = new URL(window.location.href);
      const expectedPath = `${resolveAppBasePath(currentUrl.pathname)}${existingRoom}`;
      if (currentUrl.searchParams.has('room') || currentUrl.pathname !== expectedPath) {
        currentUrl.pathname = expectedPath;
        currentUrl.searchParams.delete('room');
        window.history.replaceState(null, '', currentUrl.toString());
      }
    } catch {
      // ignore URL normalization errors
    }

    const urlAccessMode = parseAccessModeFromSearch(window.location.search);
    const hashKey = parseKeyFromHash(window.location.hash);
    const hashHostFp = parseHostFingerprintFromHash(window.location.hash);
    const savedHost = loadHostRoomRecord(existingRoom);

    if (savedHost) {
      return {
        roomId: existingRoom,
        isNewRoom: false,
        snapshot: null,
        roomKeyB64: savedHost.roomKeyB64,
        hostFingerprint: savedHost.hostFingerprint ?? null,
        accessMode: savedHost.accessMode,
        syncMode: urlSyncMode,
        role: 'host',
        gateState: 'granted',
        pendingManualOffer: null,
        initialGistUrl,
        initialGistFile,
      };
    }

    // Anyone holding a valid #k=<roomKey> link enters immediately without waiting for approval.
    // Security [#9]: Preserve #h=<hostFingerprint> when present so Link/View guests pin the
    // real Host signing key and reject forged `room-closed` commands from other link holders.
    if (hashKey) {
      const linkMode: AccessMode = urlAccessMode === 'e2ee-view' ? 'e2ee-view' : 'e2ee-link';
      return {
        roomId: existingRoom,
        isNewRoom: false,
        snapshot: null,
        roomKeyB64: hashKey,
        hostFingerprint: hashHostFp,
        accessMode: linkMode,
        syncMode: urlSyncMode,
        role: linkMode === 'e2ee-view' ? 'viewer' : 'editor',
        gateState: 'granted',
        pendingManualOffer: null,
        initialGistUrl,
        initialGistFile,
      };
    }

    if (urlAccessMode === 'approval') {
      return {
        roomId: existingRoom,
        isNewRoom: false,
        snapshot: null,
        roomKeyB64: null,
        hostFingerprint: hashHostFp,
        accessMode: 'approval',
        syncMode: urlSyncMode,
        role: 'viewer',
        gateState: 'waiting',
        pendingManualOffer: null,
        initialGistUrl,
        initialGistFile,
      };
    }

    // Bare ?room=<id> with no #k= key and no host record
    return {
      roomId: existingRoom,
      isNewRoom: false,
      snapshot: null,
      roomKeyB64: null,
      hostFingerprint: hashHostFp,
      accessMode: 'approval',
      syncMode: urlSyncMode,
      role: 'viewer',
      gateState: 'missing-key',
      pendingManualOffer: null,
      initialGistUrl,
      initialGistFile,
    };
  }

  // 3. Brand-new room (default: Host Approval with 256-bit AES-GCM key kept off URL)
  const roomId = generateRoomId();
  const roomKeyB64 = generateRoomKeyBase64Url();
  saveHostRoomRecord(roomId, { roomKeyB64, accessMode: 'approval' });
  const nextUrl = buildRoomUrl(window.location.href, roomId, {
    keyB64: roomKeyB64,
    accessMode: 'approval',
    syncMode: urlSyncMode,
    gistUrl: initialGistUrl,
  });
  window.history.replaceState(null, '', nextUrl);
  return {
    roomId,
    isNewRoom: true,
    snapshot: null,
    roomKeyB64,
    hostFingerprint: null,
    accessMode: 'approval',
    syncMode: urlSyncMode,
    role: 'host',
    gateState: 'granted',
    pendingManualOffer: null,
    initialGistUrl,
    initialGistFile,
  };
}

export interface UseRoomSessionParams {
  localUser: { name: string; color: string };
  setLocalUser: React.Dispatch<React.SetStateAction<{ name: string; color: string }>>;
  showStatus: (msg: string) => void;
}

export function useRoomSession({ localUser, setLocalUser, showStatus }: UseRoomSessionParams) {
  const initialRouteRef = useRef<InitialRoute | null>(null);
  if (!initialRouteRef.current) {
    initialRouteRef.current = resolveInitialRoute();
  }

  const [roomId, setRoomId] = useState<string>(() => initialRouteRef.current!.roomId);
  const [roomKeyB64, setRoomKeyB64] = useState<string | null>(
    () => initialRouteRef.current!.roomKeyB64,
  );
  const [hostFingerprint, setHostFingerprint] = useState<string | null>(
    () => initialRouteRef.current!.hostFingerprint,
  );
  const [guestSasCode, setGuestSasCode] = useState<string | null>(null);
  const [accessMode, setAccessMode] = useState<AccessMode>(
    () => initialRouteRef.current!.accessMode,
  );
  const [syncMode, setSyncMode] = useState<SyncTransportMode>(
    () => initialRouteRef.current!.syncMode,
  );
  const [signalingWsUrl, setSignalingWsUrl] = useState<string>(
    () => getSavedSignalingWsUrl() ?? resolveSignalingWsBaseUrl(),
  );
  const [activeSyncTransport, setActiveSyncTransport] = useState<ActiveSyncTransport>(() =>
    initialRouteRef.current!.syncMode === 'mqtt' ? 'mqtt' : 'p2p',
  );
  const [manualP2pStatus, setManualP2pStatus] = useState<ManualP2pStatus>('idle');
  const [manualP2pOfferUrl, setManualP2pOfferUrl] = useState<string | null>(null);
  const [manualP2pOfferCode, setManualP2pOfferCode] = useState<string | null>(null);
  const [manualP2pAnswerCode, setManualP2pAnswerCode] = useState<string | null>(null);
  const [manualP2pError, setManualP2pError] = useState<string | null>(null);
  const [role, setRole] = useState<ParticipantRole>(() => initialRouteRef.current!.role);
  const [gateState, setGateState] = useState<AccessGateState>(
    () => initialRouteRef.current!.gateState,
  );
  const [pendingRequests, setPendingRequests] = useState<JoinRequest[]>([]);
  const [approvedMembers, setApprovedMembers] = useState<ApprovedMember[]>([]);
  const [timedMode, setTimedMode] = useState<boolean>(() =>
    initialRouteRef.current!.role === 'host'
      ? loadHostRoomRecord(initialRouteRef.current!.roomId)?.timedMode === true
      : false,
  );
  const [hostOnline, setHostOnline] = useState<boolean>(
    () => initialRouteRef.current!.role === 'host',
  );
  const [timedRemainingMs, setTimedRemainingMs] = useState<number | null>(null);

  const [language, setLanguage] = useState<Language>(
    () => initialRouteRef.current!.snapshot?.lang ?? DEFAULT_LANGUAGE,
  );
  const [remoteExternalLangFlag, setRemoteExternalLangFlag] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>('connecting');
  const [peers, setPeers] = useState<PeerUser[]>([]);
  const [entries, setEntries] = useState<ConsoleEntry[]>([]);
  const [outputMeta, setOutputMeta] = useState<SharedOutputMeta>(EMPTY_OUTPUT_META);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [lastRunOk, setLastRunOk] = useState<boolean | null>(null);
  const [snapshotBanner, setSnapshotBanner] = useState<boolean>(() =>
    Boolean(initialRouteRef.current!.snapshot),
  );

  // IndexedDB past sessions, Git-like edit history & collaborative drawings
  const [pastSessions, setPastSessions] = useState<SessionRecord[]>([]);
  const [revisions, setRevisions] = useState<EditRevision[]>([]);
  const [drawings, setDrawings] = useState<DrawingStroke[]>([]);
  const [activitySignalsEnabled, setActivitySignalsEnabled] = useState(false);
  const [activityEvents, setActivityEvents] = useState<ActivitySignalEvent[]>([]);
  const activitySignalsEnabledRef = useRef(false);
  activitySignalsEnabledRef.current = activitySignalsEnabled;
  const [linkedGist, setLinkedGist] = useState<{
    url: string;
    filename?: string;
    owner?: string;
  } | null>(null);
  const [uploadedFilename, setUploadedFilename] = useState<string | null>(null);
  const uploadedFilenameRef = useRef<string | null>(null);
  uploadedFilenameRef.current = uploadedFilename;
  const [bootstrapPreview, setBootstrapPreview] = useState<RoomBootstrapPreview | null>(null);

  const roomKeyB64Ref = useRef(roomKeyB64);
  roomKeyB64Ref.current = roomKeyB64;

  const hostFingerprintRef = useRef(hostFingerprint);
  hostFingerprintRef.current = hostFingerprint;

  const hostSigningPairRef = useRef<HostSigningKeyPair | null>(null);

  const accessModeRef = useRef(accessMode);
  accessModeRef.current = accessMode;

  const syncModeRef = useRef(syncMode);
  syncModeRef.current = syncMode;

  const manualP2pRef = useRef<ManualP2pTransport | null>(null);
  const pendingManualOfferRef = useRef<string | null>(initialRouteRef.current.pendingManualOffer);

  const roleRef = useRef(role);
  roleRef.current = role;

  const timedModeRef = useRef(timedMode);
  timedModeRef.current = timedMode;

  const timedTtlMsRef = useRef(TIMED_MODE_TTL_MS);

  const hostOnlineRef = useRef(hostOnline);
  hostOnlineRef.current = hostOnline;

  const lastHostSeenAtRef = useRef<number>(Date.now());
  const verifyHostUntilRef = useRef<number | null>(null);
  const lastTimedPersistAtRef = useRef<number>(0);

  const gateStateRef = useRef(gateState);
  gateStateRef.current = gateState;

  const languageRef = useRef(language);
  languageRef.current = language;

  const localUserRef = useRef(localUser);
  localUserRef.current = localUser;

  const pendingSeedRef = useRef<{
    isNewRoom: boolean;
    snapshot: SnapshotPayload | null;
    gistUrl: string | null;
    gistFile: string | null;
  }>({
    isNewRoom: initialRouteRef.current.isNewRoom,
    snapshot: initialRouteRef.current.snapshot,
    gistUrl: initialRouteRef.current.initialGistUrl,
    gistFile: initialRouteRef.current.initialGistFile,
  });

  const [session, setSession] = useState<CollabSession | null>(null);
  const sessionRef = useRef<CollabSession | null>(null);
  sessionRef.current = session;

  const accessCtrlRef = useRef<AccessController | null>(null);
  const historyTrackerRef = useRef<EditHistoryTracker | null>(null);
  const hostSeqRef = useRef<number | undefined>(undefined);
  const rejectedOfferRef = useRef<boolean>(Boolean(initialRouteRef.current?.rejectedOfferConflict));

  const refreshPastSessions = useCallback(async () => {
    const purged = await pruneExpiredTimedSessions(roomId);
    for (const expiredRoomId of purged) {
      clearAiChatSession(expiredRoomId);
    }
    const items = await listSessions();
    setPastSessions(items);
  }, [roomId]);

  const persistCurrentSessionMeta = useCallback(
    async (override?: {
      code?: string;
      lang?: Language;
      keyB64?: string | null;
      hostFp?: string | null;
      timedMode?: boolean;
      lastHostSeenAt?: number;
    }) => {
      if (gateStateRef.current !== 'granted') return;
      const activeSession = sessionRef.current;
      const code = override?.code ?? activeSession?.getCode() ?? '';
      const lang = override?.lang ?? languageRef.current;
      const existing = await getSession(roomId);
      const now = Date.now();
      const isTimed = override?.timedMode !== undefined ? override.timedMode : timedModeRef.current;
      const seenAt =
        override?.lastHostSeenAt ??
        (hostOnlineRef.current ? now : lastHostSeenAtRef.current);
      const ttl = timedTtlMsRef.current;
      await upsertSession({
        roomId,
        title: existing?.title ?? roomId,
        language: lang,
        preview: extractCodePreview(code),
        accessMode: accessModeRef.current,
        syncMode: syncModeRef.current,
        role: roleRef.current,
        roomKeyB64: override?.keyB64 !== undefined ? override.keyB64 : roomKeyB64Ref.current,
        hostFingerprint:
          override?.hostFp !== undefined ? override.hostFp : hostFingerprintRef.current,
        timedMode: isTimed,
        lastHostSeenAt: isTimed ? seenAt : undefined,
        expiresAt: isTimed && roleRef.current !== 'host' ? seenAt + ttl : undefined,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
      await refreshPastSessions();
    },
    [roomId, refreshPastSessions],
  );

  // Load saved past sessions on startup
  useEffect(() => {
    void refreshPastSessions();
  }, [refreshPastSessions]);

  const persistHostRecord = useCallback(
    (
      targetRoomId: string,
      keyB64: string,
      mode: AccessMode,
      members?: ApprovedMember[],
      signingPair?: HostSigningKeyPair | null,
      seq?: number,
    ) => {
      const pair = signingPair ?? hostSigningPairRef.current;
      const nextSeq = seq ?? hostSeqRef.current;
      saveHostRoomRecord(targetRoomId, {
        roomKeyB64: keyB64,
        accessMode: mode,
        timedMode: timedModeRef.current,
        hostSigningPublicJwk: pair?.publicJwk,
        hostSigningPrivateJwk: pair?.privateJwk,
        hostFingerprint: pair?.fingerprint ?? hostFingerprintRef.current ?? undefined,
        hostSeq: nextSeq,
        approvedMembers: members ?? accessCtrlRef.current?.getApprovedMembers() ?? [],
      });
    },
    [],
  );

  useEffect(() => {
    if (rejectedOfferRef.current) {
      rejectedOfferRef.current = false;
      showStatus('Rejected P2P offer: key does not match your saved room');
    }
  }, [showStatus]);

  // Initialize CollabSession + AccessController + EditHistoryTracker per roomId
  useEffect(() => {
    let active = true;
    const isHost = roleRef.current === 'host';
    const initialKeyB64 = roomKeyB64Ref.current;
    const initialHostFp = hostFingerprintRef.current;
    const savedHostRecord = isHost ? loadHostRoomRecord(roomId) : null;

    setGuestSasCode(null);
    setRevisions([]);
    setDrawings([]);
    setActivitySignalsEnabled(false);
    activitySignalsEnabledRef.current = false;
    setActivityEvents([]);
    setRemoteExternalLangFlag(false);
    const initialHostTimed = isHost ? savedHostRecord?.timedMode === true : false;
    timedModeRef.current = initialHostTimed;
    setTimedMode(initialHostTimed);
    timedTtlMsRef.current = TIMED_MODE_TTL_MS;
    hostOnlineRef.current = isHost;
    setHostOnline(isHost);
    lastHostSeenAtRef.current = Date.now();
    verifyHostUntilRef.current = null;
    setTimedRemainingMs(null);
    hostSigningPairRef.current = null;
    hostSeqRef.current = savedHostRecord?.hostSeq;

    const nextSession = new CollabSession({
      roomId,
      userName: localUserRef.current.name,
      userColor: localUserRef.current.color,
      isHost,
      hostFingerprint: isHost ? initialHostFp : null,
      pinnedHostFingerprint: !isHost ? initialHostFp : null,
      requireEncryption: true,
      syncMode: syncModeRef.current,
      onControlMessage: (payload) => {
        if (active) {
          accessCtrlRef.current?.handleIncomingControlBytes(payload);
        }
      },
      onBootstrapPreview: (preview) => {
        if (!active) return;
        if (nextSession.getCode().length > 0) return;
        setBootstrapPreview((prev) => prev ?? preview);
        setLanguage(preview.lang);
        if (preview.filename) {
          setUploadedFilename((cur) => cur ?? preview.filename ?? null);
        }
      },
      onSyncStateChange: (state) => {
        if (active) setSyncState(state);
      },
      onActiveTransportChange: (activeTransport) => {
        if (active) setActiveSyncTransport(activeTransport);
      },
      onPeersChange: (nextPeers) => {
        if (!active) return;
        setPeers(nextPeers);

        // If user hasn't explicitly chosen a custom color, automatically re-pick a
        // maximally distinct color when colliding with (or visually close to) an existing peer.
        if (!hasCustomUserColor() && nextPeers.length > 1) {
          const selfPeer = nextPeers.find((p) => p.isSelf);
          const remotePeers = nextPeers.filter((p) => !p.isSelf);
          if (selfPeer && remotePeers.length > 0) {
            const localColor = localUserRef.current.color;
            // Deterministic tie-breaker: Host keeps priority over guests; otherwise lower clientId keeps priority
            const collidesWithPriorityPeer = remotePeers.some(
              (p) =>
                arePeerColorsTooClose(localColor, p.color) &&
                (roleRef.current !== 'host' || p.clientId < selfPeer.clientId),
            );
            if (collidesWithPriorityPeer) {
              const usedColors = remotePeers.map((p) => p.color);
              const distinctColor = pickDistinctPeerColor(
                usedColors,
                `${localUserRef.current.name}:${selfPeer.clientId}`,
              );
              if (distinctColor.toLowerCase() !== localColor.toLowerCase()) {
                // Update ref synchronously BEFORE updateLocalUser so re-entrant awareness
                // emission never recurses infinitely.
                const updatedUser = { ...localUserRef.current, color: distinctColor };
                localUserRef.current = updatedUser;
                saveLocalUserName(updatedUser.name, updatedUser.color);
                setLocalUser(updatedUser);
                nextSession.updateLocalUser(updatedUser.name, distinctColor);
              }
            }
          }
        }
      },
      onHostOnlineChange: (online) => {
        if (!active) return;
        hostOnlineRef.current = online;
        setHostOnline(online);
        if (online) {
          const now = Date.now();
          lastHostSeenAtRef.current = now;
          verifyHostUntilRef.current = null;
          if (timedModeRef.current && roleRef.current !== 'host') {
            setTimedRemainingMs(timedTtlMsRef.current);
            void persistCurrentSessionMeta({ timedMode: true, lastHostSeenAt: now });
          }
        }
      },
      onLanguageChange: (nextLang, isRemote) => {
        if (!active) return;
        const prevLang = languageRef.current;
        setLanguage(nextLang);
        if (isRemote && LANGUAGE_META[nextLang].locality === 'external') {
          setRemoteExternalLangFlag(true);
        } else if (!isRemote) {
          setRemoteExternalLangFlag(false);
        }
        if (isRemote && prevLang !== nextLang) {
          if (gateStateRef.current === 'granted') {
            void persistCurrentSessionMeta({
              code: sessionRef.current?.getCode() ?? '',
              lang: nextLang,
            });
          }
          showStatus(`Runtime synced: ${LANGUAGE_META[nextLang].label}`);
        }
      },
      onLinkedGistChange: (gist) => {
        if (active) setLinkedGist(gist);
      },
      onLinkAccessModeChange: (nextLinkMode, isRemote) => {
        if (!active || !isRemote) return;
        if (roleRef.current === 'host' || accessModeRef.current === 'approval') return;
        accessModeRef.current = nextLinkMode;
        setAccessMode(nextLinkMode);
        const nextRole: ParticipantRole = nextLinkMode === 'e2ee-view' ? 'viewer' : 'editor';
        if (roleRef.current !== nextRole) {
          roleRef.current = nextRole;
          setRole(nextRole);
          showStatus(
            nextRole === 'viewer'
              ? 'Room link set to View-only by Host'
              : 'Room link set to Can edit by Host',
          );
        }
      },
      onTimedModeChange: (enabled, ttlMs, isRemote) => {
        if (!active) return;
        timedTtlMsRef.current = ttlMs;
        const changed = timedModeRef.current !== enabled;
        timedModeRef.current = enabled;
        setTimedMode(enabled);
        if (enabled) {
          const now = Date.now();
          if (hostOnlineRef.current || changed) {
            lastHostSeenAtRef.current = now;
            verifyHostUntilRef.current = null;
          }
          setTimedRemainingMs(ttlMs);
          if (gateStateRef.current === 'granted') {
            void persistCurrentSessionMeta({
              timedMode: true,
              lastHostSeenAt: lastHostSeenAtRef.current,
            });
          }
        } else {
          verifyHostUntilRef.current = null;
          setTimedRemainingMs(null);
          if (gateStateRef.current === 'granted') {
            void persistCurrentSessionMeta({ timedMode: false });
          }
        }
        if (isRemote && changed && roleRef.current !== 'host') {
          showStatus(
            enabled
              ? 'Host enabled Timed Mode (4h retention when host is offline)'
              : 'Host disabled Timed Mode',
          );
        }
      },
      onOutputChange: (snapshot) => {
        if (!active) return;
        setEntries(snapshot.entries);
        setOutputMeta(snapshot.meta);
        if (snapshot.meta.status === 'ok' || snapshot.meta.status === 'error') {
          setLastDurationMs(snapshot.meta.durationMs);
          setLastRunOk(snapshot.meta.status === 'ok');
        } else if (snapshot.meta.status === 'idle' || snapshot.meta.status === 'running') {
          setLastDurationMs(null);
          setLastRunOk(null);
        }
      },
      onDrawingsChange: (nextDrawings) => {
        if (active) setDrawings(nextDrawings);
      },
      onActivitySignalsModeChange: (enabled, isRemote) => {
        if (!active) return;
        const changed = activitySignalsEnabledRef.current !== enabled;
        activitySignalsEnabledRef.current = enabled;
        setActivitySignalsEnabled(enabled);
        if (isRemote && changed && roleRef.current !== 'host') {
          showStatus(
            enabled
              ? 'Host enabled Activity Signals (paste & tab-switch logging active)'
              : 'Host disabled Activity Signals',
          );
        }
      },
      onActivityEventsChange: (nextEvents) => {
        if (active) setActivityEvents(nextEvents);
      },
    });

    sessionRef.current = nextSession;
    setSession(nextSession);

    const tracker = new EditHistoryTracker({
      roomId,
      onChange: (nextRevs) => {
        if (active) setRevisions(nextRevs);
      },
    });
    historyTrackerRef.current = tracker;

    let historyReady = false;
    let metaSaveTimer: ReturnType<typeof setTimeout> | null = null;
    let bootstrapFallbackTimer: ReturnType<typeof setTimeout> | null = null;
    setBootstrapPreview(null);
    const clearBootstrapIfActive = () => {
      if (bootstrapFallbackTimer) {
        clearTimeout(bootstrapFallbackTimer);
        bootstrapFallbackTimer = null;
      }
      setBootstrapPreview((prev) => (prev ? null : prev));
    };
    const handleTextObserve = () => {
      if (!active || gateStateRef.current !== 'granted') return;
      const code = nextSession.getCode();
      if (code.length > 0) {
        if (
          languageRef.current !== 'markdown' ||
          hasNonEmptyMarkdownFragment(nextSession.yMarkdown)
        ) {
          clearBootstrapIfActive();
        } else if (!bootstrapFallbackTimer) {
          // Source-only Markdown room (yText populated without yMarkdown): keep ProgressiveMarkdownPreview
          // visible (now rendering full yText!) briefly, then hand off cleanly.
          bootstrapFallbackTimer = setTimeout(() => {
            bootstrapFallbackTimer = null;
            if (active) setBootstrapPreview((prev) => (prev ? null : prev));
          }, 600);
        }
      }
      if (historyReady) {
        tracker.scheduleIdleRecord({
          code,
          language: languageRef.current,
          authorName: localUserRef.current.name,
          authorColor: localUserRef.current.color,
        });
      }
      if (metaSaveTimer) clearTimeout(metaSaveTimer);
      metaSaveTimer = setTimeout(() => {
        if (active) {
          void persistCurrentSessionMeta({ code });
        }
      }, 1500);
    };
    nextSession.yText.observe(handleTextObserve);
    const handleMarkdownObserve = () => {
      if (!active || gateStateRef.current !== 'granted') return;
      if (hasNonEmptyMarkdownFragment(nextSession.yMarkdown)) {
        clearBootstrapIfActive();
      }
    };
    nextSession.yMarkdown.observeDeep(handleMarkdownObserve);

    if (initialKeyB64) {
      void importRoomKey(initialKeyB64).then((cryptoKey) => {
        if (!active) return;
        if (cryptoKey) {
          nextSession.setRoomKey(cryptoKey, initialKeyB64);
        } else {
          setGateState('missing-key');
        }
      });
    }

    let ctrl: AccessController | null = null;

    const initAccessController = async () => {
      let restoredSigningPair: HostSigningKeyPair | null = null;
      if (
        isHost &&
        savedHostRecord?.hostSigningPublicJwk &&
        savedHostRecord?.hostSigningPrivateJwk
      ) {
        restoredSigningPair = await importHostSigningKeyPair(
          savedHostRecord.hostSigningPublicJwk,
          savedHostRecord.hostSigningPrivateJwk,
        );
      }
      if (!active) return;

      ctrl = new AccessController({
        roomId,
        isHost,
        userName: localUserRef.current.name,
        userColor: localUserRef.current.color,
        syncMode: syncModeRef.current,
        deferNetworkWhenGranted: !isHost && gateStateRef.current === 'granted',
        roomBridge: {
          sendOverRoomP2p: (encoded) => nextSession.broadcastControlMessage(encoded),
          hasRoomP2pPeers: () => nextSession.hasConnectedP2pPeers(),
        },
        hostSigningKeyPair: restoredSigningPair,
        pinnedHostFingerprint: initialHostFp,
        initialHostSeq: isHost ? savedHostRecord?.hostSeq : undefined,
        initialApprovedMembers: isHost ? savedHostRecord?.approvedMembers : undefined,
        initialAutoApproveRole: isHost
          ? accessModeRef.current === 'e2ee-link'
            ? 'editor'
            : accessModeRef.current === 'e2ee-view'
              ? 'viewer'
              : null
          : null,
        onHostSeqChange: (seq) => {
          if (!active || !isHost) return;
          hostSeqRef.current = seq;
          const activeKey = roomKeyB64Ref.current;
          if (activeKey) {
            persistHostRecord(roomId, activeKey, accessModeRef.current, undefined, undefined, seq);
          }
        },
        onHostReady: (keyPair) => {
          if (!active) return;
          hostSigningPairRef.current = keyPair;
          hostFingerprintRef.current = keyPair.fingerprint;
          setHostFingerprint(keyPair.fingerprint);
          nextSession.updateHostIdentity(true, keyPair.fingerprint);

          const activeKey = roomKeyB64Ref.current;
          if (activeKey) {
            persistHostRecord(
              roomId,
              activeKey,
              accessModeRef.current,
              savedHostRecord?.approvedMembers ?? [],
              keyPair,
            );
          }

          // Keep browser URL in sync with #h=<hostFingerprint> in approval mode (unless viewing #s= banner)
          if (accessModeRef.current === 'approval' && !pendingSeedRef.current.snapshot) {
            const nextUrl = buildRoomUrl(window.location.href, roomId, {
              accessMode: 'approval',
              hostFingerprint: keyPair.fingerprint,
              syncMode: syncModeRef.current,
            });
            window.history.replaceState(null, '', nextUrl);
          }
          void persistCurrentSessionMeta({ hostFp: keyPair.fingerprint });
        },
        onSasCodeReady: (sas) => {
          if (active) setGuestSasCode(sas);
        },
        onPendingChange: (reqs) => {
          if (!active) return;
          setPendingRequests(reqs);
          if (reqs.length > 0) {
            showStatus(`${reqs[reqs.length - 1].name} is requesting access`);
          }
        },
        onApprovedMembersChange: (members) => {
          if (!active) return;
          setApprovedMembers(members);
          const activeKey = roomKeyB64Ref.current;
          if (isHost && activeKey) {
            persistHostRecord(roomId, activeKey, accessModeRef.current, members);
          }
        },
        onGuestGranted: ({ roomKeyB64: grantedKey, role: grantedRole, bootstrap }) => {
          if (!active) return;
          setRoomKeyB64(grantedKey);
          roomKeyB64Ref.current = grantedKey;
          setRole(grantedRole);
          roleRef.current = grantedRole;
          setGateState('granted');
          gateStateRef.current = 'granted';
          if (bootstrap && nextSession.getCode().length === 0) {
            setBootstrapPreview(bootstrap);
            setLanguage(bootstrap.lang);
            if (bootstrap.filename) {
              setUploadedFilename((cur) => cur ?? bootstrap.filename ?? null);
            }
          }
          void importRoomKey(grantedKey).then((cryptoKey) => {
            if (active && cryptoKey) {
              nextSession.setRoomKey(cryptoKey, grantedKey, {
                preferImmediateFallback: ctrl?.didUseMqttFallback() === true,
              });
              void persistCurrentSessionMeta({ keyB64: grantedKey });
              showStatus(
                grantedRole === 'viewer'
                  ? 'Approved (View-only) — synced via E2EE'
                  : 'Approved (Editor) — synced via E2EE',
              );
            }
          });
        },
        onGuestDenied: () => {
          if (!active) return;
          setGateState('denied');
        },
        onGuestRoleChanged: (nextRole) => {
          if (!active) return;
          setRole(nextRole);
          roleRef.current = nextRole;
          showStatus(
            nextRole === 'viewer'
              ? 'Host changed your role to View-only'
              : 'Host granted Edit access',
          );
        },
        onGuestRekeyed: (rotatedKeyB64) => {
          if (!active) return;
          setRoomKeyB64(rotatedKeyB64);
          roomKeyB64Ref.current = rotatedKeyB64;
          void importRoomKey(rotatedKeyB64).then((cryptoKey) => {
            if (active && cryptoKey) {
              nextSession.setRoomKey(cryptoKey, rotatedKeyB64);
              void persistCurrentSessionMeta({ keyB64: rotatedKeyB64 });
              showStatus('Room encryption key rotated by host');
            }
          });
        },
        onGuestRevoked: () => {
          if (!active) return;
          setRoomKeyB64(null);
          roomKeyB64Ref.current = null;
          setGateState('revoked');
          gateStateRef.current = 'revoked';
          clearAiChatSession(roomId);
          // Security [H-3]: purge cached local plaintext from IndexedDB immediately on revocation
          void nextSession.purgeLocalData();
          void deleteSessionAndRoomData(roomId).then(() => refreshPastSessions());
        },
        getRoomKeyB64: () => roomKeyB64Ref.current,
        getBootstrapPreview: () => nextSession.getBootstrapPreview(uploadedFilenameRef.current),
        onRoomClosed: () => {
          if (!active) return;
          setRoomKeyB64(null);
          roomKeyB64Ref.current = null;
          setEntries([]);
          setRevisions([]);
          setDrawings([]);
    setActivitySignalsEnabled(false);
    activitySignalsEnabledRef.current = false;
    setActivityEvents([]);
          setPendingRequests([]);
          setApprovedMembers([]);
          setGateState('closed');
          gateStateRef.current = 'closed';
          // Strip #k=/#h=/#s= from URL so reloading cannot resurrect the deleted room
          try {
            const cleanUrl = new URL(window.location.href);
            cleanUrl.hash = '';
            window.history.replaceState(null, '', cleanUrl.toString());
          } catch {
            // ignore
          }
          clearAiChatSession(roomId);
          void nextSession.purgeLocalData();
          void deleteSessionAndRoomData(roomId).then(() => refreshPastSessions());
          showStatus('Session deleted by host — your workspace has been reset');
        },
      });
      accessCtrlRef.current = ctrl;

      if (!isHost && (gateStateRef.current === 'waiting' || gateStateRef.current === 'missing-key')) {
        void ctrl.startKnocking(localUserRef.current.name);
      }
    };

    void initAccessController();

    const {
      isNewRoom,
      snapshot,
      gistUrl: initialGistUrl,
      gistFile: initialGistFile,
    } = pendingSeedRef.current;

    void nextSession.indexeddbReady.then(async () => {
      if (!active) return;
      let activeLang: Language = languageRef.current;
      const existingLinkedGist = nextSession.getLinkedGist();
      if (existingLinkedGist) {
        setLinkedGist(existingLinkedGist);
        if (existingLinkedGist.filename) {
          setUploadedFilename(existingLinkedGist.filename);
        }
      }
      if (roleRef.current === 'host') {
        nextSession.setTimedMode(Boolean(savedHostRecord?.timedMode), TIMED_MODE_TTL_MS);
      } else {
        const syncedTimed = nextSession.getTimedMode();
        const savedMeta = await getSession(roomId);
        if (!active) return;
        const isTimed = syncedTimed.enabled || savedMeta?.timedMode === true;
        if (isTimed) {
          timedTtlMsRef.current = syncedTimed.ttlMs;
          const seenAt =
            hostOnlineRef.current
              ? Date.now()
              : (savedMeta?.lastHostSeenAt ?? savedMeta?.updatedAt ?? Date.now());
          lastHostSeenAtRef.current = seenAt;
          if (!hostOnlineRef.current && Date.now() >= seenAt + syncedTimed.ttlMs) {
            verifyHostUntilRef.current = Date.now() + TIMED_MODE_RECHECK_GRACE_MS;
          }
          timedModeRef.current = true;
          setTimedMode(true);
          setTimedRemainingMs(Math.max(0, seenAt + syncedTimed.ttlMs - Date.now()));
        }
      }

      if (
        roleRef.current === 'host' &&
        (accessModeRef.current === 'e2ee-link' || accessModeRef.current === 'e2ee-view')
      ) {
        nextSession.setLinkAccessMode(accessModeRef.current);
      } else if (roleRef.current !== 'host' && accessModeRef.current !== 'approval') {
        const syncedLinkMode = nextSession.getLinkAccessMode();
        if (syncedLinkMode) {
          accessModeRef.current = syncedLinkMode;
          setAccessMode(syncedLinkMode);
          const nextRole: ParticipantRole = syncedLinkMode === 'e2ee-view' ? 'viewer' : 'editor';
          roleRef.current = nextRole;
          setRole(nextRole);
        }
      }

      if (snapshot) {
        nextSession.replaceContent(snapshot.code, snapshot.lang);
        activeLang = snapshot.lang;
        setLanguage(snapshot.lang);
        pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
        showStatus(`Loaded ${snapshot.lang} snapshot into room ${roomId}`);
      } else if (initialGistUrl && gateStateRef.current === 'granted' && roleRef.current !== 'viewer') {
        const parsedGist = parseGistInput(initialGistUrl);
        const alreadyLoadedSameGist =
          !isNewRoom &&
          Boolean(parsedGist) &&
          Boolean(existingLinkedGist?.url) &&
          parseGistInput(existingLinkedGist!.url)?.gistId === parsedGist!.gistId &&
          nextSession.getCode().trim().length > 0;
        if (alreadyLoadedSameGist) {
          pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
          const persistedLang = nextSession.getLanguage();
          if (persistedLang) {
            activeLang = persistedLang;
            setLanguage(persistedLang);
          }
        } else if (parsedGist) {
          showStatus('Loading GitHub Gist…');
          try {
            const auth = loadGitHubAuth();
            const gistData = await fetchGitHubGist(parsedGist.gistId, undefined, {
              token: auth?.token,
            });
            if (!active) return;
            const chosenFile = selectGistFile(
              gistData.files,
              initialGistFile ?? parsedGist.fileHint,
            );
            if (chosenFile) {
              const inferredLang = inferLanguageFromGistFile(
                chosenFile.filename,
                chosenFile.language,
              );
              nextSession.replaceContent(chosenFile.content, inferredLang);
              const linked = {
                url: gistData.htmlUrl,
                filename: chosenFile.filename,
                owner: gistData.ownerLogin,
              };
              nextSession.setLinkedGist(linked);
              setLinkedGist(linked);
              setUploadedFilename(chosenFile.filename);
              activeLang = inferredLang;
              setLanguage(inferredLang);
              pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
              showStatus(`Synced Gist ${gistData.ownerLogin}/${chosenFile.filename}`);
            } else {
              pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
            }
          } catch (err) {
            if (!active) return;
            pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
            if (isNewRoom) {
              nextSession.seedIfEmpty(getStarterCode(DEFAULT_LANGUAGE), DEFAULT_LANGUAGE);
              activeLang = nextSession.getLanguage() ?? DEFAULT_LANGUAGE;
              setLanguage(activeLang);
            }
            showStatus(
              err instanceof Error ? `Gist load failed: ${err.message}` : 'Failed to load Gist URL',
            );
          }
        } else {
          pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
          if (isNewRoom) {
            nextSession.seedIfEmpty(getStarterCode(DEFAULT_LANGUAGE), DEFAULT_LANGUAGE);
            activeLang = nextSession.getLanguage() ?? DEFAULT_LANGUAGE;
            setLanguage(activeLang);
          }
        }
      } else if (isNewRoom) {
        pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
        nextSession.seedIfEmpty(getStarterCode(DEFAULT_LANGUAGE), DEFAULT_LANGUAGE);
        activeLang = nextSession.getLanguage() ?? DEFAULT_LANGUAGE;
        setLanguage(activeLang);
      } else {
        pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
        const persistedLang = nextSession.getLanguage();
        if (persistedLang) {
          activeLang = persistedLang;
          setLanguage(persistedLang);
        }
        const persistedOut = nextSession.getOutputSnapshot();
        if (persistedOut.entries.length > 0 || persistedOut.meta.status !== 'idle') {
          setEntries(persistedOut.entries);
          setOutputMeta(persistedOut.meta);
          if (persistedOut.meta.status === 'ok' || persistedOut.meta.status === 'error') {
            setLastDurationMs(persistedOut.meta.durationMs);
            setLastRunOk(persistedOut.meta.status === 'ok');
          }
        }
        const persistedDrawings = nextSession.getDrawings();
        if (persistedDrawings.length > 0) {
          setDrawings(persistedDrawings);
        }
        const persistedActivityMode = nextSession.getActivitySignalsEnabled();
        if (persistedActivityMode) {
          activitySignalsEnabledRef.current = true;
          setActivitySignalsEnabled(true);
        }
        const persistedActivity = nextSession.getActivityEvents();
        if (persistedActivity.length > 0) {
          setActivityEvents(persistedActivity);
        }
      }

      const loadedRevs = await tracker.load();
      if (!active) return;
      historyReady = true;
      if (loadedRevs.length === 0 && gateStateRef.current === 'granted') {
        const initialCode = nextSession.getCode();
        if (initialCode.length > 0) {
          await tracker.recordNow('initial', {
            code: initialCode,
            language: activeLang,
            authorName: localUserRef.current.name,
            authorColor: localUserRef.current.color,
          });
        }
      }
      if (gateStateRef.current === 'granted') {
        await persistCurrentSessionMeta({ code: nextSession.getCode(), lang: activeLang });
      }
    });

    return () => {
      active = false;
      if (metaSaveTimer) clearTimeout(metaSaveTimer);
      if (bootstrapFallbackTimer) clearTimeout(bootstrapFallbackTimer);
      nextSession.yText.unobserve(handleTextObserve);
      nextSession.yMarkdown.unobserveDeep(handleMarkdownObserve);
      tracker.destroy();
      historyTrackerRef.current = null;
      ctrl?.destroy();
      accessCtrlRef.current = null;
      manualP2pRef.current?.destroy();
      manualP2pRef.current = null;
      nextSession.destroy();
    };
  }, [roomId, persistCurrentSessionMeta, persistHostRecord, refreshPastSessions, showStatus]);

  // --- Handlers ---

  const handleChangeLanguage = useCallback(
    (nextLang: Language) => {
      if (roleRef.current === 'viewer') return;
      setLanguage(nextLang);
      setRemoteExternalLangFlag(false);
      const activeSession = sessionRef.current;
      setUploadedFilename(null);
      if (activeSession) {
        const currentCode = activeSession.getCode().trim();
        if (currentCode === '' || isStarterCode(currentCode)) {
          activeSession.replaceContent(getStarterCode(nextLang), nextLang);
        } else {
          activeSession.setLanguage(nextLang);
        }
        void persistCurrentSessionMeta({ code: activeSession.getCode(), lang: nextLang });
      }
      showStatus(`Runtime: ${nextLang}`);
    },
    [persistCurrentSessionMeta, showStatus],
  );

  const handleCopyRoomLink = useCallback(async () => {
    const url = buildRoomUrl(window.location.href, roomId, {
      keyB64: roomKeyB64Ref.current,
      hostFingerprint: hostFingerprintRef.current,
      accessMode: accessModeRef.current,
      syncMode: syncModeRef.current,
    });
    window.history.replaceState(null, '', url);
    setSnapshotBanner(false);
    const ok = await copyText(url);
    const transportLabel =
      syncModeRef.current === 'mqtt'
        ? 'MQTT → P2P'
        : syncModeRef.current === 'nostr'
          ? 'Nostr → P2P'
          : 'CF Worker → P2P';
    showStatus(
      ok
        ? accessModeRef.current === 'approval'
          ? `Signed approval invite copied (${transportLabel})`
          : accessModeRef.current === 'e2ee-view'
            ? `View-only link copied (${transportLabel})`
            : `Editable link copied (${transportLabel})`
        : 'Failed to copy room link',
    );
    return ok;
  }, [roomId, showStatus]);

  const handleCopySnapshotLink = useCallback(async () => {
    const code = sessionRef.current?.getCode() ?? '';
    const url = buildSnapshotUrl(window.location.href, languageRef.current, code);
    const ok = await copyText(url);
    showStatus(
      ok
        ? `Snapshot link copied (${url.length} chars, works offline)`
        : 'Failed to copy snapshot link',
    );
    return ok;
  }, [showStatus]);

  const handleCopyCode = useCallback(async () => {
    const code = sessionRef.current?.getCode() ?? '';
    if (!code) return false;
    const ok = await copyText(code);
    showStatus(ok ? 'Source code copied' : 'Copy failed');
    return ok;
  }, [showStatus]);

  const handleNewRoom = useCallback(() => {
    const nextRoom = generateRoomId();
    const nextKey = generateRoomKeyBase64Url();
    saveHostRoomRecord(nextRoom, { roomKeyB64: nextKey, accessMode: 'approval' });

    pendingSeedRef.current = { isNewRoom: true, snapshot: null, gistUrl: null, gistFile: null };
    roomKeyB64Ref.current = nextKey;
    hostFingerprintRef.current = null;
    accessModeRef.current = 'approval';
    roleRef.current = 'host';
    gateStateRef.current = 'granted';

    const nextUrl = buildRoomUrl(window.location.href, nextRoom, {
      keyB64: nextKey,
      accessMode: 'approval',
      syncMode: syncModeRef.current,
      gistUrl: null,
    });
    window.history.pushState(null, '', nextUrl);
    setLinkedGist(null);

    manualP2pRef.current?.destroy();
    manualP2pRef.current = null;
    setManualP2pStatus('idle');
    setManualP2pOfferUrl(null);
    setManualP2pOfferCode(null);
    setManualP2pAnswerCode(null);
    setManualP2pError(null);

    setRoomKeyB64(nextKey);
    setHostFingerprint(null);
    setAccessMode('approval');
    setRole('host');
    setGateState('granted');
    setPendingRequests([]);
    setApprovedMembers([]);
    setSnapshotBanner(false);
    setEntries([]);
    setOutputMeta(EMPTY_OUTPUT_META);
    setLastDurationMs(null);
    setLastRunOk(null);
    setRoomId(nextRoom);
    showStatus(`Created private room ${nextRoom} (Host Approval)`);
  }, [showStatus]);

  const handleSwitchSession = useCallback(
    (target: SessionRecord, options?: { skipPushState?: boolean }) => {
      if (target.roomId === roomId) return;
      const savedHost = loadHostRoomRecord(target.roomId);
      const nextRole: ParticipantRole = savedHost ? 'host' : target.role;
      const nextKey = savedHost?.roomKeyB64 ?? target.roomKeyB64;
      const nextMode: AccessMode = savedHost?.accessMode ?? target.accessMode;
      const nextSyncMode: SyncTransportMode = target.syncMode ?? syncModeRef.current;
      const nextHostFp = savedHost?.hostFingerprint ?? target.hostFingerprint;
      const nextGate: AccessGateState = nextKey
        ? 'granted'
        : nextMode === 'approval'
          ? 'waiting'
          : 'missing-key';

      pendingSeedRef.current = { isNewRoom: false, snapshot: null, gistUrl: null, gistFile: null };
      setLinkedGist(null);
      roomKeyB64Ref.current = nextKey;
      hostFingerprintRef.current = nextHostFp;
      accessModeRef.current = nextMode;
      syncModeRef.current = nextSyncMode;
      roleRef.current = nextRole;
      gateStateRef.current = nextGate;

      if (!options?.skipPushState) {
        const nextUrl = buildRoomUrl(window.location.href, target.roomId, {
          keyB64: nextKey,
          hostFingerprint: nextHostFp,
          accessMode: nextMode,
          syncMode: nextSyncMode,
        });
        window.history.pushState(null, '', nextUrl);
      }

      manualP2pRef.current?.destroy();
      manualP2pRef.current = null;
      setManualP2pStatus('idle');
      setManualP2pOfferUrl(null);
      setManualP2pOfferCode(null);
      setManualP2pAnswerCode(null);
      setManualP2pError(null);

      setRoomKeyB64(nextKey);
      setHostFingerprint(nextHostFp);
      setAccessMode(nextMode);
      setSyncMode(nextSyncMode);
      setRole(nextRole);
      setGateState(nextGate);
      setLanguage(target.language);
      setPendingRequests([]);
      setApprovedMembers([]);
      setSnapshotBanner(false);
      setEntries([]);
      setOutputMeta(EMPTY_OUTPUT_META);
      setLastDurationMs(null);
      setLastRunOk(null);
      setRoomId(target.roomId);
      showStatus(`Switched to room ${target.title}`);
    },
    [roomId, showStatus],
  );

  // Keep CollabSession readOnly flag synced with participant role (viewers never overwrite MQTT retained snapshots)
  useEffect(() => {
    session?.setReadOnly(role === 'viewer');
  }, [role, session]);

  // Sync room state when user navigates Back/Forward across rooms
  useEffect(() => {
    const handlePopState = () => {
      const targetRoom = parseRoomFromLocation(window.location.pathname, window.location.search);
      if (!targetRoom || targetRoom === roomId) return;
      void getSession(targetRoom).then((rec) => {
        if (rec) {
          handleSwitchSession(rec, { skipPushState: true });
        }
      });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [handleSwitchSession, roomId]);

  const handleRenamePastSession = useCallback(
    async (targetRoomId: string, nextTitle: string) => {
      await renameSession(targetRoomId, nextTitle);
      await refreshPastSessions();
      showStatus(`Renamed session to ${nextTitle}`);
    },
    [refreshPastSessions, showStatus],
  );

  const handleDeletePastSession = useCallback(
    async (targetRoomId: string) => {
      let resetBroadcasted = false;
      if (targetRoomId === roomId) {
        if (roleRef.current === 'host') {
          sessionRef.current?.clearRetainedSnapshot();
          if (accessCtrlRef.current) {
            await accessCtrlRef.current.broadcastRoomClosed(roomKeyB64Ref.current);
            resetBroadcasted = true;
          }
          await new Promise((r) => setTimeout(r, 180));
        }
        await sessionRef.current?.purgeLocalData();
      } else {
        const savedHost = loadHostRoomRecord(targetRoomId);
        if (savedHost) {
          await Promise.allSettled([
            broadcastRoomClosedForSavedRoom(targetRoomId, savedHost),
            clearRetainedSnapshotForSavedRoom(targetRoomId, savedHost.roomKeyB64),
            deleteKeyScopedIdb(targetRoomId, savedHost.roomKeyB64),
          ]);
          resetBroadcasted = true;
        } else {
          const targetSession = await getSession(targetRoomId);
          await deleteKeyScopedIdb(targetRoomId, targetSession?.roomKeyB64);
        }
      }

      await deleteSessionAndRoomData(targetRoomId);
      clearAiChatSession(targetRoomId);
      await refreshPastSessions();
      if (targetRoomId === roomId) {
        handleNewRoom();
        if (resetBroadcasted) {
          showStatus('Deleted session & reset connected clients');
        }
      } else {
        showStatus(
          resetBroadcasted
            ? `Deleted session ${targetRoomId} & reset connected clients`
            : `Removed session ${targetRoomId}`,
        );
      }
    },
    [handleNewRoom, refreshPastSessions, roomId, showStatus],
  );

  const handleClearAllLocalSessions = useCallback(async () => {
    if (roleRef.current === 'host') {
      sessionRef.current?.clearRetainedSnapshot();
      if (accessCtrlRef.current) {
        await accessCtrlRef.current.broadcastRoomClosed(roomKeyB64Ref.current);
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    const existing = await listSessions();
    const otherHostRooms = existing
      .filter((s) => s.roomId !== roomId)
      .map((s) => ({ id: s.roomId, rec: loadHostRoomRecord(s.roomId) }))
      .filter((item): item is { id: string; rec: NonNullable<typeof item.rec> } =>
        Boolean(item.rec),
      );
    if (otherHostRooms.length > 0) {
      await Promise.allSettled(
        otherHostRooms.flatMap((item) => [
          broadcastRoomClosedForSavedRoom(item.id, item.rec, { timeoutMs: 800 }),
          clearRetainedSnapshotForSavedRoom(item.id, item.rec.roomKeyB64),
        ]),
      );
    }

    await sessionRef.current?.purgeLocalData();
    await clearAllLocalData();
    clearAllAiChatSessions();
    await refreshPastSessions();
    showStatus('Cleared all local rooms, edit histories & reset hosted clients');
    handleNewRoom();
  }, [handleNewRoom, refreshPastSessions, roomId, showStatus]);

  const handleRenameUser = useCallback(
    (nextName: string) => {
      setLocalUser((prev) => {
        const updated = { ...prev, name: nextName };
        saveLocalUserName(updated.name, updated.color);
        sessionRef.current?.updateLocalUser(updated.name, updated.color);
        return updated;
      });
      showStatus(`Renamed to ${nextName}`);
    },
    [setLocalUser, showStatus],
  );

  const handleChangeUserColor = useCallback(
    (nextColor: string) => {
      const cleanColor = sanitizeHexColor(nextColor);
      markUserColorCustomized();
      setLocalUser((prev) => {
        if (prev.color.toLowerCase() === cleanColor.toLowerCase()) return prev;
        const updated = { ...prev, color: cleanColor };
        saveLocalUserName(updated.name, updated.color);
        sessionRef.current?.updateLocalUser(updated.name, updated.color);
        return updated;
      });
    },
    [setLocalUser],
  );

  // --- Edit history actions ---

  const handleSaveCheckpoint = useCallback(
    async (note?: string) => {
      const activeSession = sessionRef.current;
      const tracker = historyTrackerRef.current;
      if (!activeSession || !tracker) return;
      const rev = await tracker.recordNow(
        'checkpoint',
        {
          code: activeSession.getCode(),
          language: languageRef.current,
          authorName: localUserRef.current.name,
          authorColor: localUserRef.current.color,
        },
        note,
      );
      if (rev) {
        showStatus(`Saved checkpoint ${rev.shortHash}`);
      } else {
        showStatus('No changes since last revision');
      }
    },
    [showStatus],
  );

  const recordBeforeRun = useCallback(() => {
    const activeSession = sessionRef.current;
    const tracker = historyTrackerRef.current;
    if (!activeSession || !tracker || roleRef.current === 'viewer') return;
    void tracker.recordNow('run', {
      code: activeSession.getCode(),
      language: languageRef.current,
      authorName: localUserRef.current.name,
      authorColor: localUserRef.current.color,
    });
  }, []);

  const handleRestoreRevision = useCallback(
    async (rev: EditRevision) => {
      const activeSession = sessionRef.current;
      const tracker = historyTrackerRef.current;
      if (!activeSession || roleRef.current === 'viewer') return;

      activeSession.replaceContent(rev.code, rev.language);
      setLanguage(rev.language);
      await persistCurrentSessionMeta({ code: rev.code, lang: rev.language });
      if (tracker) {
        await tracker.recordNow(
          'restore',
          {
            code: rev.code,
            language: rev.language,
            authorName: localUserRef.current.name,
            authorColor: localUserRef.current.color,
          },
          `Restored from ${rev.shortHash}`,
        );
      }
      showStatus(`Restored revision ${rev.shortHash}`);
    },
    [persistCurrentSessionMeta, showStatus],
  );

  const handleApplyAiCode = useCallback(
    async (nextCode: string, nextLang?: Language, sourceLabel = 'AI edit') => {
      const activeSession = sessionRef.current;
      const tracker = historyTrackerRef.current;
      if (!activeSession || roleRef.current === 'viewer' || gateStateRef.current !== 'granted') {
        return;
      }

      const targetLang = nextLang ?? languageRef.current;
      const prevCode = activeSession.getCode();
      if (tracker && prevCode !== nextCode) {
        await tracker.recordNow(
          'checkpoint',
          {
            code: prevCode,
            language: languageRef.current,
            authorName: localUserRef.current.name,
            authorColor: localUserRef.current.color,
          },
          `Before ${sourceLabel}`,
        );
      }

      activeSession.undoManager.stopCapturing();
      activeSession.replaceContent(nextCode, targetLang);
      activeSession.undoManager.stopCapturing();
      if (activitySignalsEnabledRef.current && nextCode.length > 0) {
        activeSession.recordActivityEvent({
          kind: 'ai-apply',
          chars: nextCode.length,
          lines: countSnippetLines(nextCode),
          preview: buildPastePreview(nextCode),
          actorName: localUserRef.current.name,
          actorColor: localUserRef.current.color,
        });
      }
      setLanguage(targetLang);
      await persistCurrentSessionMeta({ code: nextCode, lang: targetLang });
      if (tracker && prevCode !== nextCode) {
        await tracker.recordNow(
          'checkpoint',
          {
            code: nextCode,
            language: targetLang,
            authorName: `${localUserRef.current.name} (AI)`,
            authorColor: localUserRef.current.color,
          },
          sourceLabel,
        );
      }
      showStatus(`Applied ${sourceLabel} to ${LANGUAGE_META[targetLang].filename}`);
    },
    [persistCurrentSessionMeta, showStatus],
  );

  // --- Host privacy & approval handlers ---

  // Audience 4-hour Timed Mode enforcement:
  // Keeps local copy alive while Host is online; counts down 4h once Host goes offline
  // and automatically purges local IndexedDB, history, AI chat, and URL hash on expiry.
  useEffect(() => {
    if (!timedMode || role === 'host' || gateState !== 'granted') {
      if (!timedMode || role === 'host') {
        setTimedRemainingMs(null);
      }
      return;
    }

    let cancelled = false;
    let expiredTriggered = false;

    const triggerAudienceExpiry = () => {
      if (cancelled || expiredTriggered) return;
      expiredTriggered = true;
      setRoomKeyB64(null);
      roomKeyB64Ref.current = null;
      setEntries([]);
      setRevisions([]);
      setDrawings([]);
    setActivitySignalsEnabled(false);
    activitySignalsEnabledRef.current = false;
    setActivityEvents([]);
      setPendingRequests([]);
      setApprovedMembers([]);
      setTimedRemainingMs(0);
      setGateState('expired');
      gateStateRef.current = 'expired';
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.hash = '';
        window.history.replaceState(null, '', cleanUrl.toString());
      } catch {
        // ignore
      }
      clearAiChatSession(roomId);
      void sessionRef.current?.purgeLocalData();
      void deleteSessionAndRoomData(roomId).then(() => refreshPastSessions());
      showStatus('Timed session expired (host offline > 4h) — local data deleted');
    };

    const checkRetention = () => {
      if (cancelled || expiredTriggered || roleRef.current === 'host' || !timedModeRef.current) {
        return;
      }
      const now = Date.now();
      const online = hostOnlineRef.current;
      if (online) {
        lastHostSeenAtRef.current = now;
        verifyHostUntilRef.current = null;
        if (now - lastTimedPersistAtRef.current >= 30_000) {
          lastTimedPersistAtRef.current = now;
          void persistCurrentSessionMeta({ timedMode: true, lastHostSeenAt: now });
        }
      }
      const evaluation = evaluateTimedRetention({
        timedMode: timedModeRef.current,
        isHost: false,
        hostOnline: online,
        lastHostSeenAt: lastHostSeenAtRef.current,
        now,
        ttlMs: timedTtlMsRef.current,
        verifyHostUntil: verifyHostUntilRef.current,
      });
      setTimedRemainingMs(evaluation.remainingMs);
      if (evaluation.expired) {
        triggerAudienceExpiry();
      }
    };

    checkRetention();
    const intervalMs = verifyHostUntilRef.current ? 1_000 : 15_000;
    const timer = window.setInterval(checkRetention, intervalMs);
    const handleWake = () => checkRetention();
    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('online', handleWake);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('online', handleWake);
    };
  }, [gateState, hostOnline, persistCurrentSessionMeta, refreshPastSessions, role, roomId, showStatus, timedMode]);

  const handleToggleTimedMode = useCallback(
    (enabled: boolean) => {
      if (roleRef.current !== 'host') return;
      timedModeRef.current = enabled;
      setTimedMode(enabled);
      timedTtlMsRef.current = TIMED_MODE_TTL_MS;
      sessionRef.current?.setTimedMode(enabled, TIMED_MODE_TTL_MS);
      const activeKey = roomKeyB64Ref.current;
      if (activeKey) {
        persistHostRecord(roomId, activeKey, accessModeRef.current);
      }
      void persistCurrentSessionMeta({ timedMode: enabled });
      showStatus(
        enabled
          ? 'Timed Mode enabled — audience auto-deletes 4h after host leaves'
          : 'Timed Mode disabled — normal retention restored',
      );
    },
    [persistCurrentSessionMeta, persistHostRecord, roomId, showStatus],
  );

  const handleToggleActivitySignals = useCallback(
    (enabled: boolean) => {
      if (roleRef.current !== 'host') return;
      activitySignalsEnabledRef.current = enabled;
      setActivitySignalsEnabled(enabled);
      sessionRef.current?.setActivitySignalsEnabled(enabled);
      showStatus(
        enabled
          ? 'Activity Signals enabled — paste, tab-switch & provenance logging active'
          : 'Activity Signals disabled',
      );
    },
    [showStatus],
  );

  const handleClearActivityEvents = useCallback(() => {
    if (roleRef.current !== 'host') return;
    sessionRef.current?.clearActivityEvents();
    setActivityEvents([]);
    showStatus('Activity log cleared');
  }, [showStatus]);

  const recordAfterLargePaste = useCallback(() => {
    const activeSession = sessionRef.current;
    const tracker = historyTrackerRef.current;
    if (!activeSession || !tracker || gateStateRef.current !== 'granted') return;
    void tracker.recordNow(
      'idle',
      {
        code: activeSession.getCode(),
        language: languageRef.current,
        authorName: localUserRef.current.name,
        authorColor: localUserRef.current.color,
      },
      'Large paste',
    );
  }, []);

  const handleChangeAccessMode = useCallback(
    (nextMode: AccessMode) => {
      if (roleRef.current !== 'host' || nextMode === accessModeRef.current) return;

      let activeKeyB64 = roomKeyB64Ref.current ?? generateRoomKeyBase64Url();
      let approvedPendingCount = 0;

      if (nextMode === 'approval') {
        accessCtrlRef.current?.setAutoApprove(null);
        activeKeyB64 = generateRoomKeyBase64Url();
        roomKeyB64Ref.current = activeKeyB64;
        setRoomKeyB64(activeKeyB64);
        void importRoomKey(activeKeyB64).then((cryptoKey) => {
          if (cryptoKey) {
            sessionRef.current?.setRoomKey(cryptoKey, activeKeyB64);
          }
        });
        void accessCtrlRef.current?.distributeNewKeyToApproved(activeKeyB64);
      } else {
        const guestRole: GuestRole = nextMode === 'e2ee-view' ? 'viewer' : 'editor';
        sessionRef.current?.setLinkAccessMode(nextMode);
        approvedPendingCount =
          accessCtrlRef.current?.setAutoApprove(guestRole, activeKeyB64) ?? 0;
        // Also align any previously approved guests with the new link permission
        for (const m of accessCtrlRef.current?.getApprovedMembers() ?? []) {
          if (m.role !== guestRole) {
            accessCtrlRef.current?.updateMemberRole(m.guestId, guestRole);
          }
        }
      }

      accessModeRef.current = nextMode;
      setAccessMode(nextMode);
      persistHostRecord(roomId, activeKeyB64, nextMode);

      const nextUrl = buildRoomUrl(window.location.href, roomId, {
        keyB64: activeKeyB64,
        hostFingerprint: hostFingerprintRef.current,
        accessMode: nextMode,
        syncMode: syncModeRef.current,
      });
      window.history.replaceState(null, '', nextUrl);
      void persistCurrentSessionMeta({ keyB64: activeKeyB64 });

      const pendingNote =
        approvedPendingCount > 0
          ? ` — approved ${approvedPendingCount} waiting guest${approvedPendingCount > 1 ? 's' : ''}`
          : '';
      showStatus(
        nextMode === 'approval'
          ? 'Host Approval enabled & room key rotated'
          : nextMode === 'e2ee-view'
            ? `Anyone with link can view (read-only)${pendingNote}`
            : `Anyone with link can edit (#k= link)${pendingNote}`,
      );
    },
    [persistCurrentSessionMeta, persistHostRecord, roomId, showStatus],
  );

  const handleChangeSyncMode = useCallback(
    (nextMode: SyncTransportMode) => {
      if (nextMode === syncModeRef.current) return;
      syncModeRef.current = nextMode;
      setSyncMode(nextMode);
      sessionRef.current?.setSyncMode(nextMode);
      accessCtrlRef.current?.setSyncMode(nextMode);

      const nextUrl = buildRoomUrl(window.location.href, roomId, {
        keyB64: roomKeyB64Ref.current,
        hostFingerprint: hostFingerprintRef.current,
        accessMode: accessModeRef.current,
        syncMode: nextMode,
      });
      window.history.replaceState(null, '', nextUrl);
      void persistCurrentSessionMeta();
      showStatus(
        nextMode === 'mqtt'
          ? 'Switched to MQTT → P2P (zero-Worker)'
          : nextMode === 'nostr'
            ? 'Switched to Nostr → P2P (decentralized relays)'
            : 'Switched to CF Worker → P2P (auto MQTT fallback)',
      );
    },
    [persistCurrentSessionMeta, roomId, showStatus],
  );

  const handleChangeSignalingWsUrl = useCallback(
    (rawUrl: string) => {
      const trimmed = rawUrl.trim();
      if (!trimmed) {
        saveSignalingWsUrl(null);
        setSignalingWsUrl(DEFAULT_SIGNALING_WS_URL);
        if (syncModeRef.current === 'p2p') {
          sessionRef.current?.reconnectRelay();
          accessCtrlRef.current?.reconnectRelay();
        }
        showStatus('Reset signaling Worker URL to default');
        return;
      }
      const normalized = resolveSignalingWsBaseUrl(trimmed);
      if (!/^wss?:\/\/[^\s/]+/.test(normalized)) {
        showStatus('Enter a valid wss:// or https:// signaling Worker URL');
        return;
      }
      saveSignalingWsUrl(normalized);
      setSignalingWsUrl(normalized);
      if (syncModeRef.current === 'p2p') {
        sessionRef.current?.reconnectRelay();
        accessCtrlRef.current?.reconnectRelay();
      }
      showStatus(`Updated signaling Worker URL (${normalized})`);
    },
    [showStatus],
  );

  // --- 1-on-1 Direct WebRTC via URL Hash Fallback (zero relay) ---

  const handleDisconnectManualP2p = useCallback(() => {
    manualP2pRef.current?.destroy();
    manualP2pRef.current = null;
    sessionRef.current?.attachDirectTransport(null);
    setManualP2pStatus('idle');
    setManualP2pOfferUrl(null);
    setManualP2pOfferCode(null);
    setManualP2pAnswerCode(null);
    setManualP2pError(null);
  }, []);

  const handleCreateManualP2pOffer = useCallback(async () => {
    const activeSession = sessionRef.current;
    if (!activeSession) return;

    // Security [#8]: Viewers can never mint direct P2P offers, and in Host Approval mode
    // only the Host can mint a 1-on-1 direct P2P offer containing the room key.
    if (roleRef.current === 'viewer') {
      setManualP2pError('View-only participants cannot create Direct P2P offers.');
      return;
    }
    if (accessModeRef.current === 'approval' && roleRef.current !== 'host') {
      setManualP2pError('Only the Host can create Direct P2P offers in Host Approval mode.');
      return;
    }

    manualP2pRef.current?.destroy();
    manualP2pRef.current = null;
    setManualP2pError(null);
    setManualP2pAnswerCode(null);
    setManualP2pStatus('creating-offer');

    const link = new ManualP2pTransport({
      senderId: activeSession.doc.clientID,
      onOpen: () => {
        setManualP2pStatus('connected');
        sessionRef.current?.attachDirectTransport(link);
        showStatus('1-on-1 Direct WebRTC connected (zero relay)');
      },
      onClose: () => {
        if (manualP2pRef.current === link) {
          sessionRef.current?.attachDirectTransport(null);
          setManualP2pStatus('idle');
          showStatus('Direct WebRTC peer disconnected');
        }
      },
      onMessage: (payload) => {
        sessionRef.current?.handleDirectWire(payload);
      },
    });
    manualP2pRef.current = link;

    try {
      const offerRole: GuestRole = accessModeRef.current === 'e2ee-view' ? 'viewer' : 'editor';
      const { offerCode, offerUrl } = await link.createOffer(
        roomId,
        window.location.href,
        roomKeyB64Ref.current,
        offerRole,
      );
      setManualP2pOfferCode(offerCode);
      setManualP2pOfferUrl(offerUrl);
      setManualP2pStatus('awaiting-answer');
      showStatus(
        offerRole === 'viewer'
          ? 'View-only Direct P2P Offer ready — share URL or code with peer'
          : 'Direct P2P Offer ready — share URL or code with peer',
      );
    } catch (err) {
      link.destroy();
      manualP2pRef.current = null;
      setManualP2pStatus('error');
      setManualP2pError(err instanceof Error ? err.message : 'Failed to create P2P offer.');
    }
  }, [roomId, showStatus]);

  const handleAcceptManualP2pAnswer = useCallback(
    async (rawAnswer: string) => {
      const link = manualP2pRef.current;
      if (!link) {
        setManualP2pError('Create an Offer first.');
        return;
      }
      setManualP2pError(null);
      try {
        await link.acceptAnswer(rawAnswer);
        showStatus('Answer accepted — establishing direct WebRTC channel…');
      } catch (err) {
        setManualP2pError(err instanceof Error ? err.message : 'Failed to accept P2P answer.');
      }
    },
    [showStatus],
  );

  const handleAcceptManualP2pOffer = useCallback(
    async (rawOffer: string) => {
      const activeSession = sessionRef.current;
      if (!activeSession) return;

      const decodedCheck = decodeManualP2pSignal(rawOffer);
      if (!decodedCheck || decodedCheck.type !== 'offer') {
        setManualP2pStatus('error');
        setManualP2pError('Invalid P2P offer link or code.');
        return;
      }
      if (decodedCheck.roomId !== roomId) {
        setManualP2pStatus('error');
        setManualP2pError(
          `Offer belongs to room "${decodedCheck.roomId}", not current room "${roomId}".`,
        );
        return;
      }
      // Security [#1]: NEVER accept an offer whose encryption key conflicts with our existing room key
      if (
        roomKeyB64Ref.current &&
        decodedCheck.roomKeyB64 &&
        decodedCheck.roomKeyB64 !== roomKeyB64Ref.current
      ) {
        setManualP2pStatus('error');
        setManualP2pError('Rejected P2P offer: encryption key does not match this room.');
        showStatus('Rejected P2P offer: encryption key mismatch');
        return;
      }

      manualP2pRef.current?.destroy();
      manualP2pRef.current = null;
      setManualP2pError(null);
      setManualP2pOfferUrl(null);
      setManualP2pOfferCode(null);
      setManualP2pStatus('creating-answer');

      const link = new ManualP2pTransport({
        senderId: activeSession.doc.clientID,
        onOpen: () => {
          setManualP2pStatus('connected');
          sessionRef.current?.attachDirectTransport(link);
          showStatus('1-on-1 Direct WebRTC connected (zero relay)');
        },
        onClose: () => {
          if (manualP2pRef.current === link) {
            sessionRef.current?.attachDirectTransport(null);
            setManualP2pStatus('idle');
            showStatus('Direct WebRTC peer disconnected');
          }
        },
        onMessage: (payload) => {
          sessionRef.current?.handleDirectWire(payload);
        },
      });
      manualP2pRef.current = link;

      try {
        const {
          answerCode,
          roomKeyB64: offerKey,
          role: offerRole,
        } = await link.acceptOfferAndCreateAnswer(rawOffer);
        if (offerKey && !roomKeyB64Ref.current) {
          roomKeyB64Ref.current = offerKey;
          setRoomKeyB64(offerKey);
          if (offerRole === 'viewer' && roleRef.current !== 'host') {
            roleRef.current = 'viewer';
            setRole('viewer');
          }
          const cryptoKey = await importRoomKey(offerKey);
          if (cryptoKey) {
            sessionRef.current?.setRoomKey(cryptoKey, offerKey);
          }
        }
        setManualP2pAnswerCode(answerCode);
        setManualP2pStatus('awaiting-host');
        showStatus('Answer code ready — send back to Host to connect');
      } catch (err) {
        link.destroy();
        manualP2pRef.current = null;
        setManualP2pStatus('error');
        setManualP2pError(err instanceof Error ? err.message : 'Invalid P2P offer.');
      }
    },
    [showStatus],
  );

  // Auto-process an incoming #p2p=<offer> URL hash once the room session is ready
  useEffect(() => {
    const rawOffer = pendingManualOfferRef.current;
    if (!rawOffer || !session) return;
    pendingManualOfferRef.current = null;
    void handleAcceptManualP2pOffer(rawOffer);
  }, [handleAcceptManualP2pOffer, session]);

  const handleApproveRequest = useCallback(
    (guestId: string, guestRole: GuestRole) => {
      const key = roomKeyB64Ref.current;
      if (!key) return;
      void accessCtrlRef.current?.approveRequest(guestId, guestRole, key).then((ok) => {
        if (ok) {
          showStatus(`Approved guest as ${guestRole === 'viewer' ? 'View-only' : 'Editor'}`);
        }
      });
    },
    [showStatus],
  );

  const handleDenyRequest = useCallback(
    (guestId: string) => {
      if (accessCtrlRef.current?.denyRequest(guestId)) {
        showStatus('Access request denied');
      }
    },
    [showStatus],
  );

  const handleUpdateMemberRole = useCallback(
    (guestId: string, nextRole: GuestRole) => {
      if (accessCtrlRef.current?.updateMemberRole(guestId, nextRole)) {
        showStatus(`Updated member role to ${nextRole === 'viewer' ? 'View-only' : 'Editor'}`);
      }
    },
    [showStatus],
  );

  const handleRevokeMember = useCallback(
    (guestId: string) => {
      const rotatedKey = generateRoomKeyBase64Url();
      roomKeyB64Ref.current = rotatedKey;
      setRoomKeyB64(rotatedKey);
      persistHostRecord(roomId, rotatedKey, accessModeRef.current);

      // Sync URL in E2EE Link mode so reloading doesn't revert to old key
      const nextUrl = buildRoomUrl(window.location.href, roomId, {
        keyB64: rotatedKey,
        hostFingerprint: hostFingerprintRef.current,
        accessMode: accessModeRef.current,
        syncMode: syncModeRef.current,
      });
      window.history.replaceState(null, '', nextUrl);

      // Send signed `revoked` + ECDH-wrapped `rekey` over the STILL-OPEN room P2P channel FIRST,
      // then rotate the local CollabSession key & opaque topic so active peers transition purely P2P.
      void (async () => {
        const [ok, cryptoKey] = await Promise.all([
          accessCtrlRef.current?.revokeMemberAndRekey(guestId, rotatedKey) ?? Promise.resolve(false),
          importRoomKey(rotatedKey),
        ]);
        if (cryptoKey) {
          sessionRef.current?.setRoomKey(cryptoKey, rotatedKey);
        }
        if (ok) {
          void persistCurrentSessionMeta({ keyB64: rotatedKey });
          showStatus('Member revoked & room key rotated');
        }
      })();
    },
    [persistCurrentSessionMeta, persistHostRecord, roomId, showStatus],
  );

  const handleGuestRequestAccess = useCallback(
    (displayName: string) => {
      setLocalUser((prev) => {
        const updated = { ...prev, name: displayName };
        saveLocalUserName(updated.name, updated.color);
        sessionRef.current?.updateLocalUser(updated.name, updated.color);
        return updated;
      });
      setGateState('waiting');
      gateStateRef.current = 'waiting';
      void accessCtrlRef.current?.startKnocking(displayName);
      showStatus('Access request sent to host');
    },
    [setLocalUser, showStatus],
  );

  const handleSetLinkedGist = useCallback(
    (gist: { url: string; filename?: string; owner?: string } | null) => {
      setLinkedGist(gist);
      sessionRef.current?.setLinkedGist(gist);
      const nextUrl = buildRoomUrl(window.location.href, roomId, {
        keyB64: roomKeyB64Ref.current,
        hostFingerprint: hostFingerprintRef.current,
        accessMode: accessModeRef.current,
        syncMode: syncModeRef.current,
        gistUrl: gist?.url ?? null,
      });
      window.history.replaceState(null, '', nextUrl);
    },
    [roomId],
  );

  const handleLoadGistUrl = useCallback(
    async (rawUrl: string, token?: string | null): Promise<GitHubGistData> => {
      if (roleRef.current === 'viewer') {
        throw new Error('View-only guests cannot overwrite the room with a Gist.');
      }
      const parsed = parseGistInput(rawUrl);
      if (!parsed) {
        throw new Error('Enter a valid https://gist.github.com/<user>/<id> URL or Gist ID.');
      }
      const gistData = await fetchGitHubGist(parsed.gistId, undefined, {
        token: token ?? loadGitHubAuth()?.token,
        bypassCache: true,
      });
      const firstFile = selectGistFile(gistData.files, parsed.fileHint);
      if (!firstFile) {
        throw new Error('This Gist has no files.');
      }
      const inferredLang = inferLanguageFromGistFile(firstFile.filename, firstFile.language);
      const activeSession = sessionRef.current;
      setUploadedFilename(firstFile.filename);
      if (activeSession) {
        if (historyTrackerRef.current) {
          await historyTrackerRef.current.recordNow('checkpoint', {
            code: activeSession.getCode(),
            language: languageRef.current,
            authorName: localUserRef.current.name,
            authorColor: localUserRef.current.color,
          });
        }
        activeSession.replaceContent(firstFile.content, inferredLang);
        const linked = {
          url: gistData.htmlUrl,
          filename: firstFile.filename,
          owner: gistData.ownerLogin,
        };
        handleSetLinkedGist(linked);
        setLanguage(inferredLang);
        setRemoteExternalLangFlag(false);
        await persistCurrentSessionMeta({ code: firstFile.content, lang: inferredLang });
        if (historyTrackerRef.current) {
          await historyTrackerRef.current.recordNow('checkpoint', {
            code: firstFile.content,
            language: inferredLang,
            authorName: localUserRef.current.name,
            authorColor: localUserRef.current.color,
          });
        }
      }
      showStatus(`Loaded Gist ${gistData.ownerLogin}/${firstFile.filename}`);
      return gistData;
    },
    [handleSetLinkedGist, persistCurrentSessionMeta, showStatus],
  );

  const handleImportFile = useCallback(
    async (file: File): Promise<FileImportResult> => {
      if (roleRef.current === 'viewer') {
        const error = 'View-only guests cannot upload files.';
        showStatus(error);
        return { ok: false, error };
      }
      const parsed = await readImportedFile(file, languageRef.current);
      if (!parsed.ok) {
        showStatus(parsed.error);
        return parsed;
      }

      const activeSession = sessionRef.current;
      if (activeSession) {
        const prevCode = activeSession.getCode();
        if (historyTrackerRef.current && prevCode !== parsed.content) {
          await historyTrackerRef.current.recordNow(
            'checkpoint',
            {
              code: prevCode,
              language: languageRef.current,
              authorName: localUserRef.current.name,
              authorColor: localUserRef.current.color,
            },
            `Before upload ${parsed.filename}`,
          );
        }
        activeSession.undoManager.stopCapturing();
        activeSession.replaceContent(parsed.content, parsed.language);
        activeSession.undoManager.stopCapturing();
        setLanguage(parsed.language);
        setUploadedFilename(parsed.filename);
        setRemoteExternalLangFlag(false);
        await persistCurrentSessionMeta({ code: parsed.content, lang: parsed.language });
        if (historyTrackerRef.current && prevCode !== parsed.content) {
          await historyTrackerRef.current.recordNow(
            'checkpoint',
            {
              code: parsed.content,
              language: parsed.language,
              authorName: localUserRef.current.name,
              authorColor: localUserRef.current.color,
            },
            `Upload ${parsed.filename}`,
          );
        }
      }

      showStatus(
        `Uploaded ${parsed.filename} (${LANGUAGE_META[parsed.language].label}, ${formatFileSize(parsed.sizeBytes)})`,
      );
      return parsed;
    },
    [persistCurrentSessionMeta, showStatus],
  );

  const buildGistShareUrl = useCallback(
    (gistUrl: string) =>
      buildRoomUrl(window.location.href, roomId, {
        keyB64: roomKeyB64Ref.current,
        hostFingerprint: hostFingerprintRef.current,
        accessMode: accessModeRef.current,
        syncMode: syncModeRef.current,
        gistUrl,
      }),
    [roomId],
  );

  return {
    roomId,
    hostFingerprint,
    session,
    sessionRef,
    accessMode,
    timedMode,
    hostOnline,
    timedRemainingMs,
    syncMode,
    signalingWsUrl,
    activeSyncTransport,
    manualP2pStatus,
    manualP2pOfferUrl,
    manualP2pOfferCode,
    manualP2pAnswerCode,
    manualP2pError,
    hasInitialManualOffer: Boolean(initialRouteRef.current?.pendingManualOffer),
    role,
    roleRef,
    gateState,
    guestSasCode,
    pendingRequests,
    approvedMembers,
    language,
    languageRef,
    linkedGist,
    uploadedFilename,
    bootstrapPreview,
    remoteExternalLangFlag,
    clearRemoteExternalLangFlag: () => setRemoteExternalLangFlag(false),
    syncState,
    peers,
    entries,
    setEntries,
    outputMeta,
    setOutputMeta,
    lastDurationMs,
    setLastDurationMs,
    lastRunOk,
    setLastRunOk,
    snapshotBanner,
    setSnapshotBanner,
    pastSessions,
    revisions,
    drawings,
    activitySignalsEnabled,
    activityEvents,
    handleChangeLanguage,
    handleCopyRoomLink,
    handleCopySnapshotLink,
    handleCopyCode,
    handleNewRoom,
    handleSwitchSession,
    handleRenamePastSession,
    handleDeletePastSession,
    handleClearAllLocalSessions,
    handleRenameUser,
    handleChangeUserColor,
    handleSaveCheckpoint,
    recordBeforeRun,
    handleRestoreRevision,
    handleApplyAiCode,
    handleChangeAccessMode,
    handleToggleTimedMode,
    handleToggleActivitySignals,
    handleClearActivityEvents,
    recordAfterLargePaste,
    handleChangeSyncMode,
    handleChangeSignalingWsUrl,
    handleCreateManualP2pOffer,
    handleAcceptManualP2pOffer,
    handleAcceptManualP2pAnswer,
    handleDisconnectManualP2p,
    handleApproveRequest,
    handleDenyRequest,
    handleUpdateMemberRole,
    handleRevokeMember,
    handleGuestRequestAccess,
    handleLoadGistUrl,
    handleSetLinkedGist,
    handleImportFile,
    buildGistShareUrl,
  };
}
