import { describe, expect, it } from 'vitest';
import {
  DARTPAD_EMBED_ORIGIN,
  buildDartPadEmbedUrl,
  buildDartPadSourceMessage,
  normalizeFlutterCompileUrl,
  normalizeFlutterSdkUrl,
} from './flutterPreview';

describe('flutterPreview helpers', () => {
  it('builds DartPad embed URLs matching active light/dark theme', () => {
    const dark = new URL(buildDartPadEmbedUrl('dark'));
    expect(dark.origin).toBe(DARTPAD_EMBED_ORIGIN);
    expect(dark.searchParams.get('embed')).toBe('true');
    expect(dark.searchParams.get('sdk')).toBe('flutter');
    expect(dark.searchParams.get('mode')).toBe('flutter');
    expect(dark.searchParams.get('theme')).toBe('dark');
    expect(dark.searchParams.get('panels')).toBe('+preview,-filetree,-tabs,-statusbar');

    const light = new URL(buildDartPadEmbedUrl('light'));
    expect(light.searchParams.get('theme')).toBe('light');
  });

  it('builds DartPad postMessage sourceCode payload', () => {
    const code = "import 'package:flutter/material.dart';\nvoid main() {}";
    expect(buildDartPadSourceMessage(code)).toEqual({
      type: 'sourceCode',
      sourceCode: {
        'main.dart': code,
      },
    });
  });

  it('validates and normalizes custom dart_services compile URLs', () => {
    expect(normalizeFlutterCompileUrl('https://dart-services.example.com///')).toBe(
      'https://dart-services.example.com',
    );
    expect(normalizeFlutterCompileUrl('http://localhost:8082/')).toBe('http://localhost:8082');
    expect(normalizeFlutterCompileUrl('http://127.0.0.1:8082/v1/')).toBe(
      'http://127.0.0.1:8082/v1',
    );
    expect(normalizeFlutterCompileUrl('http://insecure.example.com')).toBeNull();
    expect(normalizeFlutterCompileUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeFlutterCompileUrl('   ')).toBeNull();
  });

  it('resolves same-origin relative DartPad SDK paths to absolute URLs', () => {
    expect(
      normalizeFlutterSdkUrl('dartpad/flutter', 'https://example.com/?room=demo'),
    ).toBe('https://example.com/dartpad/flutter');
    expect(
      normalizeFlutterSdkUrl('/coding/dartpad/flutter/', 'https://ghpages.github.io/coding/'),
    ).toBe('https://ghpages.github.io/coding/dartpad/flutter');
    expect(
      normalizeFlutterSdkUrl('https://cdn.example.com/dartpad/flutter/'),
    ).toBe('https://cdn.example.com/dartpad/flutter');
    expect(normalizeFlutterSdkUrl('../escape')).toBeNull();
    expect(normalizeFlutterSdkUrl('javascript:alert(1)')).toBeNull();
  });
});
