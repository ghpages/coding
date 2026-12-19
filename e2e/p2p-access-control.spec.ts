import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { InMemoryMqttBroker } from './inMemoryMqttBroker';
import { startLocalSignalingServer, type LocalSignalingServer } from './localSignalingServer';

const PUBLIC_MQTT_HOSTS = ['broker.emqx.io', 'test.mosquitto.org'];

function isPublicMqttUrl(url: string): boolean {
  return PUBLIC_MQTT_HOSTS.some((host) => url.includes(host));
}

interface PeerSetupOptions {
  signalingUrl: string;
  blockSignalingWorker?: boolean;
  blockWebRtcUdp?: boolean;
  mqttBroker?: InMemoryMqttBroker;
}

async function createIsolatedPeer(
  browser: Browser,
  options: PeerSetupOptions,
): Promise<{
  context: BrowserContext;
  page: Page;
  wsUrls: string[];
}> {
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
  });

  if (options.blockSignalingWorker) {
    await context.routeWebSocket(/\/signal\//, (ws) => {
      // Simulate strict corporate firewall/proxy immediately dropping signaling Worker WS
      ws.close({ code: 1006, reason: 'Blocked by firewall' });
    });
  }

  if (options.mqttBroker) {
    await options.mqttBroker.attachToContext(context);
  }

  await context.addInitScript(
    ({ sigUrl, blockWebRtc }) => {
      try {
        localStorage.setItem('coding-pages:signaling-ws-url', sigUrl);
        localStorage.setItem('coding-pages:locale', 'en');
      } catch {
        // ignore
      }
      if (blockWebRtc) {
        // Simulate enterprise firewall blocking UDP / WebRTC ICE completely
        Object.defineProperty(window, 'RTCPeerConnection', {
          value: undefined,
          configurable: true,
        });
      }
    },
    { sigUrl: options.signalingUrl, blockWebRtc: Boolean(options.blockWebRtcUdp) },
  );

  const page = await context.newPage();
  const wsUrls: string[] = [];
  page.on('websocket', (ws) => {
    wsUrls.push(ws.url());
  });
  return { context, page, wsUrls };
}

async function openRoomAccessTab(page: Page): Promise<void> {
  const tab = page.getByRole('tab', { name: /Room & Access/i });
  if (await tab.isVisible().catch(() => false)) {
    await tab.click();
    return;
  }
  await page.getByRole('button', { name: /Room access, saved sessions/i }).click();
  await expect(tab).toBeVisible();
  await tab.click();
}

test.describe('P2P-first WebRTC Collaboration, Access Control & Extreme Firewall E2E', () => {
  let signaling: LocalSignalingServer;

  test.beforeEach(async () => {
    signaling = await startLocalSignalingServer();
  });

  test.afterEach(async () => {
    await signaling.close();
  });

  test('1. Best-case Anyone Edit (#k=): pure WebRTC P2P sync (zero public MQTT) + in-band room-closed', async ({
    browser,
  }) => {
    const host = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    const guest = await createIsolatedPeer(browser, { signalingUrl: signaling.url });

    try {
      // 1. Host opens a fresh room and switches to Anyone · Edit (#k=... link)
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible();
      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Anyone · Edit/i }).click();
      await host.page.waitForFunction(() => window.location.hash.includes('k='));

      // Host appends a unique marker in the Markdown editor
      const secretMarker = `P2P_ONLY_SECRET_${Date.now()}`;
      await hostDoc.locator('h1').first().click();
      await host.page.keyboard.press('End');
      await host.page.keyboard.type(` ${secretMarker}`);
      await expect(hostDoc).toContainText(secretMarker);

      // 2. Guest opens Host's #k=... invite URL in a completely isolated browser context
      const inviteUrl = host.page.url();
      await guest.page.goto(inviteUrl);
      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toBeVisible();

      // Verify Guest receives Host's edit live over browser-to-browser WebRTC P2P
      await expect(guestDoc).toContainText(secretMarker, { timeout: 15_000 });

      // Guest replies with an edit -> Host receives it over the same WebRTC DataChannel
      const guestMarker = `GUEST_REPLY_${Date.now()}`;
      await guestDoc.locator('h1').first().click();
      await guest.page.keyboard.press('End');
      await guest.page.keyboard.type(` ${guestMarker}`);
      await expect(hostDoc).toContainText(guestMarker, { timeout: 15_000 });

      // Assert ZERO public MQTT WebSocket connections were opened on Host or Guest!
      expect(host.wsUrls.filter(isPublicMqttUrl)).toEqual([]);
      expect(guest.wsUrls.filter(isPublicMqttUrl)).toEqual([]);

      // Assert granted Guest did NOT even open a second ctrl signaling WebSocket (only 1 room WS!)
      const guestSignalUrls = guest.wsUrls.filter((u) => u.startsWith(signaling.url));
      expect(guestSignalUrls).toHaveLength(1);

      // Assert the signaling server ONLY saw WebRTC signaling frames and ZERO document plaintext
      expect(signaling.frames.length).toBeGreaterThan(0);
      for (const frame of signaling.frames) {
        expect(['hello', 'offer', 'answer', 'ice']).toContain(frame.type);
        expect(frame.raw).not.toContain(secretMarker);
        expect(frame.raw).not.toContain(guestMarker);
      }

      // 3. Host deletes current room -> Guest receives signed `room-closed` in-band over room P2P!
      const deleteBtn = host.page.locator('button[aria-label^="Delete session "]').first();
      await expect(deleteBtn).toBeVisible();
      await deleteBtn.click();

      await expect(guest.page.getByText(/Session deleted by host/i).first()).toBeVisible({
        timeout: 15_000,
      });

      // Guest STILL never opened any public MQTT broker connection
      expect(guest.wsUrls.filter(isPublicMqttUrl)).toEqual([]);
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });

  test('2. Best-case Host Approval: knock -> SAS -> Approve -> P2P sync -> View-only -> Revoke with ZERO public MQTT', async ({
    browser,
  }) => {
    const host = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    const guest = await createIsolatedPeer(browser, { signalingUrl: signaling.url });

    try {
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible();
      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Host Approval/i }).click();
      await host.page.waitForFunction(
        () =>
          window.location.search.includes('access=approval') &&
          window.location.hash.includes('h='),
      );
      const approvalUrl = host.page.url();

      // Guest opens approval link & knocks over Worker-signaled WebRTC P2P
      await guest.page.goto(approvalUrl);
      const nameInput = guest.page.locator('#waiting-room-name');
      await expect(nameInput).toBeVisible();
      await nameInput.fill('BobE2E');
      await guest.page.locator('form button[type="submit"]').click();

      const guestSasLocator = guest.page.locator('text=/[A-Z0-9]{3}-[A-Z0-9]{3}/').first();
      await expect(guestSasLocator).toBeVisible();
      const guestSas = (await guestSasLocator.textContent())?.match(/[A-Z0-9]{3}-[A-Z0-9]{3}/)?.[0];
      expect(guestSas).toBeTruthy();

      // Host sees BobE2E + matching SAS over WebRTC P2P
      await expect(host.page.getByText('BobE2E').first()).toBeVisible({ timeout: 15_000 });
      await expect(host.page.getByText(guestSas!).first()).toBeVisible();

      // Host clicks Approve · Edit -> Guest enters room & syncs over WebRTC P2P
      await host.page.getByRole('button', { name: /Approve · Edit/i }).first().click();
      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toBeVisible({ timeout: 15_000 });

      const approvedMarker = `APPROVED_P2P_${Date.now()}`;
      await guestDoc.locator('h1').first().click();
      await guest.page.keyboard.press('End');
      await guest.page.keyboard.type(` ${approvedMarker}`);
      await expect(hostDoc).toContainText(approvedMarker, { timeout: 15_000 });

      // Host demotes Guest to View-only (routed over already-connected room P2P!)
      await host.page.getByRole('button', { name: /Make View-only/i }).click();
      await expect(guest.page.getByText('View-only').first()).toBeVisible({ timeout: 15_000 });

      // Host revokes Guest (routed over already-connected room P2P BEFORE rotating key!)
      await host.page.getByRole('button', { name: /^Revoke$/i }).click();
      await expect(guest.page.getByText(/Access revoked/i).first()).toBeVisible({
        timeout: 15_000,
      });

      // Assert ZERO public MQTT WebSocket connections across the ENTIRE flow!
      expect(host.wsUrls.filter(isPublicMqttUrl)).toEqual([]);
      expect(guest.wsUrls.filter(isPublicMqttUrl)).toEqual([]);

      // Assert signaling server NEVER saw plaintext document content
      for (const frame of signaling.frames) {
        expect(['hello', 'offer', 'answer', 'ice']).toContain(frame.type);
        expect(frame.raw).not.toContain(approvedMarker);
      }
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });

  test('3. Extreme Firewall (Worker blocked, UDP allowed): fails over to encrypted MQTT-signaled WebRTC P2P (SIG2) with zero plaintext', async ({
    browser,
  }) => {
    const mqttBroker = new InMemoryMqttBroker();
    const host = await createIsolatedPeer(browser, {
      signalingUrl: signaling.url,
      blockSignalingWorker: true,
      mqttBroker,
    });
    const guest = await createIsolatedPeer(browser, {
      signalingUrl: signaling.url,
      blockSignalingWorker: true,
      mqttBroker,
    });

    try {
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible();
      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Anyone · Edit/i }).click();
      await host.page.waitForFunction(() => window.location.hash.includes('k='));

      const inviteUrl = host.page.url();
      await guest.page.goto(inviteUrl);
      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toBeVisible();

      // Wait for encrypted SIG2 WebRTC signaling over MQTT fallback to complete and upgrade to P2P
      await expect
        .poll(() => mqttBroker.publishes.filter((p) => p.magic === 'SIG2').length >= 3, {
          timeout: 15_000,
        })
        .toBe(true);

      // Verify live sync works
      const marker = `WORKER_BLOCKED_P2P_${Date.now()}`;
      await hostDoc.locator('h1').first().click();
      await host.page.keyboard.press('End');
      await host.page.keyboard.type(` ${marker}`);
      await expect(guestDoc).toContainText(marker, { timeout: 15_000 });

      // Wait briefly for WebRTC DataChannel onopen to settle on both peers, then verify
      // subsequent edits flow purely over WebRTC (0 new DAT1 packets on the MQTT broker!)
      await expect(host.page.locator('footer')).toContainText(/P2P/i, { timeout: 10_000 });
      await expect(guest.page.locator('footer')).toContainText(/P2P/i, { timeout: 10_000 });
      await host.page.waitForTimeout(400);

      const dat1CountBefore = mqttBroker.publishes.filter((p) => p.magic === 'DAT1').length;
      const postUpgradeMarker = `PURE_P2P_AFTER_SIG2_${Date.now()}`;
      await guestDoc.locator('h1').first().click();
      await guest.page.keyboard.press('End');
      await guest.page.keyboard.type(` ${postUpgradeMarker}`);
      await expect(hostDoc).toContainText(postUpgradeMarker, { timeout: 15_000 });
      const dat1CountAfter = mqttBroker.publishes.filter((p) => p.magic === 'DAT1').length;
      expect(dat1CountAfter).toBe(dat1CountBefore);

      // Assert ZERO plaintext leaked onto MQTT broker (both signaling and any fallback packets are E2EE!)
      for (const pub of mqttBroker.publishes) {
        const asText = Buffer.from(pub.payload).toString('utf8');
        expect(asText).not.toContain(marker);
        expect(asText).not.toContain(postUpgradeMarker);
      }
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });

  test('4. Extreme Firewall (Worker + WebRTC UDP completely blocked): Host Approval & E2EE sync degrade cleanly to MQTT relay with zero plaintext', async ({
    browser,
  }) => {
    const mqttBroker = new InMemoryMqttBroker();
    const host = await createIsolatedPeer(browser, {
      signalingUrl: signaling.url,
      blockSignalingWorker: true,
      blockWebRtcUdp: true,
      mqttBroker,
    });
    const guest = await createIsolatedPeer(browser, {
      signalingUrl: signaling.url,
      blockSignalingWorker: true,
      blockWebRtcUdp: true,
      mqttBroker,
    });

    try {
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible();
      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Host Approval/i }).click();
      await host.page.waitForFunction(
        () =>
          window.location.search.includes('access=approval') &&
          window.location.hash.includes('h='),
      );

      // Guest knocks through strict corporate firewall -> auto-fallback to MQTT
      await guest.page.goto(host.page.url());
      const nameInput = guest.page.locator('#waiting-room-name');
      await expect(nameInput).toBeVisible();
      await nameInput.fill('FirewallBob');
      await guest.page.locator('form button[type="submit"]').click();

      // Host receives knock & approves over fallback channel
      await expect(host.page.getByText('FirewallBob').first()).toBeVisible({ timeout: 15_000 });
      await host.page.getByRole('button', { name: /Approve · Edit/i }).first().click();

      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toBeVisible({ timeout: 15_000 });

      // Live E2EE document sync still works over fallback relay
      const secretText = `FIREWALL_E2EE_TEXT_${Date.now()}`;
      await hostDoc.locator('h1').first().click();
      await host.page.keyboard.press('End');
      await host.page.keyboard.type(` ${secretText}`);
      await expect(guestDoc).toContainText(secretText, { timeout: 15_000 });

      // Role downgrade & revoke still work cleanly
      await host.page.getByRole('button', { name: /Make View-only/i }).click();
      await expect(guest.page.getByText('View-only').first()).toBeVisible({ timeout: 15_000 });
      await host.page.getByRole('button', { name: /^Revoke$/i }).click();
      await expect(guest.page.getByText(/Access revoked/i).first()).toBeVisible({
        timeout: 15_000,
      });

      // Verify MQTT broker carried ciphertext (DAT1) and NEVER saw plaintext document content
      expect(mqttBroker.publishes.some((p) => p.magic === 'DAT1')).toBe(true);
      for (const pub of mqttBroker.publishes) {
        const asText = Buffer.from(pub.payload).toString('utf8');
        expect(asText).not.toContain(secretText);
      }
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });

  test('5. Extreme Asymmetric Firewall (Host on normal P2P, Guest behind strict Worker+UDP firewall): Host standby bridges Guest seamlessly', async ({
    browser,
  }) => {
    const mqttBroker = new InMemoryMqttBroker();
    // Host has FULL healthy Worker + WebRTC network
    const host = await createIsolatedPeer(browser, {
      signalingUrl: signaling.url,
      mqttBroker,
    });
    // Guest is trapped behind a strict enterprise firewall blocking BOTH Worker & WebRTC UDP
    const guest = await createIsolatedPeer(browser, {
      signalingUrl: signaling.url,
      blockSignalingWorker: true,
      blockWebRtcUdp: true,
      mqttBroker,
    });

    try {
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible();
      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Anyone · Edit/i }).click();
      await host.page.waitForFunction(() => window.location.hash.includes('k='));

      const inviteUrl = host.page.url();
      await guest.page.goto(inviteUrl);
      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toBeVisible();

      // Host's 4.5s standby MQTT listener wakes up and bridges the firewalled Guest automatically!
      const asymMarker = `ASYMMETRIC_BRIDGE_${Date.now()}`;
      await hostDoc.locator('h1').first().click();
      await host.page.keyboard.press('End');
      await host.page.keyboard.type(` ${asymMarker}`);
      await expect(guestDoc).toContainText(asymMarker, { timeout: 20_000 });

      const guestReply = `FIREWALLED_GUEST_REPLY_${Date.now()}`;
      await guestDoc.locator('h1').first().click();
      await guest.page.keyboard.press('End');
      await guest.page.keyboard.type(` ${guestReply}`);
      await expect(hostDoc).toContainText(guestReply, { timeout: 15_000 });

      // Zero plaintext leaked on the MQTT bridge
      for (const pub of mqttBroker.publishes) {
        const asText = Buffer.from(pub.payload).toString('utf8');
        expect(asText).not.toContain(asymMarker);
        expect(asText).not.toContain(guestReply);
      }
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });

  test('6. Markdown code-block comment anchors beside code block with inline highlight and no top fly-down transition', async ({
    browser,
  }) => {
    const peer = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    try {
      await peer.page.goto('/');

      const codeBlock = peer.page.locator('.markdown-prose .markdown-code-block').first();
      await expect(codeBlock).toBeVisible({ timeout: 15_000 });

      // Click near the start of line 1 inside the code block and select 6 characters strictly inside it
      const codeEl = codeBlock.locator('pre code');
      await codeEl.click({ position: { x: 20, y: 12 } });
      for (let i = 0; i < 6; i += 1) {
        await peer.page.keyboard.press('Shift+ArrowRight');
      }

      const addCommentBtn = peer.page
        .locator('button[aria-label*="comment" i]')
        .filter({ hasNotText: /Show inline comments/i })
        .last();
      await expect(addCommentBtn).toBeVisible({ timeout: 10_000 });
      await addCommentBtn.click();

      const textarea = peer.page.locator('textarea').first();
      await expect(textarea).toBeVisible();
      await textarea.fill('E2E code block comment');
      await peer.page.getByRole('button', { name: /^Comment$|^Post$/i }).click();

      const submittedCard = peer.page.getByText('E2E code block comment');
      await expect(submittedCard).toBeVisible({ timeout: 10_000 });

      // Verify the fallback ProseMirror inline decoration exists inside the code block
      const highlight = codeBlock.locator('.md-inline-comment[data-comment-id]').first();
      await expect(highlight).toBeVisible();

      // Verify comment card is positioned beside the code block (well below H1, NOT at top: 0!)
      const h1Box = await peer.page.locator('.markdown-prose h1').first().boundingBox();
      const codeBox = await codeBlock.boundingBox();
      const cardBox = await submittedCard.boundingBox();
      expect(h1Box).not.toBeNull();
      expect(codeBox).not.toBeNull();
      expect(cardBox).not.toBeNull();

      expect(cardBox!.y).toBeGreaterThan(h1Box!.y + 150);
      expect(cardBox!.y).toBeGreaterThanOrEqual(codeBox!.y - 20);
      expect(cardBox!.y).toBeLessThanOrEqual(codeBox!.y + codeBox!.height + 120);

      // Verify the margin comment card wrapper does NOT animate `top` (no fly-down animation)
      const wrapperTransition = await submittedCard.evaluate((el) => {
        let cur: HTMLElement | null = el as HTMLElement;
        while (cur && cur.style.top === '') {
          cur = cur.parentElement;
        }
        return cur ? window.getComputedStyle(cur).transitionProperty : '';
      });
      expect(wrapperTransition).not.toContain('top');
    } finally {
      await peer.context.close();
    }
  });
});
