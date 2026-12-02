# Privacy, Encryption & Access Control

`coding-pages` uses the browser's native **Web Crypto API** to provide end-to-end encryption (E2EE), authenticated Host Approval, and origin-isolated code execution without needing a backend authentication server.

## Host Approval Mode (Default: Signed Waiting Room)

Every newly created room defaults to **Host Approval** (`?room=<id>&access=approval#h=<host-fingerprint>`) with:

- A randomly generated **256-bit AES-GCM** room key kept exclusively in the host's browser (never placed in the URL).
- A per-room **ECDSA P-256** Host Signing Keypair whose 128-bit SHA-256 public key fingerprint is pinned in the invite URL fragment (`#h=...`), which is never sent to HTTP servers.
- High-entropy CSPRNG room IDs and **opaque SHA-256 hashed MQTT topics** (`coding-pages/v1/t/<hash>`) so wildcard subscribers on public brokers cannot enumerate rooms or correlate sessions.

### How the Signed Handshake Works

1. **Cryptographic Waiting Room:** Guests opening `?room=<id>&access=approval#h=<host-fp>` do not have the room key and see the Waiting Room (`src/components/WaitingRoom.tsx`). Their browser generates an ephemeral **ECDH P-256** keypair, computes a deterministic 6-character **SAS Verification Code** (`SHA-256(hostFp || guestPub || roomId)`), and sends a knock request.
2. **Host Verification & One-Click Decision:** The host sees an inline Primer approval banner (and pending list in **Room & Access**) displaying the guest's display name and matching 6-character **SAS code**, with three choices:
   - **Approve · Edit** — wraps `{ roomKey, role: 'editor' }` specifically for the guest's ECDH public key using **ECDH P-256 + HKDF-SHA-256 + AES-256-GCM (with AAD)** and signs the message with the host's **ECDSA P-256** key + monotonic sequence number.
   - **Approve · View-only** — wraps `{ roomKey, role: 'viewer' }` and places the guest's editor into `readOnly` mode (viewers can still read, copy, inspect history, and run code locally).
   - **Deny** — sends a signed denial without ever sharing the room key.
3. **Guest Cryptographic Verification:** Before unlocking or accepting any control message (`approve`, `deny`, `rekey`, `role-update`, `revoked`), the guest verifies:
   - The embedded `hostPubJwk` matches the `#h=` fingerprint pinned in the invite URL.
   - The **ECDSA P-256** signature over the canonical message payload is valid.
   - The sequence number `seq` is strictly monotonic (preventing replay attacks).
   - For `approve`, the `requestId` matches the guest's active knock request.
4. **Role Changes & Revoke + Re-key + Local Purge:**
   - The host can toggle an approved guest between **Editor** and **View-only** at any time (with host authority and approved member list persisted across reloads).
   - Clicking **Revoke** sends a signed revocation, rotates the room to a brand-new 256-bit AES-GCM key (which also rotates the opaque MQTT room topic!), and re-wraps the new key via ECDH + HKDF exclusively for remaining approved members.
   - Upon receiving a signed revocation, the revoked guest's browser immediately purges the room's cached plaintext from IndexedDB and clears the in-memory `Y.Doc`.

## Optional `E2EE Link` Mode (`#k=...`)

Hosts can switch to **E2EE Link** inside the **Room & Access** tab for frictionless link sharing:

- Places the 256-bit AES-GCM key in the URL fragment (`?room=<room-id>#k=<base64url-key>`).
- Per HTTP specifications, `#k=...` is **never sent** to GitHub Pages, proxies, or access logs, and is never used directly as the MQTT topic name (topics are derived via SHA-256).
- Switching back from **E2EE Link** to **Host Approval** automatically rotates to a brand-new 256-bit key and replaces `#k=...` with `#h=...` so previously shared links can no longer decrypt future updates.

## Additional Hardening

- **AES-GCM AAD & Replay Protection:** Every encrypted room packet binds `roomId` as Additional Authenticated Data (AAD), validates minimum packet length, and tracks a bounded cache of the last 2,048 seen IVs to drop replayed frames.
- **Awareness CSS Sanitization:** Incoming remote cursor states validate `color` strictly against `/^#[0-9a-fA-F]{6}$/`, recompute `colorLight` locally, and strip control characters from `name`.
- **Opaque-Origin Execution Sandboxes:** JavaScript, TypeScript, Python (Pyodide Wasm), and Dart all execute inside `<iframe sandbox="allow-scripts">` (without `allow-same-origin`) with strict inner CSPs and execution timeouts, isolating untrusted code from the host origin's IndexedDB rooms and `localStorage` keys.
- **CSP & Referrer Policy:** `index.html` ships a Content Security Policy and `<meta name="referrer" content="no-referrer" />`.
- **One-Click Local Wipe:** Users can delete individual saved rooms or wipe all local rooms, edit histories, and host keys from **Room & Access → Saved Sessions → Clear all**.

## Honest Security Boundaries

- **Confidentiality against relay & unapproved guests:** Cryptographically enforced by **AES-256-GCM**, **ECDH P-256 + HKDF-SHA-256**, and **ECDSA P-256** host signatures. Unapproved guests and public MQTT brokers cannot decrypt room content or forge host decisions.
- **Local vs External Compiler APIs when clicking Run:** **JavaScript**, **TypeScript**, and **Python (Pyodide Wasm)** compile and execute 100% locally inside opaque browser sandboxes—source code never leaves your device. **Kotlin** (`api.kotlinlang.org`) and **Dart** (`stable.api.dartpad.dev`) send source code over HTTPS to third-party public compiler endpoints when you click **Run** (clearly marked as `External API` in the UI, with a one-time confirmation banner if a remote peer switches the room to an external compiler).
- **View-only enforcement:** Because `coding-pages` has no backend server filtering writes, `View-only` is enforced at the client editor layer (`EditorState.readOnly`) for cooperative collaboration rather than against a malicious client that already holds the room key. Revoking access rotates the room key and opaque MQTT topic cryptographically.
- **GitHub Pages shared origin (`<user>.github.io`):** All repositories deployed under the same GitHub Pages user domain share browser `localStorage` and `IndexedDB` origin. For maximum isolation between unrelated static apps, deploy `coding-pages` on a dedicated custom domain.
