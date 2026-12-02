# Privacy, Encryption & Access Control

`coding-pages` uses the browser's native **Web Crypto API** to provide real end-to-end encryption (E2EE) and cryptographic Host Approval without needing a backend authentication server.

## Host Approval Mode (Default: Waiting Room)

Every newly created room defaults to **Host Approval** (`?room=<id>&access=approval`) with a randomly generated **256-bit AES-GCM** key kept exclusively in the host's browser (never exposed in the URL):

1. **Cryptographic Waiting Room:** Guests opening `?room=<id>&access=approval` do not have the room key and see the Waiting Room (`src/components/WaitingRoom.tsx`). Their browser generates an ephemeral **ECDH P-256** keypair and sends a knock request with their display name and public key.
2. **One-Click Host Decision:** The host sees an inline Primer approval banner (and pending list in **Room & Access**) with three choices:
   - **Approve · Edit** — wraps `{ roomKey, role: 'editor' }` specifically for the guest's ECDH public key using ephemeral ECDH + AES-256-GCM.
   - **Approve · View-only** — wraps `{ roomKey, role: 'viewer' }` and places the guest's CodeMirror editor into `readOnly` mode (viewers can still read, copy, and run code locally).
   - **Deny** — declines the request without ever sharing the room key.
3. **Role Changes & Revoke + Re-key:**
   - The host can switch an approved guest between **Editor** and **View-only** at any time.
   - Clicking **Revoke** notifies the guest, rotates the room to a brand-new 256-bit AES-GCM key, and re-wraps the new key via ECDH exclusively for remaining approved members—cryptographically preventing the revoked guest from reading future edits.

## Optional `E2EE Link` Mode (`#k=...`)

Hosts can switch to **E2EE Link** inside the **Room & Access** tab for frictionless link sharing:

- Places the 256-bit AES-GCM key in the URL fragment (`?room=<room-id>#k=<base64url-key>`).
- Per HTTP specifications, `#k=...` is **never sent** to GitHub Pages, proxies, or access logs, and is never used as the MQTT topic name.
- Switching back from **E2EE Link** to **Host Approval** automatically rotates to a brand-new 256-bit key and strips `#k=...` from the URL so previously shared links can no longer decrypt future updates.

## Honest Security Boundaries

- **Confidentiality against relay & unapproved guests:** Cryptographically enforced by **AES-256-GCM** and **ECDH P-256**. Unapproved guests and public MQTT brokers cannot decrypt room content.
- **Local vs External Compiler APIs when clicking Run:** **JavaScript**, **TypeScript**, and **Python (Pyodide Wasm)** compile and execute 100% locally inside your browser—source code never leaves your device. **Kotlin** (`api.kotlinlang.org`) and **Dart** (`stable.api.dartpad.dev`) send source code over HTTPS to third-party public compiler endpoints when you click **Run** (clearly marked as `External API` in the UI and detailed in [runtimes.md](runtimes.md)).
- **View-only enforcement:** Because `coding-pages` has no backend authority filtering writes, `View-only` is enforced at the client editor layer (`EditorState.readOnly`) for cooperative collaboration rather than against a malicious client that already holds the room key. Revoking access rotates the room key cryptographically.
- **Host identity:** Stored per-room in the creator's browser `localStorage` (`coding-pages:host:<roomId>`) so the host retains authority across page reloads.
