import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const macChromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const useSystemChrome = !process.env.CI && process.platform === 'darwin' && existsSync(macChromePath);

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4179',
    locale: 'en-US',
    trace: 'retain-on-failure',
    launchOptions: {
      // Allow two isolated headless Chrome contexts on the same host to complete real
      // WebRTC ICE without mDNS `.local` obfuscation blocking loopback/LAN candidates.
      args: ['--disable-features=WebRtcHideLocalIpsWithMdns'],
    },
    ...(useSystemChrome ? { channel: 'chrome' } : {}),
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4179 --strictPort',
    url: 'http://127.0.0.1:4179',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
