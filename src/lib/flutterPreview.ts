import type { ThemeMode } from '@/types';
import { resolveAppAssetUrl } from './snapshot';

export const DARTPAD_EMBED_ORIGIN = 'https://dartpad.dev';
const FLUTTER_COMPILE_URL_STORAGE_KEY = 'coding-pages:flutter-compile-url';
const FLUTTER_SDK_URL_STORAGE_KEY = 'coding-pages:flutter-sdk-url';

export interface DartPadSourceMessage {
  type: 'sourceCode';
  sourceCode: {
    'main.dart': string;
  };
}

export interface CustomFlutterCompileResult {
  ok: boolean;
  compiledJs?: string;
  modulesBaseUrl?: string;
  error?: string;
}

export function buildDartPadEmbedUrl(theme: ThemeMode): string {
  const params = new URLSearchParams({
    embed: 'true',
    sdk: 'flutter',
    mode: 'flutter',
    theme: theme === 'light' ? 'light' : 'dark',
    panels: '+preview,-filetree,-tabs,-statusbar',
  });
  return `${DARTPAD_EMBED_ORIGIN}/?${params.toString()}`;
}

export function buildDartPadSourceMessage(code: string): DartPadSourceMessage {
  return {
    type: 'sourceCode',
    sourceCode: {
      'main.dart': code,
    },
  };
}

/**
 * Validates and normalizes a custom `dart_services` compile server URL.
 * Allows `https://` URLs and local `http://localhost` / `http://127.0.0.1` dev servers.
 */
export function normalizeFlutterCompileUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

export function getSavedFlutterCompileUrl(): string {
  const envUrl =
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_FLUTTER_COMPILE_URL ??
    '';
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(FLUTTER_COMPILE_URL_STORAGE_KEY);
      if (saved !== null) {
        return normalizeFlutterCompileUrl(saved) ?? '';
      }
    } catch {
      // ignore storage errors
    }
  }
  return normalizeFlutterCompileUrl(envUrl) ?? '';
}

export function saveFlutterCompileUrl(raw: string): string {
  const normalized = normalizeFlutterCompileUrl(raw) ?? '';
  if (typeof localStorage !== 'undefined') {
    try {
      if (!normalized) {
        localStorage.removeItem(FLUTTER_COMPILE_URL_STORAGE_KEY);
      } else {
        localStorage.setItem(FLUTTER_COMPILE_URL_STORAGE_KEY, normalized);
      }
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

/**
 * Validates and normalizes a DartPad SDK static bundle URL.
 * Accepts:
 *  - `https://` URLs and `http://localhost` / `http://127.0.0.1` URLs
 *  - Safe same-origin relative paths (e.g. `dartpad/flutter` or `/coding/dartpad/flutter`),
 *    resolved to an absolute URL so Blob ES module workers and `srcdoc` iframes can load them.
 */
export function normalizeFlutterSdkUrl(
  raw: string,
  baseHref = typeof window !== 'undefined' ? window.location.href : 'https://example.com/',
): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return normalizeFlutterCompileUrl(trimmed);
  }
  if (trimmed.startsWith('//') || trimmed.includes('..') || /[\s"'<>]/.test(trimmed)) {
    return null;
  }
  try {
    const base = new URL(baseHref);
    const resolvedPath = trimmed.startsWith('/')
      ? trimmed
      : resolveAppAssetUrl(trimmed.replace(/^\.\//, ''), baseHref);
    return `${base.origin}${resolvedPath.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

/**
 * Returns the static DartPad SDK WebWorker bundle base URL (containing `worker.js`,
 * `worker.wasm`, `sandbox.js`, `sdk.tar`, `version.json`), if configured via
 * `localStorage` or `VITE_FLUTTER_SDK_URL`.
 */
export function getSavedFlutterSdkUrl(): string {
  const envUrl =
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_FLUTTER_SDK_URL ?? '';
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(FLUTTER_SDK_URL_STORAGE_KEY);
      if (saved !== null) {
        return normalizeFlutterSdkUrl(saved) ?? '';
      }
    } catch {
      // ignore storage errors
    }
  }
  return normalizeFlutterSdkUrl(envUrl) ?? '';
}

export function saveFlutterSdkUrl(raw: string): string {
  const normalized = normalizeFlutterSdkUrl(raw) ?? '';
  if (typeof localStorage !== 'undefined') {
    try {
      if (!normalized) {
        localStorage.removeItem(FLUTTER_SDK_URL_STORAGE_KEY);
      } else {
        localStorage.setItem(FLUTTER_SDK_URL_STORAGE_KEY, normalized);
      }
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

/**
 * Returns `true` when Flutter preview renders ONLY the Flutter Webapp (no duplicate editor):
 * either via a browser-side DartPad SDK WebWorker bundle (`sdkUrl`) or a custom `dart_services`
 * compile server (`compileUrl`).
 */
export function isPureFlutterPreviewMode(): boolean {
  return Boolean(getSavedFlutterSdkUrl() || getSavedFlutterCompileUrl());
}

interface DartServicesResponse {
  result?: string;
  modulesBaseUrl?: string;
  error?: { message?: string } | string;
}

/**
 * Compiles Flutter Web Dart code against a self-hosted `dart_services` server
 * (`/api/v3/compileDDC` with fallback to `/api/v3/compileNewDDC`).
 */
export async function compileViaCustomDartServices(
  baseUrl: string,
  code: string,
  signal?: AbortSignal,
): Promise<CustomFlutterCompileResult> {
  const normalized = normalizeFlutterCompileUrl(baseUrl);
  if (!normalized) {
    return { ok: false, error: 'Invalid Flutter compile server URL.' };
  }

  const endpoints = [`${normalized}/api/v3/compileDDC`, `${normalized}/api/v3/compileNewDDC`];
  let lastError = 'Compile request failed.';

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ source: code }),
        signal,
      });

      if (res.status === 404) {
        lastError = `Endpoint not found (${endpoint}).`;
        continue;
      }

      const data = (await res.json().catch(() => null)) as DartServicesResponse | null;
      if (!res.ok) {
        const msg =
          typeof data?.error === 'string'
            ? data.error
            : data?.error?.message || `Compile server returned HTTP ${res.status}.`;
        return { ok: false, error: msg };
      }

      if (data?.result && typeof data.result === 'string') {
        return {
          ok: true,
          compiledJs: data.result,
          modulesBaseUrl: typeof data.modulesBaseUrl === 'string' ? data.modulesBaseUrl : undefined,
        };
      }

      const errMsg =
        typeof data?.error === 'string'
          ? data.error
          : data?.error?.message || 'Compile server returned no JavaScript output.';
      return { ok: false, error: errMsg };
    } catch (err) {
      if (signal?.aborted) {
        return { ok: false, error: 'Compilation aborted.' };
      }
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return { ok: false, error: lastError };
}
