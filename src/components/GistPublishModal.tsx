import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { copyText } from '@/lib/clipboard';
import { LANGUAGE_META } from '@/lib/defaults';
import { deriveMarkdownFilenameFromSource } from '@/lib/markdownOutline';
import {
  CLASSIC_GIST_PAT_URL,
  FINE_GRAINED_PAT_URL,
  clearGitHubAuth,
  createGitHubGist,
  fetchGitHubGist,
  loadDeviceFlowConfig,
  loadGitHubAuth,
  parseGistInput,
  pollGitHubDeviceToken,
  requestGitHubDeviceCode,
  saveDeviceFlowConfig,
  saveGitHubAuth,
  updateGitHubGist,
  verifyGitHubToken,
  type GitHubDeviceCodeResponse,
  type GitHubGistData,
  type StoredGitHubAuth,
} from '@/lib/githubGist';
import type { Language, ParticipantRole } from '@/types';

interface GistPublishModalProps {
  open: boolean;
  onClose: () => void;
  language: Language;
  currentCode: string;
  role: ParticipantRole;
  linkedGist: { url: string; filename?: string; owner?: string } | null;
  onLoadGistUrl: (rawUrl: string, token?: string | null) => Promise<GitHubGistData>;
  onSetLinkedGist: (gist: { url: string; filename?: string; owner?: string } | null) => void;
  buildGistShareUrl: (gistUrl: string) => string;
  onStatusMessage: (msg: string) => void;
}

export function GistPublishModal({
  open,
  onClose,
  language,
  currentCode,
  role,
  linkedGist,
  onLoadGistUrl,
  onSetLinkedGist,
  buildGistShareUrl,
  onStatusMessage,
}: GistPublishModalProps) {
  const [auth, setAuth] = useState<StoredGitHubAuth | null>(() => loadGitHubAuth());
  const [authMethod, setAuthMethod] = useState<'device-flow' | 'pat'>('device-flow');

  // Scheme A: GitHub Device Flow state
  const [deviceClientId, setDeviceClientId] = useState(() => loadDeviceFlowConfig().clientId);
  const [deviceProxyUrl, setDeviceProxyUrl] = useState(() => loadDeviceFlowConfig().proxyUrl);
  const [deviceCodeState, setDeviceCodeState] = useState<GitHubDeviceCodeResponse | null>(null);
  const [devicePolling, setDevicePolling] = useState(false);
  const [deviceCodeCopied, setDeviceCodeCopied] = useState(false);

  // Scheme B: Fine-grained / Gist-only PAT state
  const [patInput, setPatInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Load from ?gist-url=... state
  const [loadUrlInput, setLoadUrlInput] = useState('');
  const [loadingGist, setLoadingGist] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Publish / Update form state
  const [filename, setFilename] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [lastPublished, setLastPublished] = useState<GitHubGistData | null>(null);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [verifyingOwnership, setVerifyingOwnership] = useState(false);
  const [verifiedOwnedGists, setVerifiedOwnedGists] = useState<
    Record<string, { owner: string; filename: string; description: string }>
  >({});

  const pollAbortRef = useRef<AbortController | null>(null);

  const stopDevicePolling = useCallback(() => {
    pollAbortRef.current?.abort();
    pollAbortRef.current = null;
    setDevicePolling(false);
    setDeviceCodeState(null);
  }, []);

  useEffect(() => {
    if (!open) {
      stopDevicePolling();
      return;
    }
    setAuth(loadGitHubAuth());
    const cfg = loadDeviceFlowConfig();
    setDeviceClientId(cfg.clientId);
    setDeviceProxyUrl(cfg.proxyUrl);
    const defaultFilename =
      language === 'markdown'
        ? deriveMarkdownFilenameFromSource(currentCode)
        : LANGUAGE_META[language].filename;
    setFilename(linkedGist?.filename || defaultFilename);
    setLoadUrlInput(linkedGist?.url || '');
    setAuthError(null);
    setLoadError(null);
    setPublishError(null);
    setLastPublished(null);
  }, [language, linkedGist, open, stopDevicePolling]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open]);

  useEffect(() => () => stopDevicePolling(), [stopDevicePolling]);

  if (!open) return null;

  const parsedLinked = linkedGist ? parseGistInput(linkedGist.url) : null;
  // Security [#4]: Never trust Yjs `linkedGist.owner` (any peer can edit yMeta) or blank owners.
  // Only enable "Update Linked Gist" for Gists whose ownership was verified via GitHub API in this session.
  const verifiedLinkedMeta = parsedLinked ? verifiedOwnedGists[parsedLinked.gistId] : undefined;
  const canUpdateLinked = Boolean(
    auth &&
      parsedLinked &&
      verifiedLinkedMeta &&
      verifiedLinkedMeta.owner.toLowerCase() === auth.login.toLowerCase(),
  );

  const handleVerifyLinkedGist = async () => {
    if (!auth || !parsedLinked) return;
    setPublishError(null);
    setVerifyingOwnership(true);
    try {
      const remote = await fetchGitHubGist(parsedLinked.gistId, undefined, {
        token: auth.token,
        bypassCache: true,
      });
      if (remote.ownerLogin.toLowerCase() !== auth.login.toLowerCase()) {
        setPublishError(
          `Cannot update: Gist ${remote.id.slice(0, 8)} belongs to @${remote.ownerLogin}, not @${auth.login}.`,
        );
        return;
      }
      setVerifiedOwnedGists((prev) => ({
        ...prev,
        [remote.id]: {
          owner: remote.ownerLogin,
          filename: remote.files[0]?.filename || filename,
          description: remote.description,
        },
      }));
      onStatusMessage(`Verified ownership of Gist ${remote.ownerLogin}/${remote.id.slice(0, 8)}`);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Failed to verify Gist ownership.');
    } finally {
      setVerifyingOwnership(false);
    }
  };

  const handleLoadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadError(null);
    if (!loadUrlInput.trim()) {
      setLoadError('Paste a GitHub Gist URL (e.g. https://gist.github.com/user/id).');
      return;
    }
    setLoadingGist(true);
    try {
      const loaded = await onLoadGistUrl(loadUrlInput, auth?.token);
      setFilename(loaded.files[0]?.filename || LANGUAGE_META[language].filename);
      setDescription(loaded.description);
      if (auth && loaded.ownerLogin.toLowerCase() === auth.login.toLowerCase()) {
        setVerifiedOwnedGists((prev) => ({
          ...prev,
          [loaded.id]: {
            owner: loaded.ownerLogin,
            filename: loaded.files[0]?.filename || LANGUAGE_META[language].filename,
            description: loaded.description,
          },
        }));
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Gist.');
    } finally {
      setLoadingGist(false);
    }
  };

  const handleConnectPat = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const profile = await verifyGitHubToken(patInput);
      const nextAuth: StoredGitHubAuth = {
        token: patInput.trim(),
        login: profile.login,
        avatarUrl: profile.avatarUrl,
        method: 'pat',
      };
      saveGitHubAuth(nextAuth);
      setAuth(nextAuth);
      setPatInput('');
      onStatusMessage(`Connected GitHub as @${profile.login}`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to verify token.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleStartDeviceFlow = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    stopDevicePolling();

    const clientId = deviceClientId.trim();
    const proxyUrl = deviceProxyUrl.trim();
    if (!clientId || !proxyUrl) {
      setAuthError('Enter both your GitHub OAuth Client ID and stateless CORS Proxy Worker URL.');
      return;
    }

    const controller = new AbortController();
    pollAbortRef.current = controller;
    setAuthLoading(true);

    try {
      const codeRes = await requestGitHubDeviceCode({
        clientId,
        proxyUrl,
        scope: 'gist',
        signal: controller.signal,
      });
      saveDeviceFlowConfig({ clientId, proxyUrl });
      setDeviceCodeState(codeRes);
      setAuthLoading(false);
      setDevicePolling(true);

      let intervalSec = codeRes.interval;
      const deadline = Date.now() + codeRes.expiresIn * 1000;

      while (!controller.signal.aborted && Date.now() < deadline) {
        await new Promise<void>((resolve) => {
          const t = window.setTimeout(resolve, intervalSec * 1000);
          controller.signal.addEventListener(
            'abort',
            () => {
              window.clearTimeout(t);
              resolve();
            },
            { once: true },
          );
        });
        if (controller.signal.aborted) return;

        const pollRes = await pollGitHubDeviceToken({
          clientId,
          proxyUrl,
          deviceCode: codeRes.deviceCode,
          signal: controller.signal,
        });

        if (pollRes.status === 'pending') {
          continue;
        }
        if (pollRes.status === 'slow_down') {
          intervalSec = Math.max(intervalSec + 5, pollRes.interval);
          continue;
        }
        if (pollRes.status === 'ok') {
          const profile = await verifyGitHubToken(pollRes.accessToken, controller.signal);
          const nextAuth: StoredGitHubAuth = {
            token: pollRes.accessToken,
            login: profile.login,
            avatarUrl: profile.avatarUrl,
            method: 'device-flow',
          };
          saveGitHubAuth(nextAuth);
          setAuth(nextAuth);
          stopDevicePolling();
          onStatusMessage(`Signed in with GitHub Device Flow as @${profile.login}`);
          return;
        }

        setAuthError(pollRes.message);
        stopDevicePolling();
        return;
      }

      if (!controller.signal.aborted) {
        setAuthError('Device code expired. Please try again.');
        stopDevicePolling();
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setAuthError(err instanceof Error ? err.message : 'GitHub Device Flow failed.');
        setAuthLoading(false);
        stopDevicePolling();
      }
    }
  };

  const handleSignOut = () => {
    clearGitHubAuth();
    setAuth(null);
    stopDevicePolling();
    onStatusMessage('Signed out of GitHub Gist');
  };

  const handlePublish = async (mode: 'create' | 'update') => {
    if (!auth) return;
    if (mode === 'update' && !canUpdateLinked) {
      setPublishError('Verify ownership of the linked Gist before updating.');
      return;
    }
    setPublishError(null);
    setPublishing(true);
    try {
      const targetFilename = filename.trim() || LANGUAGE_META[language].filename;
      const result =
        mode === 'update' && parsedLinked
          ? await updateGitHubGist(auth.token, parsedLinked.gistId, {
              filename: targetFilename,
              content: currentCode,
              description,
            })
          : await createGitHubGist(auth.token, {
              filename: targetFilename,
              content: currentCode,
              description,
              isPublic,
            });

      setLastPublished(result);
      setVerifiedOwnedGists((prev) => ({
        ...prev,
        [result.id]: {
          owner: result.ownerLogin,
          filename: result.files[0]?.filename || targetFilename,
          description: result.description,
        },
      }));
      onSetLinkedGist({
        url: result.htmlUrl,
        filename: result.files[0]?.filename || targetFilename,
        owner: result.ownerLogin,
      });
      setLoadUrlInput(result.htmlUrl);
      onStatusMessage(
        mode === 'update'
          ? `Updated Gist ${result.ownerLogin}/${targetFilename}`
          : `Published Gist ${result.ownerLogin}/${targetFilename}`,
      );
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : 'Failed to publish Gist.');
    } finally {
      setPublishing(false);
    }
  };

  const handleCopySyncUrl = async (gistUrl: string) => {
    const shareUrl = buildGistShareUrl(gistUrl);
    const ok = await copyText(shareUrl);
    if (ok) {
      setCopiedShareLink(true);
      onStatusMessage('Copied room link with ?gist-url= sync parameter');
      window.setTimeout(() => setCopiedShareLink(false), 1800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gist-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-[540px] flex-col overflow-hidden rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] shadow-[var(--shadow-overlay)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <FileCode2 className="h-4 w-4 shrink-0 text-[var(--accent-fg)]" aria-hidden="true" />
            <h2
              id="gist-modal-title"
              className="text-[14px] font-semibold text-[var(--fg-default)] m-0 truncate"
            >
              GitHub Gist Sync &amp; Publish
            </h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close Gist dialog"
            className="h-[28px] w-[28px]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 1. Load & Sync via ?gist-url=... (Zero Auth) */}
          <section className="space-y-2.5 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Download className="h-3.5 w-3.5 text-[var(--accent-fg)]" aria-hidden="true" />
                <h3 className="text-[12.5px] font-semibold text-[var(--fg-default)] m-0">
                  Load &amp; Sync Gist into Room
                </h3>
              </div>
              <Badge variant="success" className="font-mono text-[10.5px]">
                No login needed
              </Badge>
            </div>
            <p className="text-[12px] text-[var(--fg-muted)] m-0 leading-relaxed">
              Paste any public or secret Gist URL — or share a room link with{' '}
              <code className="rounded bg-[var(--bg-canvas-inset)] px-1 py-0.5 font-mono text-[11px] text-[var(--fg-default)]">
                ?gist-url=...
              </code>
              . Peers receive the synced document over Yjs automatically.
            </p>

            <form onSubmit={(e) => void handleLoadSubmit(e)} className="flex items-center gap-2">
              <Input
                value={loadUrlInput}
                onChange={(e) => {
                  setLoadUrlInput(e.target.value);
                  setLoadError(null);
                }}
                placeholder="https://gist.github.com/user/gist-id"
                aria-label="Gist URL to load into room"
                disabled={role === 'viewer' || loadingGist}
                className="h-[30px] flex-1 font-mono text-[12px]"
              />
              <Button
                type="submit"
                size="sm"
                disabled={role === 'viewer' || loadingGist}
                className="h-[30px] shrink-0"
              >
                {loadingGist ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Load</span>
              </Button>
            </form>

            {loadError && (
              <p className="text-[11.5px] text-[var(--danger-fg)] m-0">{loadError}</p>
            )}

            {linkedGist && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--border-muted)] bg-[var(--bg-canvas-default)] px-2.5 py-2 text-[11.5px]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--success-fg)]" aria-hidden="true" />
                  <span className="font-mono text-[var(--fg-default)] truncate">
                    {linkedGist.owner
                      ? `${linkedGist.owner} / ${linkedGist.filename ?? 'gist'}`
                      : linkedGist.url}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleCopySyncUrl(linkedGist.url)}
                    className="h-[24px] px-2 text-[11px]"
                  >
                    {copiedShareLink ? (
                      <Check className="h-3 w-3 text-[var(--success-fg)]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{copiedShareLink ? 'Copied' : 'Copy ?gist-url='}</span>
                  </Button>
                  <a
                    href={linkedGist.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-[24px] items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium text-[var(--accent-fg)] hover:bg-[var(--control-bg-hover)] no-underline"
                  >
                    <span>Open</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            )}
          </section>

          {/* 2. Publish / Update to GitHub Gist */}
          <section className="space-y-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <CloudUpload className="h-3.5 w-3.5 text-[var(--accent-fg)]" aria-hidden="true" />
                <h3 className="text-[12.5px] font-semibold text-[var(--fg-default)] m-0">
                  Publish / Update GitHub Gist
                </h3>
              </div>
              {auth && (
                <div className="flex items-center gap-1.5">
                  <Badge variant="done" className="font-mono text-[10.5px]">
                    @{auth.login}
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleSignOut}
                    className="h-[22px] px-1.5 text-[11px] text-[var(--fg-muted)]"
                    title="Sign out and clear local GitHub token"
                  >
                    <LogOut className="h-3 w-3" aria-hidden="true" />
                    <span>Sign out</span>
                  </Button>
                </div>
              )}
            </div>

            {!auth ? (
              <div className="space-y-3">
                {/* Scheme A vs Scheme B Switch */}
                <div
                  className="grid grid-cols-2 gap-1.5 rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] p-1"
                  role="tablist"
                  aria-label="GitHub authentication method"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMethod === 'device-flow'}
                    onClick={() => {
                      setAuthMethod('device-flow');
                      setAuthError(null);
                    }}
                    className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[4px] text-[12px] font-medium cursor-pointer transition-colors ${
                      authMethod === 'device-flow'
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Device Flow (A)</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authMethod === 'pat'}
                    onClick={() => {
                      setAuthMethod('pat');
                      setAuthError(null);
                      stopDevicePolling();
                    }}
                    className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[4px] text-[12px] font-medium cursor-pointer transition-colors ${
                      authMethod === 'pat'
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)]'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg-default)]'
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Gist Token (B)</span>
                  </button>
                </div>

                {authMethod === 'device-flow' ? (
                  <div className="space-y-2.5">
                    <p className="text-[11.5px] text-[var(--fg-muted)] m-0 leading-relaxed">
                      Official GitHub OAuth Device Flow (no <code className="font-mono">client_secret</code>
                      ). Because <code className="font-mono">github.com/login/device/code</code> omits
                      browser CORS headers, enter your OAuth App Client ID and stateless Cloudflare Worker
                      CORS proxy URL (template included in{' '}
                      <code className="font-mono">workers/github-device-proxy/worker.js</code>).
                    </p>

                    {!deviceCodeState ? (
                      <form onSubmit={(e) => void handleStartDeviceFlow(e)} className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <Input
                            value={deviceClientId}
                            onChange={(e) => setDeviceClientId(e.target.value)}
                            placeholder="OAuth App Client ID (Ov23li...)"
                            aria-label="GitHub OAuth Client ID"
                            className="h-[30px] font-mono text-[11.5px]"
                          />
                          <Input
                            value={deviceProxyUrl}
                            onChange={(e) => setDeviceProxyUrl(e.target.value)}
                            placeholder="https://your-proxy.workers.dev"
                            aria-label="Device Flow CORS Proxy URL"
                            className="h-[30px] font-mono text-[11.5px]"
                          />
                        </div>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={authLoading}
                          className="w-full h-[32px]"
                        >
                          {authLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Sign in with GitHub Device Flow</span>
                        </Button>
                      </form>
                    ) : (
                      <div className="rounded-[8px] border border-[var(--accent-muted)] bg-[var(--bg-canvas-default)] p-3 space-y-2.5 text-center">
                        <p className="text-[12px] text-[var(--fg-muted)] m-0">
                          Copy this 8-character code and authorize on GitHub:
                        </p>
                        <div className="flex items-center justify-center gap-2">
                          <code className="rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-subtle)] px-3 py-1.5 font-mono text-[18px] font-bold tracking-[0.14em] text-[var(--fg-default)]">
                            {deviceCodeState.userCode}
                          </code>
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            onClick={async () => {
                              const ok = await copyText(deviceCodeState.userCode);
                              if (ok) {
                                setDeviceCodeCopied(true);
                                window.setTimeout(() => setDeviceCodeCopied(false), 1600);
                              }
                            }}
                          >
                            {deviceCodeCopied ? (
                              <Check className="h-3.5 w-3.5 text-[var(--success-fg)]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{deviceCodeCopied ? 'Copied' : 'Copy'}</span>
                          </Button>
                        </div>
                        <div className="flex items-center justify-center gap-2">
                          <a
                            href={deviceCodeState.verificationUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-[30px] items-center gap-1.5 rounded-[6px] bg-[var(--accent-emphasis)] px-3 text-[12px] font-medium text-[var(--fg-on-emphasis)] no-underline hover:opacity-95"
                          >
                            <span>Open github.com/login/device</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={stopDevicePolling}
                          >
                            Cancel
                          </Button>
                        </div>
                        {devicePolling && (
                          <div className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                            <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-fg)]" />
                            <span>Waiting for GitHub authorization…</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-[11.5px] text-[var(--fg-muted)] m-0 leading-relaxed">
                      Zero backend &amp; zero proxy — talks directly to{' '}
                      <code className="font-mono">api.github.com/gists</code>. Your token stays only
                      in this browser&apos;s <code className="font-mono">localStorage</code>.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={FINE_GRAINED_PAT_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-[26px] items-center gap-1 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2 text-[11.5px] font-medium text-[var(--accent-fg)] hover:bg-[var(--control-bg-hover)] no-underline"
                      >
                        <span>Create Fine-grained PAT (Gists only)</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      <a
                        href={CLASSIC_GIST_PAT_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-[26px] items-center gap-1 rounded-[5px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] px-2 text-[11.5px] text-[var(--fg-muted)] hover:text-[var(--fg-default)] no-underline"
                      >
                        <span>Classic gist token</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>

                    <form onSubmit={(e) => void handleConnectPat(e)} className="flex items-center gap-2">
                      <Input
                        type="password"
                        value={patInput}
                        onChange={(e) => {
                          setPatInput(e.target.value);
                          setAuthError(null);
                        }}
                        placeholder="github_pat_... or ghp_..."
                        aria-label="GitHub Personal Access Token"
                        className="h-[30px] flex-1 font-mono text-[12px]"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={authLoading || !patInput.trim()}
                        className="h-[30px] shrink-0"
                      >
                        {authLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Connect</span>
                      </Button>
                    </form>
                  </div>
                )}

                {authError && (
                  <p className="text-[11.5px] text-[var(--danger-fg)] m-0">{authError}</p>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="space-y-1 text-[11.5px] text-[var(--fg-muted)]">
                    <span>Filename</span>
                    <Input
                      value={filename}
                      onChange={(e) => setFilename(e.target.value)}
                      placeholder={LANGUAGE_META[language].filename}
                      aria-label="Gist filename"
                      className="h-[30px] font-mono text-[12px]"
                    />
                  </label>
                  <label className="space-y-1 text-[11.5px] text-[var(--fg-muted)]">
                    <span>Visibility (new Gist)</span>
                    <div className="flex h-[30px] items-center rounded-[6px] border border-[var(--border-default)] bg-[var(--bg-canvas-default)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setIsPublic(false)}
                        className={`inline-flex flex-1 h-full items-center justify-center gap-1 rounded-[4px] text-[11.5px] cursor-pointer ${
                          !isPublic
                            ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)] font-medium'
                            : 'text-[var(--fg-muted)]'
                        }`}
                      >
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        <span>Secret</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsPublic(true)}
                        className={`inline-flex flex-1 h-full items-center justify-center gap-1 rounded-[4px] text-[11.5px] cursor-pointer ${
                          isPublic
                            ? 'bg-[var(--accent-subtle)] text-[var(--accent-fg)] font-medium'
                            : 'text-[var(--fg-muted)]'
                        }`}
                      >
                        <Globe className="h-3 w-3" aria-hidden="true" />
                        <span>Public</span>
                      </button>
                    </div>
                  </label>
                </div>

                <label className="block space-y-1 text-[11.5px] text-[var(--fg-muted)]">
                  <span>Description (optional)</span>
                  <Input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Published from coding-pages"
                    aria-label="Gist description"
                    className="h-[30px] text-[12px]"
                  />
                </label>

                {parsedLinked && !canUpdateLinked && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[var(--border-muted)] bg-[var(--bg-canvas-default)] px-2.5 py-1.5 text-[11px] text-[var(--fg-muted)]">
                    <span className="truncate">
                      Linked Gist{' '}
                      <code className="font-mono text-[var(--fg-default)]">
                        {parsedLinked.gistId.slice(0, 10)}…
                      </code>{' '}
                      requires ownership verification before updating.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={verifyingOwnership}
                      onClick={() => void handleVerifyLinkedGist()}
                      className="h-[24px] px-2 text-[11px] shrink-0"
                    >
                      {verifyingOwnership ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>Verify Owner</span>
                    </Button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {canUpdateLinked && parsedLinked && (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={publishing}
                      onClick={() => void handlePublish('update')}
                      className="flex-1 h-[32px]"
                    >
                      {publishing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Update Gist ({parsedLinked.gistId.slice(0, 8)})</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant={canUpdateLinked ? 'default' : 'primary'}
                    disabled={publishing}
                    onClick={() => void handlePublish('create')}
                    className="flex-1 h-[32px]"
                  >
                    {publishing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Publish New Gist</span>
                  </Button>
                </div>

                {publishError && (
                  <p className="text-[11.5px] text-[var(--danger-fg)] m-0">{publishError}</p>
                )}

                {lastPublished && (
                  <div className="rounded-[6px] border border-[var(--success-muted)] bg-[var(--success-subtle)] px-3 py-2 text-[12px] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--success-fg)]">
                        Saved to GitHub Gist!
                      </span>
                      <a
                        href={lastPublished.htmlUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[var(--accent-fg)] underline"
                      >
                        <span>{lastPublished.ownerLogin}/{lastPublished.files[0]?.filename}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      onClick={() => void handleCopySyncUrl(lastPublished.htmlUrl)}
                      className="h-[26px] text-[11.5px]"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>Copy Room Link with ?gist-url=</span>
                    </Button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
