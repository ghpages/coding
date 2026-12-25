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

  test('7. Bare URL (no #k=) in Anyone Edit mode: fast auto-knock -> auto-approve -> P2P doc sync with ZERO public MQTT', async ({
    browser,
  }) => {
    const host = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    const guest = await createIsolatedPeer(browser, { signalingUrl: signaling.url });

    try {
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible();
      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Anyone · Edit/i }).click();
      await host.page.waitForFunction(() => window.location.hash.includes('k='));

      const marker = `BARE_URL_FAST_P2P_${Date.now()}`;
      await hostDoc.locator('h1').first().click();
      await host.page.keyboard.press('End');
      await host.page.keyboard.type(` ${marker}`);
      await expect(hostDoc).toContainText(marker);

      // Strip #k= completely (bare /<roomId> URL in an incognito-like isolated context)
      const bareUrl = host.page.url().split('#')[0].split('?')[0];
      const tStart = Date.now();
      await guest.page.goto(bareUrl);
      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toContainText(marker, { timeout: 10_000 });
      const elapsedMs = Date.now() - tStart;

      expect(elapsedMs).toBeLessThan(6_000);
      expect(host.wsUrls.filter(isPublicMqttUrl)).toEqual([]);
      expect(guest.wsUrls.filter(isPublicMqttUrl)).toEqual([]);
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });

  test('8. Outline minimap hover highlights corresponding popup item, direct line click jumps to heading, and clicking empty track jumps to range', async ({
    browser,
  }) => {
    const peer = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    try {
      await peer.page.goto('/');
      const doc = peer.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(doc).toBeVisible({ timeout: 15_000 });

      // Switch to Raw Source to replace the buffer with a tall multi-section document, then return to Doc
      await peer.page.getByRole('button', { name: /^Source$/i }).click();
      const cmContent = peer.page.locator('.cm-content');
      await expect(cmContent).toBeVisible();
      await cmContent.click();
      const selectAllShortcut = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
      await peer.page.keyboard.press(selectAllShortcut);
      await peer.page.keyboard.press('Backspace');

      const longMd = [
        '# Top Document Title',
        '',
        ...Array.from(
          { length: 22 },
          (_, i) => `Intro filler paragraph ${i + 1} with plenty of vertical spacing.\n`,
        ),
        '## Middle Section Anchor',
        '',
        ...Array.from(
          { length: 22 },
          (_, i) => `Middle filler paragraph ${i + 1} with plenty of vertical spacing.\n`,
        ),
        '## Deep Bottom Target',
        '',
        ...Array.from({ length: 16 }, (_, i) => `Bottom filler paragraph ${i + 1}.\n`),
      ].join('\n');

      await peer.page.keyboard.insertText(longMd);
      await peer.page.getByRole('button', { name: /^Doc$/i }).click();
      await expect(doc).toContainText('Deep Bottom Target', { timeout: 10_000 });

      // Collapse the pinned Outline sidebar so the floating minimap is active
      const hideOutlineBtn = peer.page.getByRole('button', { name: /Hide document outline/i }).first();
      if (await hideOutlineBtn.isVisible().catch(() => false)) {
        await hideOutlineBtn.click();
      }

      // Hover the 3rd minimap line indicator ("Deep Bottom Target", index 2)
      const minimapLine = peer.page.locator('[data-minimap-heading-index="2"]');
      await expect(minimapLine).toBeVisible({ timeout: 10_000 });
      await minimapLine.hover();

      // The floating outline popup should open and highlight the matching item (index 2)
      const popupItem = peer.page.locator('[data-outline-popup-index="2"]');
      await expect(popupItem).toBeVisible({ timeout: 5_000 });
      await expect(popupItem).toHaveAttribute('data-minimap-hovered', 'true');
      await expect(popupItem).toContainText('Deep Bottom Target');

      // Direct click on the minimap line indicator should scroll directly to "Deep Bottom Target"
      await minimapLine.click();
      await peer.page.waitForFunction(() => {
        const heading = document.querySelector('[data-heading-slug="deep-bottom-target"]');
        if (!heading) return false;
        const rect = heading.getBoundingClientRect();
        return rect.top >= 0 && rect.top < window.innerHeight * 0.7;
      }, undefined, { timeout: 5_000 });

      // Clicking the top padding of the minimap track (NOT hitting any heading line indicator)
      // should still jump cleanly back toward the top range!
      const minimapTrack = peer.page.getByRole('slider').first();
      const trackBox = await minimapTrack.boundingBox();
      expect(trackBox).not.toBeNull();
      await peer.page.mouse.click(trackBox!.x + trackBox!.width - 2, trackBox!.y + 2);
      await peer.page.waitForFunction(() => {
        const scroller = document
          .querySelector('.markdown-prose')
          ?.closest('[class*="overflow-y-auto"]') as HTMLElement | null;
        return Boolean(scroller && scroller.scrollTop < 120);
      }, undefined, { timeout: 5_000 });

      // Toggling Markdown block line numbers (#) must NOT squeeze or shift prose content width
      const proseBoxBefore = await doc.boundingBox();
      expect(proseBoxBefore).not.toBeNull();
      const lineNumBtn = peer.page.getByRole('button', { name: /Show block line numbers/i });
      await expect(lineNumBtn).toBeVisible();
      await lineNumBtn.click();
      await expect(peer.page.locator('[data-doc-line-numbers="on"]')).toBeVisible();
      const proseBoxAfter = await doc.boundingBox();
      expect(proseBoxAfter).not.toBeNull();
      expect(Math.abs(proseBoxAfter!.width - proseBoxBefore!.width)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(proseBoxAfter!.x - proseBoxBefore!.x)).toBeLessThanOrEqual(0.5);
    } finally {
      await peer.context.close();
    }
  });

  test('9. Click peer to follow cursor across P2P contexts and jump back to own cursor', async ({
    browser,
  }) => {
    const host = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    const guest = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    await host.page.setViewportSize({ width: 1400, height: 800 });
    await guest.page.setViewportSize({ width: 1400, height: 800 });

    try {
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible({ timeout: 15_000 });

      // Build a tall document so top and bottom are well outside a single viewport
      await host.page.getByRole('button', { name: /^Source$/i }).click();
      const hostCm = host.page.locator('.cm-content');
      await expect(hostCm).toBeVisible();
      await hostCm.click();
      const selectAllShortcut = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
      await host.page.keyboard.press(selectAllShortcut);
      await host.page.keyboard.press('Backspace');
      const tallMd = [
        '# Start Anchor Top',
        '',
        ...Array.from(
          { length: 42 },
          (_, i) => `Filler paragraph number ${i + 1} to guarantee real vertical scroll distance.\n`,
        ),
        '## Far Bottom Section',
        '',
        '- Bullet item alpha for zero-shift caret check',
        '- Bullet item beta for zero-shift caret check',
        '',
        'Target paragraph at the very bottom for peer cursor follow test.',
      ].join('\n');
      await host.page.keyboard.insertText(tallMd);
      await host.page.getByRole('button', { name: /^Doc$/i }).click();
      await expect(hostDoc).toContainText('Far Bottom Section', { timeout: 10_000 });

      // Open Anyone · Edit mode and join from Guest
      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Anyone · Edit/i }).click();
      await host.page.waitForFunction(() => window.location.hash.includes('k='));

      await guest.page.goto(host.page.url());
      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toContainText('Far Bottom Section', { timeout: 15_000 });

      // Host places own cursor at the very top heading and stays scrolled at top
      const hostTopHeading = hostDoc.locator('h1').first();
      await hostTopHeading.scrollIntoViewIfNeeded();
      await hostTopHeading.click();

      // Guest scrolls to the bottom and clicks inside the final paragraph so Guest's cursor is at the bottom
      const guestBottomParagraph = guestDoc.getByText('Target paragraph at the very bottom');
      await guestBottomParagraph.scrollIntoViewIfNeeded();
      await guestBottomParagraph.click();
      await guest.page.keyboard.type(' ');

      // On Host (1400px wide = xl+), click the remote peer pill in the header to follow Guest
      const remotePeerBtn = host.page
        .locator('header button[aria-label^="Click to follow "]')
        .first();
      await expect(remotePeerBtn).toBeVisible({ timeout: 10_000 });
      await remotePeerBtn.click();

      // Following banner appears and Host viewport scrolls down to show "Far Bottom Section"
      await expect(host.page.getByTestId('following-peer-banner')).toBeVisible({ timeout: 5_000 });
      await host.page.waitForFunction(() => {
        const heading = document.querySelector('[data-heading-slug="far-bottom-section"]');
        if (!heading) return false;
        const rect = heading.getBoundingClientRect();
        return rect.top >= -40 && rect.top < window.innerHeight;
      }, undefined, { timeout: 8_000 });

      // Regression: Remote cursor name label on a paragraph must NOT be top-clipped by content-visibility: auto
      const labelClipCheck = await host.page.evaluate(() => {
        const label = document.querySelector('.markdown-prose .collaboration-carets__label') as HTMLElement | null;
        if (!label) return { found: false, blockContentVisibility: '', topClippedBy: null as string | null };
        const labelRect = label.getBoundingClientRect();
        const topBlock = label.closest('.markdown-prose > *') as HTMLElement | null;
        const blockContentVisibility = topBlock ? getComputedStyle(topBlock).contentVisibility : '';
        let topClippedBy: string | null = null;
        let cur: HTMLElement | null = label.parentElement;
        while (cur && cur !== document.body) {
          const style = getComputedStyle(cur);
          const clips =
            style.contentVisibility === 'auto' ||
            style.overflowY === 'hidden' ||
            style.overflowY === 'clip' ||
            style.overflowY === 'auto' ||
            style.overflowY === 'scroll';
          if (clips) {
            const curRect = cur.getBoundingClientRect();
            if (labelRect.top < curRect.top - 0.5) {
              topClippedBy = `${cur.tagName}.${cur.className} (labelTop=${labelRect.top.toFixed(1)} < boxTop=${curRect.top.toFixed(1)})`;
              break;
            }
          }
          cur = cur.parentElement;
        }
        return { found: true, blockContentVisibility, topClippedBy, height: labelRect.height };
      });
      expect(labelClipCheck.found).toBe(true);
      expect(labelClipCheck.blockContentVisibility).toBe('visible');
      expect(labelClipCheck.topClippedBy).toBeNull();

      // Regression: Moving a peer's cursor into a <ul> list item must cause 0px height/margin jump
      const ulHeightBefore = await host.page.evaluate(() => {
        const ul = document.querySelector('.markdown-prose ul');
        return ul ? ul.getBoundingClientRect().height : 0;
      });
      expect(ulHeightBefore).toBeGreaterThan(20);

      await guestDoc.getByText('Bullet item alpha for zero-shift caret check').click();
      await host.page.waitForFunction(() => {
        return Boolean(document.querySelector('.markdown-prose ul .collaboration-carets__caret'));
      }, undefined, { timeout: 6_000 });

      const ulHeightAfter = await host.page.evaluate(() => {
        const ul = document.querySelector('.markdown-prose ul');
        return ul ? ul.getBoundingClientRect().height : 0;
      });
      expect(Math.abs(ulHeightAfter - ulHeightBefore)).toBeLessThan(0.5);

      // Clicking "My cursor" pill stops following and scrolls Host smoothly back to top heading
      await host.page.getByTestId('return-to-my-cursor').click();
      await expect(host.page.getByTestId('following-peer-banner')).toBeHidden();
      await host.page.waitForFunction(() => {
        const h1 = document.querySelector('.markdown-prose h1');
        if (!h1) return false;
        const rect = h1.getBoundingClientRect();
        return rect.top >= 0 && rect.top < window.innerHeight * 0.7;
      }, undefined, { timeout: 8_000 });

      // Scroll away manually and verify standalone "My cursor" floating pill appears and StatusBar jump works
      await host.page.evaluate(() => {
        const scroller = document
          .querySelector('.markdown-prose')
          ?.closest('[class*="overflow-y-auto"]') as HTMLElement | null;
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
      await expect(host.page.getByTestId('return-to-my-cursor')).toBeVisible({ timeout: 5_000 });
      await host.page.getByTestId('statusbar-jump-cursor').click();
      await host.page.waitForFunction(() => {
        const h1 = document.querySelector('.markdown-prose h1');
        if (!h1) return false;
        const rect = h1.getBoundingClientRect();
        return rect.top >= 0 && rect.top < window.innerHeight * 0.7;
      }, undefined, { timeout: 8_000 });

      // Drawing follow: Guest moves text cursor back to TOP, enters Draw mode, scrolls to BOTTOM, and draws!
      // Host follows Guest -> Host viewport must scroll down to follow Guest's live drawing even though Guest's text cursor is at TOP!
      const guestTopHeading = guestDoc.locator('h1').first();
      await guestTopHeading.scrollIntoViewIfNeeded();
      await guestTopHeading.click();
      await guest.page.getByRole('button', { name: /Draw over document/i }).click();
      await guest.page.evaluate(() => {
        const scroller = document
          .querySelector('.markdown-prose')
          ?.closest('[class*="overflow-y-auto"]') as HTMLElement | null;
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });

      // Start following Guest on Host (still at TOP right now)
      await remotePeerBtn.click();
      await expect(host.page.getByTestId('following-peer-banner')).toBeVisible({ timeout: 5_000 });

      // Guest draws a stroke on the bottom area of the canvas
      const guestCanvas = guest.page.getByRole('img', { name: 'Collaborative drawing canvas' });
      const canvasBox = await guestCanvas.boundingBox();
      expect(canvasBox).not.toBeNull();
      const drawStartX = canvasBox!.x + canvasBox!.width * 0.45;
      const drawStartY = canvasBox!.y + canvasBox!.height * 0.55;
      await guest.page.mouse.move(drawStartX, drawStartY);
      await guest.page.mouse.down();
      await guest.page.mouse.move(drawStartX + 90, drawStartY + 35, { steps: 5 });
      await guest.page.mouse.up();

      // Host's viewport automatically follows Guest's live drawing down to the bottom section!
      await host.page.waitForFunction(() => {
        const heading = document.querySelector('[data-heading-slug="far-bottom-section"]');
        if (!heading) return false;
        const rect = heading.getBoundingClientRect();
        return rect.top >= -80 && rect.top < window.innerHeight;
      }, undefined, { timeout: 8_000 });

      // Manual wheel scroll on Host automatically stops following
      await host.page.mouse.move(400, 400);
      await host.page.mouse.wheel(0, -120);
      await expect(host.page.getByTestId('following-peer-banner')).toBeHidden({ timeout: 5_000 });

      // Re-follow Guest, then Guest disconnects -> follow mode auto-clears cleanly
      await remotePeerBtn.click();
      await expect(host.page.getByTestId('following-peer-banner')).toBeVisible({ timeout: 5_000 });
      await guest.page.close();
      await expect(host.page.getByTestId('following-peer-banner')).toBeHidden({ timeout: 10_000 });
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });

  test('10. Opening /?gist=<id> and /?gist=<owner>/<id> loads Gist content, language & filename automatically', async ({
    browser,
  }) => {
    const peer = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    try {
      await peer.context.route('https://api.github.com/gists/6cad326836d38bd3a7ae', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: '6cad326836d38bd3a7ae',
            html_url: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
            description: 'Gist E2E Test',
            owner: { login: 'octocat' },
            updated_at: '2026-12-19T00:00:00Z',
            files: {
              'guide.md': {
                filename: 'guide.md',
                language: 'Markdown',
                content: '# Hello From Gist\n\nLoaded cleanly via ?gist= parameter!',
                size: 56,
              },
              'demo.py': {
                filename: 'demo.py',
                language: 'Python',
                content: 'print("hello from gist python file")',
                size: 36,
              },
            },
          }),
        });
      });

      // 1. Bare ?gist=<id> loads the Markdown Gist and displays filename
      await peer.page.goto('/?gist=6cad326836d38bd3a7ae');
      const doc = peer.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(doc).toContainText('Hello From Gist', { timeout: 10_000 });
      await expect(doc).toContainText('Loaded cleanly via ?gist= parameter!');
      await expect(peer.page.getByText('guide.md').first()).toBeVisible();

      // 2. Shorthand ?gist=<owner>/<id>&file=demo.py loads the requested Python file directly
      await peer.page.goto('/?gist=octocat/6cad326836d38bd3a7ae&file=demo.py');
      const cmContent = peer.page.locator('.cm-content');
      await expect(cmContent).toContainText('hello from gist python file', { timeout: 10_000 });
      await expect(peer.page.getByText('demo.py').first()).toBeVisible();
    } finally {
      await peer.context.close();
    }
  });

  test('11. Progressive rendering displays formatted Markdown immediately while editor chunk loads, with zero CodeMirror/runner loaded upfront', async ({
    browser,
  }) => {
    const peer = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    const requestedUrls: string[] = [];
    peer.page.on('request', (req) => {
      requestedUrls.push(req.url());
    });

    try {
      // Serve a large multi-section Markdown Gist
      const largeGistMd = [
        '# Progressive Gist Title',
        '',
        'Immediate above-the-fold summary rendered before Tiptap hydrates.',
        '',
        ...Array.from({ length: 45 }, (_, i) => `## Section ${i + 1}\n\nBody text for section ${i + 1}.\n`),
        '## Final Tail Section',
        '',
        'Reached the end of the large document.',
      ].join('\n');

      await peer.context.route('https://api.github.com/gists/abcdef1234567890', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'abcdef1234567890',
            html_url: 'https://gist.github.com/octocat/abcdef1234567890',
            description: 'Large progressive gist',
            owner: { login: 'octocat' },
            updated_at: '2026-12-19T00:00:00Z',
            files: {
              'large-guide.md': {
                filename: 'large-guide.md',
                language: 'Markdown',
                content: largeGistMd,
                size: largeGistMd.length,
              },
            },
          }),
        });
      });

      // Artificially hold the MarkdownEditor chunk for 800ms to prove progressive preview paints first
      let releaseEditorChunk!: () => void;
      const editorGate = new Promise<void>((resolve) => {
        releaseEditorChunk = resolve;
      });
      await peer.context.route(/MarkdownEditor/, async (route) => {
        await editorGate;
        await route.continue();
      });

      await peer.page.goto('/?gist=abcdef1234567890');

      // 1. Progressive preview is visible IMMEDIATELY and already renders real formatted Gist content!
      const preview = peer.page.getByTestId('progressive-markdown-preview');
      await expect(preview).toBeVisible({ timeout: 5_000 });
      await expect(preview).toContainText('Progressive Gist Title', { timeout: 5_000 });
      await expect(preview).toContainText('Immediate above-the-fold summary');
      await expect(preview).toContainText('large-guide.md');

      // 2. Verify heavy lazy chunks (CodeEditor, ConsolePanel, runner/sucrase) were NOT loaded upfront
      expect(requestedUrls.some((u) => /CodeEditor|@codemirror|codemirror-vim/.test(u))).toBe(false);
      expect(requestedUrls.some((u) => /ConsolePanel|runtime\/runner|sucrase/.test(u))).toBe(false);

      // 3. Release MarkdownEditor chunk -> seamlessly hydrates into the full editable ProseMirror document
      releaseEditorChunk();
      const liveDoc = peer.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(liveDoc).toBeVisible({ timeout: 10_000 });
      await expect(liveDoc).toContainText('Progressive Gist Title');
      await expect(liveDoc).toContainText('Final Tail Section');
      await expect(preview).toBeHidden();
    } finally {
      await peer.context.close();
    }
  });

  test('12. Bare-URL room join renders E2EE bootstrap preview IMMEDIATELY on approval before room P2P Yjs finishes syncing', async ({
    browser,
  }) => {
    const host = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    const guest = await createIsolatedPeer(browser, { signalingUrl: signaling.url });

    try {
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible({ timeout: 15_000 });

      // Put recognizable top & bottom content into Host's room (exceeding bootstrap cap so tail proves full sync)
      await host.page.getByRole('button', { name: /^Source$/i }).click();
      const hostCm = host.page.locator('.cm-content');
      await expect(hostCm).toBeVisible();
      await hostCm.click();
      const selectAllShortcut = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
      await host.page.keyboard.press(selectAllShortcut);
      await host.page.keyboard.press('Backspace');

      const topMarker = `INSTANT_BOOTSTRAP_TOP_${Date.now()}`;
      const tailMarker = `FULL_SYNC_TAIL_${Date.now()}`;
      const bigRoomMd = [
        `# ${topMarker}`,
        '',
        'This opening section must render at 0ms upon approval before room Yjs connects.',
        '',
        ...Array.from(
          { length: 70 },
          (_, i) => `Section ${i + 1}: Detailed collaborative notes filling beyond the 4KB instant bootstrap preview window.\n`,
        ),
        `## ${tailMarker}`,
        '',
        'Tail content delivered via full WebRTC P2P Yjs SyncStep2.',
      ].join('\n');
      await host.page.keyboard.insertText(bigRoomMd);
      await host.page.getByRole('button', { name: /^Doc$/i }).click();
      await expect(hostDoc).toContainText(topMarker, { timeout: 10_000 });

      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Anyone · Edit/i }).click();
      await host.page.waitForFunction(() => window.location.hash.includes('k='));

      // Intercept Guest's SECOND signaling WebSocket (the room data WS opened AFTER ctrl approval)
      // and hold its messages until we verify the instant E2EE bootstrap preview is already painted!
      let wsCount = 0;
      let releaseRoomSync!: () => void;
      const roomSyncGate = new Promise<void>((resolve) => {
        releaseRoomSync = resolve;
      });
      await guest.context.routeWebSocket(/\/signal\//, (ws) => {
        wsCount += 1;
        const isRoomSyncWs = wsCount >= 2;
        const server = ws.connectToServer();
        ws.onMessage((msg) => {
          if (isRoomSyncWs) {
            void roomSyncGate.then(() => server.send(msg));
          } else {
            server.send(msg);
          }
        });
        server.onMessage((msg) => {
          if (isRoomSyncWs) {
            void roomSyncGate.then(() => ws.send(msg));
          } else {
            ws.send(msg);
          }
        });
      });

      const bareUrl = host.page.url().split('#')[0].split('?')[0];
      await guest.page.goto(bareUrl);

      // 1. Even while room Yjs sync is completely held, Guest IMMEDIATELY paints the real E2EE bootstrap preview
      //    AND keeps it visible continuously (never flashing blank while MarkdownEditor chunk preloads)!
      const preview = guest.page.getByTestId('progressive-markdown-preview');
      await expect(preview).toBeVisible({ timeout: 8_000 });
      await expect(preview).toContainText(topMarker);
      await expect(preview).toContainText('Syncing live room');

      // Hold roomSyncGate for 1.2s to prove preview never vanishes / flashes blank while waiting for SyncStep2
      await guest.page.waitForTimeout(1_200);
      await expect(preview).toBeVisible();
      await expect(preview).toContainText(topMarker);
      await expect(
        guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' }),
      ).toHaveCount(0);

      // Assert zero plaintext ever touched the signaling server!
      for (const frame of signaling.frames) {
        expect(frame.raw).not.toContain(topMarker);
        expect(frame.raw).not.toContain(tailMarker);
      }

      // 2. Release room P2P Yjs sync -> seamlessly swaps directly into the populated live document (zero blank frame)!
      releaseRoomSync();
      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toBeVisible({ timeout: 12_000 });
      await expect(guestDoc).toContainText(topMarker);
      await expect(guestDoc).toContainText(tailMarker, { timeout: 10_000 });
      await expect(preview).toBeHidden();
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });

  test('13. Markdown Mermaid fenced code block renders live SVG preview with Preview / Split / Code toggle', async ({
    browser,
  }) => {
    const peer = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    try {
      await peer.page.goto('/');
      const doc = peer.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(doc).toBeVisible({ timeout: 15_000 });

      // Inject a Markdown document containing a ```mermaid flowchart via Raw Source -> Doc
      await peer.page.getByRole('button', { name: /^Source$/i }).click();
      const cmContent = peer.page.locator('.cm-content');
      await expect(cmContent).toBeVisible();
      await cmContent.click();
      const selectAllShortcut = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
      await peer.page.keyboard.press(selectAllShortcut);
      await peer.page.keyboard.press('Backspace');

      const mermaidMd = [
        '# Architecture Diagram',
        '',
        '```mermaid',
        'flowchart LR',
        '  A[Client] --> B[WebRTC P2P]',
        '  B --> C[PeerBrowser]',
        '```',
      ].join('\n');
      await peer.page.keyboard.insertText(mermaidMd);
      await peer.page.getByRole('button', { name: /^Doc$/i }).click();

      // 1. Default view renders real Mermaid SVG diagram
      const mermaidBlock = peer.page.locator('[data-mermaid-block="true"]').first();
      await expect(mermaidBlock).toBeVisible({ timeout: 10_000 });
      const svg = mermaidBlock.locator('[data-testid="mermaid-diagram-preview"] .mermaid-diagram svg').first();
      await expect(svg).toBeVisible({ timeout: 15_000 });
      await expect(svg).toContainText('Client');
      await expect(svg).toContainText('PeerBrowser');

      // 2. Switch to Split mode -> both SVG preview AND editable Mermaid code are visible
      await mermaidBlock.getByRole('button', { name: /^Split$/i }).click();
      const codePre = mermaidBlock.locator('pre').first();
      await expect(codePre).toBeVisible();
      await expect(svg).toBeVisible();

      // Edit diagram source live in Split mode -> SVG re-renders with updated node text!
      await codePre.click();
      await peer.page.keyboard.press('End');
      await peer.page.keyboard.press('Enter');
      await peer.page.keyboard.type('  C --> D[ShippedOK]');
      await expect(
        mermaidBlock.locator('[data-testid="mermaid-diagram-preview"] .mermaid-diagram svg').first(),
      ).toContainText('ShippedOK', { timeout: 10_000 });

      // 3. Switch to Code mode -> preview hidden, code visible; back to Preview -> SVG visible
      await mermaidBlock.getByRole('button', { name: /^Code$/i }).click();
      await expect(mermaidBlock.locator('[data-testid="mermaid-diagram-preview"]')).toBeHidden();
      await expect(codePre).toBeVisible();

      await mermaidBlock.getByRole('button', { name: /^Preview$/i }).click();
      const previewSvg = mermaidBlock.locator('[data-testid="mermaid-diagram-preview"] .mermaid-diagram svg').first();
      await expect(previewSvg).toContainText('ShippedOK', { timeout: 10_000 });
      await expect(codePre).toBeHidden();

      // 4. Zoom controls: +, rapid double-click safety, actual SVG bounding-box scaling, -, reset, Ctrl+wheel
      const zoomValue = mermaidBlock.getByTestId('mermaid-zoom-value');
      const zoomInBtn = mermaidBlock.getByTestId('mermaid-zoom-in');
      const zoomOutBtn = mermaidBlock.getByTestId('mermaid-zoom-out');
      const zoomResetBtn = mermaidBlock.getByTestId('mermaid-zoom-reset');
      await expect(zoomValue).toHaveText('100%');

      const baseBox = await previewSvg.boundingBox();
      expect(baseBox).not.toBeNull();

      // Click + twice quickly: should reach 150% AND stay in Preview (never accidentally trigger double-click -> Split)
      await zoomInBtn.click();
      await zoomInBtn.click();
      await expect(zoomValue).toHaveText('150%');
      await expect(codePre).toBeHidden();

      const zoomedInBox = await previewSvg.boundingBox();
      expect(zoomedInBox).not.toBeNull();
      expect(zoomedInBox!.width).toBeGreaterThan(baseBox!.width * 1.35);

      // Zoom out below 100% -> 125% -> 100% -> 75%
      await zoomOutBtn.click();
      await zoomOutBtn.click();
      await zoomOutBtn.click();
      await expect(zoomValue).toHaveText('75%');
      const zoomedOutBox = await previewSvg.boundingBox();
      expect(zoomedOutBox).not.toBeNull();
      expect(zoomedOutBox!.width).toBeLessThan(baseBox!.width * 0.85);

      // Reset back to 100%
      await zoomResetBtn.click();
      await expect(zoomValue).toHaveText('100%');
      const resetBox = await previewSvg.boundingBox();
      expect(resetBox).not.toBeNull();
      expect(Math.abs(resetBox!.width - baseBox!.width)).toBeLessThan(4);

      // Ctrl + wheel zooms smoothly
      const viewport = mermaidBlock.getByTestId('mermaid-zoom-viewport');
      await viewport.dispatchEvent('wheel', { deltaY: -120, ctrlKey: true });
      await expect(zoomValue).not.toHaveText('100%');

      // 5. Fullscreen lightbox modal opens, supports keyboard + / - / 0 and Esc to close
      await mermaidBlock.getByTestId('mermaid-expand').click();
      const modal = peer.page.getByTestId('mermaid-fullscreen-modal');
      await expect(modal).toBeVisible();
      const modalZoomVal = modal.getByTestId('mermaid-fullscreen-zoom-value');
      await expect(modalZoomVal).toHaveText('100%');
      await modal.getByTestId('mermaid-fullscreen-zoom-in').click();
      await expect(modalZoomVal).toHaveText('125%');
      await peer.page.keyboard.press('0');
      await expect(modalZoomVal).toHaveText('100%');
      await peer.page.keyboard.press('Escape');
      await expect(modal).toBeHidden();
    } finally {
      await peer.context.close();
    }
  });

  test('14. Runnable Markdown code blocks show Run button, execute inline (JS/TS), gate external APIs (Kotlin), and hide Run on non-runnable blocks', async ({
    browser,
  }) => {
    const peer = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    try {
      await peer.page.goto('/');
      const doc = peer.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(doc).toBeVisible({ timeout: 15_000 });

      // 0. Starter Markdown includes an `export function greet(name: string): string` TS block;
      // running it must succeed without `SyntaxError: Unexpected token 'export'`.
      const starterTsBlock = peer.page.locator('[data-runnable-lang="typescript"]').first();
      await expect(starterTsBlock.getByTestId('code-block-run')).toBeVisible({ timeout: 10_000 });
      await starterTsBlock.getByTestId('code-block-run').click();
      const starterTsOutput = starterTsBlock.getByTestId('code-block-output');
      await expect(starterTsOutput).toBeVisible({ timeout: 10_000 });
      await expect(starterTsOutput).toContainText(/No output|無輸出/, { timeout: 10_000 });
      await expect(starterTsOutput).not.toContainText('SyntaxError');

      await peer.page.getByRole('button', { name: /^Source$/i }).click();
      const cmContent = peer.page.locator('.cm-content');
      await expect(cmContent).toBeVisible();
      await cmContent.click();
      const selectAllShortcut = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
      await peer.page.keyboard.press(selectAllShortcut);
      await peer.page.keyboard.press('Backspace');

      const runnableMd = [
        '# Interactive Code Notebook',
        '',
        '```js',
        'console.log("JS_RESULT:", 6 * 7);',
        '```',
        '',
        '```ts',
        'export function add(a: number, b: number): number { return a + b; }',
        'console.log("TS_RESULT:", add(19, 23));',
        '```',
        '',
        '```kt',
        'fun main() { println("KT_HELLO") }',
        '```',
        '',
        '```go',
        'package main',
        'import "fmt"',
        'func main() { fmt.Println("GO_OK") }',
        '```',
        '',
        '```rust',
        'fn main() { println!("RUST_OK"); }',
        '```',
        '',
        '```cpp',
        '#include <iostream>',
        'int main() { std::cout << "CPP_OK\\n"; }',
        '```',
        '',
        '```json',
        '{ "runnable": false }',
        '```',
      ].join('\n');
      await peer.page.keyboard.insertText(runnableMd);
      await peer.page.getByRole('button', { name: /^Doc$/i }).click();

      const jsBlock = peer.page.locator('[data-runnable-lang="javascript"]').first();
      const tsBlock = peer.page.locator('[data-runnable-lang="typescript"]').first();
      const ktBlock = peer.page.locator('[data-runnable-lang="kotlin"]').first();
      const goBlock = peer.page.locator('[data-runnable-lang="go"]').first();
      const rustBlock = peer.page.locator('[data-runnable-lang="rust"]').first();
      const cppBlock = peer.page.locator('[data-runnable-lang="cpp"]').first();
      const allCodeBlocks = peer.page.locator('.markdown-code-block');

      await expect(allCodeBlocks).toHaveCount(7, { timeout: 10_000 });
      await expect(jsBlock.getByTestId('code-block-run')).toBeVisible();
      await expect(tsBlock.getByTestId('code-block-run')).toBeVisible();
      await expect(ktBlock.getByTestId('code-block-run')).toBeVisible();
      await expect(goBlock.getByTestId('code-block-run')).toBeVisible();
      await expect(rustBlock.getByTestId('code-block-run')).toBeVisible();
      await expect(cppBlock.getByTestId('code-block-run')).toBeVisible();
      // Non-runnable JSON block (7th code block) must NOT have a Run button
      await expect(allCodeBlocks.nth(6).getByTestId('code-block-run')).toHaveCount(0);

      // 1. Run JS block -> executes in sandbox and shows stdout inline right under the block
      await jsBlock.getByTestId('code-block-run').click();
      const jsOutput = jsBlock.getByTestId('code-block-output');
      await expect(jsOutput).toBeVisible({ timeout: 10_000 });
      await expect(jsOutput).toContainText('JS_RESULT: 42', { timeout: 10_000 });

      // 2. Run TS block -> transpiles with Sucrase and prints TS_RESULT: 42 while JS output stays intact
      await tsBlock.getByTestId('code-block-run').click();
      const tsOutput = tsBlock.getByTestId('code-block-output');
      await expect(tsOutput).toContainText('TS_RESULT: 42', { timeout: 10_000 });
      await expect(jsOutput).toContainText('JS_RESULT: 42');

      // Clear JS output drawer cleanly
      await jsBlock.getByTestId('code-block-output-clear').click();
      await expect(jsOutput).toBeHidden();

      // 3. Run Go block -> runs 100% locally via Yaegi WebAssembly (ZERO external API privacy prompt!)
      await goBlock.getByTestId('code-block-run').click();
      await expect(goBlock.getByTestId('code-block-external-confirm')).toHaveCount(0);
      await expect(goBlock.getByTestId('code-block-output')).toContainText('GO_OK', {
        timeout: 20_000,
      });

      // 4. Clicking Run on external-API Kotlin & Rust blocks shows inline privacy confirmation first
      await ktBlock.getByTestId('code-block-run').click();
      const ktConfirm = ktBlock.getByTestId('code-block-external-confirm');
      await expect(ktConfirm).toBeVisible();
      await expect(ktConfirm).toContainText('api.kotlinlang.org');
      await ktConfirm.getByRole('button', { name: /Cancel/i }).click();
      await expect(ktConfirm).toBeHidden();

      // Intercept Godbolt API so Rust/Go/C++ inline execution is verified deterministically offline
      await peer.context.route('https://godbolt.org/api/compiler/r1990/compile', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            didExecute: true,
            stdout: [{ text: 'RUST_OK' }],
            stderr: [],
            buildResult: { code: 0, stderr: [] },
          }),
        });
      });
      await rustBlock.getByTestId('code-block-run').click();
      const rustConfirm = rustBlock.getByTestId('code-block-external-confirm');
      await expect(rustConfirm).toBeVisible();
      await expect(rustConfirm).toContainText('godbolt.org');
      await rustBlock.getByTestId('code-block-external-confirm-run').click();
      await expect(rustBlock.getByTestId('code-block-output')).toContainText('RUST_OK', {
        timeout: 10_000,
      });
    } finally {
      await peer.context.close();
    }
  });

  test('15. Activity Signals toggle syncs P2P badge, captures guest large paste & provenance, and supports History Playback', async ({
    browser,
  }) => {
    const host = await createIsolatedPeer(browser, { signalingUrl: signaling.url });
    const guest = await createIsolatedPeer(browser, { signalingUrl: signaling.url });

    try {
      await host.page.goto('/');
      const hostDoc = host.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(hostDoc).toBeVisible({ timeout: 15_000 });

      // Host opens Access tab, switches to Anyone · Edit, and enables Activity Signals
      await openRoomAccessTab(host.page);
      await host.page.getByRole('radio', { name: /Anyone · Edit/i }).click();
      await host.page.waitForFunction(() => window.location.hash.includes('k='));

      const activityToggle = host.page.getByTestId('toggle-activity-signals');
      await expect(activityToggle).toBeVisible();
      await activityToggle.click();
      await expect(activityToggle).toHaveAttribute('aria-checked', 'true');
      await expect(host.page.getByTestId('activity-signals-badge')).toBeVisible();

      // Guest joins via #k= link -> sees transparent Activity badge in header via E2EE P2P
      await guest.page.goto(host.page.url());
      const guestDoc = guest.page.getByRole('textbox', { name: 'Collaborative Markdown document' });
      await expect(guestDoc).toBeVisible({ timeout: 15_000 });
      await expect(guest.page.getByTestId('activity-signals-badge')).toBeVisible({ timeout: 10_000 });

      // Guest pastes a large 4-line code snippet into the Markdown editor
      await guestDoc.click();
      await guest.page.evaluate(() => {
        const el = document.querySelector('.markdown-prose') as HTMLElement | null;
        if (!el) return;
        const dt = new DataTransfer();
        dt.setData(
          'text/plain',
          [
            'function binarySearch(arr, target) {',
            '  let lo = 0, hi = arr.length - 1;',
            '  while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid] === target) return mid; }',
            '  return -1;',
            '}',
          ].join('\n'),
        );
        const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        el.dispatchEvent(ev);
      });

      // Host clicks Activity badge -> opens History tab -> sees Guest's paste event & Large pastes: 1
      await host.page.getByTestId('activity-signals-badge').click();
      const panel = host.page.getByTestId('activity-signals-panel');
      await expect(panel).toBeVisible({ timeout: 5_000 });
      await expect(panel).toContainText('Large pastes: 1', { timeout: 10_000 });
      await expect(panel.getByTestId('activity-events-list')).toContainText('binarySearch');

      // Save a second checkpoint so Host has >=2 revisions and verify History Playback opens cleanly
      await hostDoc.click();
      await host.page.keyboard.type('extra edit for playback');
      const cpInput = host.page.getByRole('textbox', { name: 'Checkpoint message' });
      await cpInput.fill('Second step');
      await host.page.getByRole('button', { name: /^Checkpoint$/i }).click();

      const playbackBtn = host.page.getByTestId('history-playback-toggle');
      await expect(playbackBtn).toBeVisible({ timeout: 8_000 });
      await playbackBtn.click();
      await expect(host.page.getByTestId('history-playback-panel')).toBeVisible();
    } finally {
      await guest.context.close();
      await host.context.close();
    }
  });
});
