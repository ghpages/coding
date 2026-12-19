import { describe, expect, it } from 'vitest';
import {
  buildDartPadSandboxSrcdoc,
  buildDartPadWorkerLoaderScript,
} from './dartpadSdkClient';

describe('dartpadSdkClient builders', () => {
  it('builds ES module worker loader script pointing to worker.js', () => {
    const script = buildDartPadWorkerLoaderScript('https://cdn.example.com/dartpad/flutter');
    expect(script).toContain('await import("https://cdn.example.com/dartpad/flutter/worker.js")');
    expect(script).toContain('worker.session(port1)');
    expect(script).toContain("action: 'session'");
  });

  it('builds pure webapp sandbox srcdoc pointing only to sandbox.js', () => {
    const html = buildDartPadSandboxSrcdoc('https://cdn.example.com/dartpad/flutter/');
    expect(html).toContain('<script src="https://cdn.example.com/dartpad/flutter/sandbox.js" defer></script>');
    expect(html).toContain('overflow: hidden');
  });
});
